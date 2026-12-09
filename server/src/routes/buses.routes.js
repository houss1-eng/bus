import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { nullableId, paramId, validate } from '../middleware/validate.js';
import { auditReq } from '../services/audit.service.js';
import { assignDriverToBus, refreshParentBusRooms } from '../services/assignment.service.js';
import { sendNotifications } from '../services/notification.service.js';
import { emitToBus } from '../services/realtime.js';
import { conflict, notFound } from '../utils/errors.js';

const router = Router();

const busSchema = z.object({
  registrationNumber: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().max(60).optional().default(''),
  model: z.string().trim().max(60).optional().default(''),
  capacity: z.coerce.number().int().min(1).max(120),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  driverId: nullableId.optional(),
  // Statuses an administrator may set manually; the others are driven by trips & GPS.
  status: z.enum(['available', 'maintenance', 'offline']).optional(),
  notifyParents: z.boolean().optional(),
});

const busInclude = {
  driver: { select: { id: true, fullName: true, phone: true, profileImage: true, availability: true } },
  route: { select: { id: true, name: true, code: true, color: true } },
};

const onTrip = (busId) => prisma.trip.findFirst({ where: { busId, status: 'in_progress' }, select: { id: true } });

router.get('/', async (_req, res) => {
  const buses = await prisma.bus.findMany({
    orderBy: { registrationNumber: 'asc' },
    include: {
      ...busInclude,
      trips: { where: { status: 'in_progress' }, select: { id: true, direction: true, mode: true, startTime: true }, take: 1 },
      _count: { select: { students: { where: { isActive: true } } } },
    },
  });
  res.json({
    items: buses.map(({ trips, _count, ...b }) => ({ ...b, activeTrip: trips[0] ?? null, studentCount: _count.students })),
  });
});

router.get('/:id', paramId(), async (req, res) => {
  const bus = await prisma.bus.findUnique({ where: { id: req.params.id }, include: busInclude });
  if (!bus) throw notFound('Bus not found.');
  res.json({ bus });
});

router.post('/', validate(busSchema), async (req, res) => {
  const { driverId, notifyParents, ...data } = req.body;
  const bus = await prisma.bus.create({ data });
  if (driverId) await assignDriverToBus(driverId, bus.id);
  await auditReq(req, 'bus.create', { entityType: 'bus', entityId: bus.id, summary: `Added bus ${bus.registrationNumber}` });
  res.status(201).json({ bus: await prisma.bus.findUnique({ where: { id: bus.id }, include: busInclude }) });
});

router.patch('/:id', paramId(), validate(busSchema.partial()), async (req, res) => {
  const existing = await prisma.bus.findUnique({ where: { id: req.params.id } });
  if (!existing) throw notFound('Bus not found.');
  const { driverId, notifyParents, status, ...rest } = req.body;
  const running = await onTrip(existing.id);
  const statusChanged = Boolean(status && status !== existing.status);
  if (statusChanged && running) throw conflict('This bus is on a trip. End the trip before changing its status.');

  const data = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
  if (statusChanged) data.status = status;
  let bus = await prisma.bus.update({ where: { id: existing.id }, data });

  if (driverId !== undefined) {
    if (driverId) await assignDriverToBus(driverId, bus.id);
    else if (bus.driverId) {
      if (running) throw conflict('This bus is on a trip. End the trip before removing its driver.');
      bus = await prisma.bus.update({ where: { id: bus.id }, data: { driverId: null } });
    }
  }
  if (statusChanged) emitToBus(bus.id, 'bus:status', { busId: bus.id, status: bus.status });

  if (statusChanged && ['maintenance', 'offline'].includes(bus.status) && notifyParents) {
    const students = await prisma.student.findMany({ where: { busId: bus.id, isActive: true }, select: { parents: { select: { id: true } } } });
    await sendNotifications(
      students.flatMap((s) => s.parents.map((p) => p.id)),
      {
        type: 'bus_unavailable',
        title: `Bus ${bus.registrationNumber} unavailable`,
        message: `🔴 School bus ${bus.registrationNumber} is temporarily unavailable. The school will contact you about alternative transport.`,
        busId: bus.id,
        sentById: req.user.id,
        audience: `Parents · Bus ${bus.registrationNumber}`,
        batchId: crypto.randomUUID(),
      },
    );
  }
  await auditReq(req, 'bus.update', {
    entityType: 'bus',
    entityId: bus.id,
    summary: `Updated bus ${bus.registrationNumber}${statusChanged ? ` (status: ${bus.status})` : ''}`,
  });
  res.json({ bus: await prisma.bus.findUnique({ where: { id: bus.id }, include: busInclude }) });
});

router.delete('/:id', paramId(), async (req, res) => {
  const bus = await prisma.bus.findUnique({ where: { id: req.params.id } });
  if (!bus) throw notFound('Bus not found.');
  if (await onTrip(bus.id)) throw conflict('This bus is on a trip and cannot be deleted.');
  const students = await prisma.student.findMany({ where: { busId: bus.id }, select: { parents: { select: { id: true } } } });
  await prisma.trip.deleteMany({ where: { busId: bus.id, status: 'scheduled' } });
  // Route.assignedBusId, Student.busId and past Trip.busId are set to NULL by the database.
  await prisma.bus.delete({ where: { id: bus.id } });
  await refreshParentBusRooms(students.flatMap((s) => s.parents.map((p) => p.id)), [bus.id]);
  if (bus.driverId) await prisma.user.updateMany({ where: { id: bus.driverId, availability: 'on_duty' }, data: { availability: 'available' } });
  await auditReq(req, 'bus.delete', { entityType: 'bus', entityId: bus.id, summary: `Deleted bus ${bus.registrationNumber}` });
  res.json({ ok: true });
});

export default router;

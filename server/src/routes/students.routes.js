import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { idSchema, imageDataUrl, isId, nullableId, optionalHhmm, paramId, validate } from '../middleware/validate.js';
import { auditReq } from '../services/audit.service.js';
import { assertParents, refreshParentBusRooms } from '../services/assignment.service.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { ilike, stopsInclude, userSummarySelect } from '../utils/serializers.js';

const router = Router();

const studentSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  grade: z.string().trim().max(40).optional().default(''),
  photo: imageDataUrl,
  parentIds: z.array(idSchema).max(6).optional().default([]),
  routeId: nullableId.optional().default(null),
  pickupStopId: nullableId.optional().default(null),
  dropoffStopId: nullableId.optional().default(null),
  pickupTime: optionalHhmm,
  dropoffTime: optionalHhmm,
  isActive: z.boolean().optional(),
});

export const studentInclude = {
  parents: { select: userSummarySelect },
  bus: { select: { id: true, registrationNumber: true, name: true, status: true } },
  route: { select: { id: true, name: true, code: true, color: true, stops: { orderBy: { order: 'asc' } } } },
};

/** Derives the bus from the route and checks the stops belong to it. */
export async function resolveRouteAssignment(data, existing) {
  const routeId = data.routeId !== undefined ? data.routeId : existing?.routeId ?? null;
  if (!routeId) return { routeId: null, busId: null, pickupStopId: null, dropoffStopId: null };
  const route = await prisma.route.findUnique({ where: { id: routeId }, include: stopsInclude });
  if (!route) throw badRequest('The selected route does not exist.');
  const stopIds = new Set(route.stops.map((s) => s.id));
  const pickup = data.pickupStopId !== undefined ? data.pickupStopId : existing?.pickupStopId ?? null;
  const dropoff = data.dropoffStopId !== undefined ? data.dropoffStopId : existing?.dropoffStopId ?? null;
  for (const id of [pickup, dropoff]) {
    if (id && !stopIds.has(id)) throw badRequest('The selected stop does not belong to this route.');
  }
  return { routeId, busId: route.assignedBusId ?? null, pickupStopId: pickup, dropoffStopId: dropoff ?? pickup };
}

router.get('/', async (req, res) => {
  const where = {};
  if (req.query.search) where.fullName = ilike(req.query.search);
  for (const key of ['routeId', 'busId']) {
    if (req.query[key] === 'none') where[key] = null;
    else if (isId(req.query[key])) where[key] = req.query[key];
  }
  if (isId(req.query.parentId)) where.parents = { some: { id: req.query.parentId } };
  const items = await prisma.student.findMany({ where, include: studentInclude, orderBy: { fullName: 'asc' } });
  res.json({ items, total: items.length });
});

router.get('/:id', paramId(), async (req, res) => {
  const student = await prisma.student.findUnique({ where: { id: req.params.id }, include: studentInclude });
  if (!student) throw notFound('Student not found.');
  const history = await prisma.studentTripStatus.findMany({
    where: { studentId: student.id },
    orderBy: { createdAt: 'desc' },
    take: 30,
    include: { trip: { select: { id: true, direction: true, scheduledDate: true, startTime: true, endTime: true, status: true, mode: true } } },
  });
  res.json({ student, history });
});

router.post('/', validate(studentSchema), async (req, res) => {
  const { parentIds, routeId, pickupStopId, dropoffStopId, ...rest } = req.body;
  await assertParents(parentIds);
  const assignment = await resolveRouteAssignment({ routeId, pickupStopId, dropoffStopId });
  const student = await prisma.student.create({
    data: {
      ...rest,
      ...assignment,
      photo: rest.photo ?? '',
      pickupTime: rest.pickupTime ?? '',
      dropoffTime: rest.dropoffTime ?? '',
      parents: { connect: parentIds.map((id) => ({ id })) },
    },
    include: studentInclude,
  });
  await auditReq(req, 'student.create', { entityType: 'student', entityId: student.id, summary: `Added student ${student.fullName}` });
  res.status(201).json({ student });
});

router.patch('/:id', paramId(), validate(studentSchema.partial()), async (req, res) => {
  const existing = await prisma.student.findUnique({ where: { id: req.params.id }, include: { parents: { select: { id: true } } } });
  if (!existing) throw notFound('Student not found.');
  const { parentIds, routeId, pickupStopId, dropoffStopId, ...rest } = req.body;
  if (parentIds) await assertParents(parentIds);
  const routeChanging = routeId !== undefined && (routeId ?? null) !== (existing.routeId ?? null);
  if (routeChanging && existing.routeId && (await prisma.trip.findFirst({ where: { routeId: existing.routeId, status: 'in_progress' }, select: { id: true } }))) {
    throw conflict("This student's current route has a trip in progress. Change the route after the trip ends.");
  }
  const assignment = await resolveRouteAssignment({ routeId, pickupStopId, dropoffStopId }, existing);
  const data = { ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)), ...assignment };
  if (parentIds) data.parents = { set: parentIds.map((id) => ({ id })) };
  const student = await prisma.student.update({ where: { id: existing.id }, data, include: studentInclude });
  await refreshParentBusRooms(existing.parents.map((p) => p.id), [existing.busId]);
  await auditReq(req, 'student.update', { entityType: 'student', entityId: student.id, summary: `Updated student ${student.fullName}` });
  res.json({ student });
});

router.delete('/:id', paramId(), async (req, res) => {
  const student = await prisma.student.findUnique({ where: { id: req.params.id }, include: { parents: { select: { id: true } } } });
  if (!student) throw notFound('Student not found.');
  await prisma.student.delete({ where: { id: student.id } }); // trip statuses cascade
  await refreshParentBusRooms(student.parents.map((p) => p.id), [student.busId]);
  await auditReq(req, 'student.delete', { entityType: 'student', entityId: student.id, summary: `Deleted student ${student.fullName}` });
  res.json({ ok: true });
});

export default router;

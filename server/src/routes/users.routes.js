import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { email, idSchema, imageDataUrl, nullableId, optionalPhone, paramId, password, phone, validate } from '../middleware/validate.js';
import { auditReq } from '../services/audit.service.js';
import { assignDriverToBus, setParentChildren } from '../services/assignment.service.js';
import { disconnectUser } from '../services/realtime.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { ilike, pagination, publicUser } from '../utils/serializers.js';
import { hashPassword } from './auth.routes.js';

const router = Router();
const ROLES = ['admin', 'driver', 'parent'];
const AVAILABILITY = ['available', 'on_duty', 'off_duty', 'on_leave'];
const ROLE_LABEL = { parent: 'parent', driver: 'driver', admin: 'administrator' };

const createSchema = z.object({
  role: z.enum(ROLES),
  fullName: z.string().trim().min(2).max(120),
  email,
  password,
  phone,
  address: z.string().trim().max(240).optional().default(''),
  profileImage: imageDataUrl,
  licenseNumber: z.string().trim().max(40).optional().default(''),
  availability: z.enum(AVAILABILITY).optional(),
  studentIds: z.array(idSchema).max(20).optional(),
  busId: nullableId.optional(),
});

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: email.optional(),
  password: password.optional(),
  phone: optionalPhone,
  address: z.string().trim().max(240).optional(),
  profileImage: imageDataUrl,
  licenseNumber: z.string().trim().max(40).optional(),
  availability: z.enum(AVAILABILITY).optional(),
  isActive: z.boolean().optional(),
  studentIds: z.array(idSchema).max(20).optional(),
  busId: nullableId.optional(),
});

const childSelect = {
  id: true,
  fullName: true,
  photo: true,
  grade: true,
  busId: true,
  routeId: true,
  bus: { select: { id: true, registrationNumber: true, name: true } },
  route: { select: { id: true, name: true, color: true } },
};
const driverBusSelect = {
  id: true,
  registrationNumber: true,
  name: true,
  status: true,
  route: { select: { id: true, name: true, color: true } },
};

router.get('/', async (req, res) => {
  const { role, search } = req.query;
  const { page, limit, skip } = pagination(req.query, { defaultLimit: 100, maxLimit: 500 });
  const where = {};
  if (ROLES.includes(role)) where.role = role;
  if (search) where.OR = [{ fullName: ilike(search) }, { email: ilike(search) }, { phone: ilike(search) }];
  const include = role === 'parent' ? { children: { select: childSelect } } : role === 'driver' ? { bus: { select: driverBusSelect } } : undefined;
  const [items, total] = await Promise.all([
    prisma.user.findMany({ where, include, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    prisma.user.count({ where }),
  ]);
  let completed = new Map();
  if (role === 'driver' && items.length) {
    const rows = await prisma.trip.groupBy({
      by: ['driverId'],
      where: { driverId: { in: items.map((u) => u.id) }, status: 'completed' },
      _count: { _all: true },
    });
    completed = new Map(rows.map((r) => [r.driverId, r._count._all]));
  }
  res.json({
    items: items.map((u) => ({ ...publicUser(u), ...(role === 'driver' ? { completedTrips: completed.get(u.id) ?? 0 } : {}) })),
    total,
    page,
    limit,
  });
});

router.get('/:id', paramId(), async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
    include: {
      children: { include: { bus: { select: { id: true, registrationNumber: true, name: true, status: true } }, route: { select: { id: true, name: true, code: true, color: true } }, pickupStop: true, dropoffStop: true } },
      bus: { select: driverBusSelect },
    },
  });
  if (!user) throw notFound('User not found.');
  const result = { user: publicUser(user) };
  if (user.role === 'driver') {
    result.trips = await prisma.trip.findMany({
      where: { driverId: user.id, status: { in: ['completed', 'in_progress', 'cancelled'] } },
      orderBy: { startTime: 'desc' },
      take: 50,
      include: { route: { select: { id: true, name: true, color: true } }, bus: { select: { id: true, registrationNumber: true } } },
    });
    const agg = await prisma.trip.aggregate({
      where: { driverId: user.id, status: 'completed' },
      _count: { _all: true },
      _sum: { distanceTravelled: true },
    });
    result.stats = { completedTrips: agg._count._all, distanceKm: Math.round((agg._sum.distanceTravelled ?? 0) / 100) / 10 };
  }
  res.json(result);
});

router.post('/', validate(createSchema), async (req, res) => {
  const { studentIds, busId, password: plain, ...data } = req.body;
  if (data.role !== 'driver') {
    delete data.licenseNumber;
    delete data.availability;
  }
  const user = await prisma.user.create({ data: { ...data, password: await hashPassword(plain) } });
  if (data.role === 'parent' && studentIds) await setParentChildren(user.id, studentIds);
  if (data.role === 'driver' && busId) await assignDriverToBus(user.id, busId);
  await auditReq(req, 'user.create', {
    entityType: 'user',
    entityId: user.id,
    summary: `Created ${ROLE_LABEL[user.role]} account for ${user.fullName}`,
  });
  res.status(201).json({ user: publicUser(user) });
});

router.patch('/:id', paramId(), validate(updateSchema), async (req, res) => {
  const existing = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!existing) throw notFound('User not found.');
  const { studentIds, busId, password: newPassword, ...rest } = req.body;
  if (existing.id === req.user.id && rest.isActive === false) throw badRequest('You cannot deactivate your own account.');
  const data = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
  if (newPassword) {
    data.password = await hashPassword(newPassword);
    data.tokenVersion = { increment: 1 };
  }
  const user = await prisma.user.update({ where: { id: existing.id }, data });
  if (newPassword || rest.isActive === false) disconnectUser(user.id);
  if (user.role === 'parent' && studentIds) await setParentChildren(user.id, studentIds);
  if (user.role === 'driver' && busId !== undefined) await assignDriverToBus(user.id, busId);
  await auditReq(req, 'user.update', {
    entityType: 'user',
    entityId: user.id,
    summary: `Updated ${ROLE_LABEL[user.role]} ${user.fullName}${newPassword ? ' (password reset)' : ''}`,
  });
  res.json({ user: publicUser(user) });
});

router.delete('/:id', paramId(), async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!user) throw notFound('User not found.');
  if (user.id === req.user.id) throw badRequest('You cannot delete your own account.');
  if (user.role === 'admin' && (await prisma.user.count({ where: { role: 'admin', isActive: true } })) <= 1) {
    throw badRequest('At least one administrator account must remain.');
  }
  if (user.role === 'driver' && (await prisma.trip.findFirst({ where: { driverId: user.id, status: 'in_progress' }, select: { id: true } }))) {
    throw conflict('This driver is currently on a trip.');
  }
  // Bus.driverId, Trip.driverId, Notification.sentById, AuditLog.actorId → SET NULL;
  // the user's own notifications and child links are removed by the database.
  await prisma.user.delete({ where: { id: user.id } });
  disconnectUser(user.id);
  await auditReq(req, 'user.delete', {
    entityType: 'user',
    entityId: user.id,
    summary: `Deleted ${ROLE_LABEL[user.role]} account of ${user.fullName}`,
  });
  res.json({ ok: true });
});

export default router;

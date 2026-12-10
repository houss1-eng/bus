import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { idSchema, isId, paramId, validate } from '../middleware/validate.js';
import { getLiveSnapshot } from '../services/gps.service.js';
import { buildPlan, publicPlan } from '../services/routePlan.service.js';
import { cancelScheduledTrip, endTrip, startTrip, updateStudentStatus } from '../services/trip.service.js';
import { forbidden, notFound } from '../utils/errors.js';
import { pagination, stopsInclude } from '../utils/serializers.js';

const router = Router();
const TRIP_STATUSES = ['scheduled', 'in_progress', 'completed', 'cancelled'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMPTY_COUNTS = { total: 0, pickedUp: 0, absent: 0, droppedOff: 0 };

/** Pickup counters per trip. */
export async function tripCounts(tripIds) {
  const map = new Map();
  if (!tripIds.length) return map;
  const rows = await prisma.studentTripStatus.groupBy({
    by: ['tripId', 'pickupStatus', 'dropoffStatus'],
    where: { tripId: { in: tripIds } },
    _count: { _all: true },
  });
  for (const r of rows) {
    const c = map.get(r.tripId) ?? { ...EMPTY_COUNTS };
    const n = r._count._all;
    c.total += n;
    if (r.pickupStatus === 'picked_up') c.pickedUp += n;
    if (r.pickupStatus === 'absent') c.absent += n;
    if (r.dropoffStatus === 'dropped_off') c.droppedOff += n;
    map.set(r.tripId, c);
  }
  return map;
}

export const tripListInclude = {
  bus: { select: { id: true, registrationNumber: true, name: true, color: true } },
  route: { select: { id: true, name: true, code: true, color: true } },
  driver: { select: { id: true, fullName: true, profileImage: true, phone: true } },
};

router.get('/', async (req, res) => {
  const where = {};
  const { status, date, from, to, direction, mode } = req.query;
  if (TRIP_STATUSES.includes(status)) where.status = status;
  if (['morning', 'afternoon'].includes(direction)) where.direction = direction;
  if (['live', 'demo'].includes(mode)) where.mode = mode;
  if (DATE.test(date ?? '')) where.scheduledDate = date;
  else if (DATE.test(from ?? '') || DATE.test(to ?? '')) {
    where.scheduledDate = {};
    if (DATE.test(from ?? '')) where.scheduledDate.gte = from;
    if (DATE.test(to ?? '')) where.scheduledDate.lte = to;
  }
  for (const key of ['routeId', 'busId', 'driverId']) if (isId(req.query[key])) where[key] = req.query[key];
  const { page, limit, skip } = pagination(req.query, { defaultLimit: 25, maxLimit: 100 });
  const [items, total] = await Promise.all([
    prisma.trip.findMany({
      where,
      include: tripListInclude,
      orderBy: [{ scheduledDate: 'desc' }, { startTime: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.trip.count({ where }),
  ]);
  const counts = await tripCounts(items.map((t) => t.id));
  res.json({ items: items.map((t) => ({ ...t, counts: counts.get(t.id) ?? EMPTY_COUNTS })), total, page, limit });
});

router.get('/:id', paramId(), async (req, res) => {
  const trip = await prisma.trip.findUnique({
    where: { id: req.params.id },
    include: {
      ...tripListInclude,
      route: { include: stopsInclude },
      gpsHistory: { orderBy: { timestamp: 'asc' }, select: { lat: true, lng: true, speed: true, heading: true, accuracy: true, timestamp: true } },
    },
  });
  if (!trip) throw notFound('Trip not found.');
  const statuses = await prisma.studentTripStatus.findMany({
    where: { tripId: trip.id },
    include: { student: { select: { id: true, fullName: true, photo: true, grade: true } }, stop: { select: { id: true, name: true } } },
    orderBy: { student: { fullName: 'asc' } },
  });
  res.json({
    trip,
    plan: trip.route ? publicPlan(buildPlan(trip.route, trip.direction, trip.startPoint, trip.stopOrder)) : null,
    statuses,
    snapshot: trip.status === 'in_progress' ? await getLiveSnapshot(trip.id) : null,
  });
});

const demoSchema = z.object({
  routeId: idSchema,
  direction: z.enum(['morning', 'afternoon']).default('morning'),
  multiplier: z.number().min(1).max(4).optional().default(1),
});

/** Admin-started demo trip (DEMO_MODE only) – used to showcase several moving buses. */
router.post('/demo', validate(demoSchema), async (req, res) => {
  if (!env.demoMode) throw forbidden('Demo simulation is disabled on this server.');
  const route = await prisma.route.findUnique({ where: { id: req.body.routeId }, include: { ...stopsInclude, assignedBus: true } });
  if (!route) throw notFound('Route not found.');
  const trip = await startTrip({
    route,
    bus: route.assignedBus,
    direction: req.body.direction,
    mode: 'demo',
    multiplier: req.body.multiplier,
    actor: req.user,
  });
  res.status(201).json({ trip });
});

router.post('/:id/end', paramId(), async (req, res) => {
  res.json({ trip: await endTrip(req.params.id, { actor: req.user, reason: 'ended_by_admin' }) });
});

router.post('/:id/cancel', paramId(), async (req, res) => {
  res.json({ trip: await cancelScheduledTrip(req.params.id, req.user) });
});

router.patch(
  '/:id/students/:studentId',
  paramId(),
  paramId('studentId'),
  validate(z.object({ status: z.enum(['waiting', 'picked_up', 'absent', 'dropped_off']) })),
  async (req, res) => {
    const trip = await prisma.trip.findUnique({ where: { id: req.params.id } });
    if (!trip) throw notFound('Trip not found.');
    res.json({ status: await updateStudentStatus(trip, req.params.studentId, req.body.status, req.user) });
  },
);

export default router;

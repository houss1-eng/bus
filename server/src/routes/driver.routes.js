import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { idSchema, latitude, longitude, paramId, validate } from '../middleware/validate.js';
import { getLiveSnapshot, ingestLocation } from '../services/gps.service.js';
import { buildPlan, publicPlan } from '../services/routePlan.service.js';
import { openMonths, subscribedIn } from '../services/subscription.service.js';
import { endTrip, ensureTripsForDate, reportDelay, startTrip, updateStudentStatus } from '../services/trip.service.js';
import { badRequest, notFound } from '../utils/errors.js';
import { stopsInclude } from '../utils/serializers.js';
import { dateKey, monthKey } from '../utils/time.js';

const router = Router();

/** Loads a trip and guarantees it belongs to the signed-in driver. */
async function driverTrip(req) {
  const trip = await prisma.trip.findUnique({ where: { id: req.params.id } });
  if (!trip || trip.driverId !== req.user.id) throw notFound('Trip not found.');
  return trip;
}

const studentSelect = { id: true, fullName: true, photo: true, grade: true, pickupStopId: true, dropoffStopId: true, pickupTime: true, dropoffTime: true };

router.get('/overview', async (req, res) => {
  const bus = await prisma.bus.findUnique({ where: { driverId: req.user.id }, include: { route: { include: stopsInclude } } });
  if (!bus) return res.json({ bus: null, route: null, students: [], todayTrips: [], activeTrip: null, statuses: [], plans: null });
  const { route, ...busData } = bus;
  await ensureTripsForDate();
  const [todayTrips, activeTrip, students] = await Promise.all([
    prisma.trip.findMany({ where: { busId: bus.id, scheduledDate: dateKey() }, orderBy: { createdAt: 'asc' } }),
    prisma.trip.findFirst({ where: { busId: bus.id, status: 'in_progress' } }),
    // Only children with a confirmed bus subscription for this month.
    route
      ? prisma.student.findMany({ where: { routeId: route.id, isActive: true, ...subscribedIn(monthKey()) }, select: studentSelect, orderBy: { fullName: 'asc' } })
      : [],
  ]);
  const statuses = activeTrip ? await prisma.studentTripStatus.findMany({ where: { tripId: activeTrip.id } }) : [];
  res.json({
    bus: busData,
    route,
    students,
    todayTrips,
    activeTrip: activeTrip && { ...activeTrip, snapshot: await getLiveSnapshot(activeTrip.id) },
    statuses,
    plans: route
      ? {
          // A running morning trip starts where the bus was when the driver started it.
          morning: publicPlan(buildPlan(route, 'morning', activeTrip?.direction === 'morning' ? activeTrip.startPoint : null)),
          afternoon: publicPlan(buildPlan(route, 'afternoon')),
        }
      : null,
  });
});

/** The children with a confirmed bus subscription on this driver's route, for a month. */
router.get('/subscriptions', async (req, res) => {
  const months = openMonths();
  const month = months.includes(req.query.month) ? req.query.month : months[0];
  const bus = await prisma.bus.findUnique({
    where: { driverId: req.user.id },
    select: {
      id: true,
      registrationNumber: true,
      route: {
        select: {
          id: true,
          name: true,
          color: true,
          flexible: true,
          stops: { orderBy: { order: 'asc' }, select: { id: true, name: true, address: true, order: true, pickupTime: true, dropoffTime: true } },
        },
      },
    },
  });
  if (!bus?.route) return res.json({ months, month, route: null, items: [] });
  const subscriptions = await prisma.subscription.findMany({
    where: { month, status: 'approved', student: { routeId: bus.route.id, isActive: true } },
    select: { id: true, decidedAt: true, phone: true, pickupAddress: true, student: { select: studentSelect } },
  });
  const order = new Map(bus.route.stops.map((s, i) => [s.id, i]));
  const items = subscriptions
    .map((s) => ({ id: s.id, confirmedAt: s.decidedAt, phone: s.phone, address: s.pickupAddress, student: s.student }))
    .sort(
      (a, b) =>
        (order.get(a.student.pickupStopId) ?? 999) - (order.get(b.student.pickupStopId) ?? 999) ||
        a.student.fullName.localeCompare(b.student.fullName),
    );
  res.json({ months, month, route: bus.route, items });
});

router.get('/trips', async (req, res) => {
  const items = await prisma.trip.findMany({
    where: { driverId: req.user.id, status: { in: ['completed', 'cancelled'] } },
    orderBy: { startTime: { sort: 'desc', nulls: 'last' } },
    take: Math.min(100, Number(req.query.limit) || 30),
    include: { route: { select: { id: true, name: true, color: true } } },
  });
  res.json({ items });
});

const startSchema = z.object({
  direction: z.enum(['morning', 'afternoon']),
  mode: z.enum(['live', 'demo']).default('live'),
  multiplier: z.number().min(1).max(4).optional().default(1),
  // Where the phone is when the driver starts: the route starts there (there is no depot).
  start: z.object({ lat: latitude, lng: longitude }).optional(),
});

router.post('/trips/start', validate(startSchema), async (req, res) => {
  const bus = await prisma.bus.findUnique({ where: { driverId: req.user.id }, include: { route: { include: stopsInclude } } });
  if (!bus) throw badRequest('No bus is assigned to you yet. Please contact the school administration.');
  if (!bus.route) throw badRequest('Your bus has no route assigned yet. Please contact the school administration.');
  if (req.body.mode === 'demo' && !env.demoMode) throw badRequest('Demo simulation is not available on this server.');
  const { start, ...options } = req.body;
  const trip = await startTrip({ route: bus.route, bus, ...options, startPoint: start ?? null, actor: req.user });
  res.status(201).json({ trip });
});

router.post('/trips/:id/end', paramId(), async (req, res) => {
  await driverTrip(req);
  res.json({ trip: await endTrip(req.params.id, { actor: req.user }) });
});

const gpsLimiter = rateLimit({ windowMs: 60000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
const locationSchema = z.object({
  lat: latitude,
  lng: longitude,
  accuracy: z.number().min(0).max(100000).nullable().optional(),
  speed: z.number().nullable().optional(),
  heading: z.number().nullable().optional(),
  timestamp: z.union([z.number(), z.string()]).optional(),
});

/** REST fallback for GPS when the WebSocket is unavailable. */
router.post('/trips/:id/location', paramId(), gpsLimiter, validate(locationSchema), async (req, res) => {
  const trip = await driverTrip(req);
  const result = await ingestLocation(trip.id, req.body, { source: 'device', userId: req.user.id });
  res.json({ accepted: result.accepted, reason: result.reason });
});

router.patch(
  '/trips/:id/students/:studentId',
  paramId(),
  paramId('studentId'),
  validate(z.object({ status: z.enum(['waiting', 'picked_up', 'absent', 'dropped_off']) })),
  async (req, res) => {
    const trip = await driverTrip(req);
    res.json({ status: await updateStudentStatus(trip, req.params.studentId, req.body.status, req.user) });
  },
);

/** Drops off every student currently on board (e.g. on arrival at school). */
router.post(
  '/trips/:id/students/drop-all',
  paramId(),
  validate(z.object({ studentIds: z.array(idSchema).max(200).optional() })),
  async (req, res) => {
    const trip = await driverTrip(req);
    const where = { tripId: trip.id, pickupStatus: 'picked_up', dropoffStatus: 'pending' };
    if (req.body.studentIds?.length) where.studentId = { in: req.body.studentIds };
    const onBoard = await prisma.studentTripStatus.findMany({ where, select: { studentId: true } });
    const statuses = [];
    for (const s of onBoard) statuses.push(await updateStudentStatus(trip, s.studentId, 'dropped_off', req.user));
    res.json({ updated: statuses.length, statuses });
  },
);

router.post(
  '/trips/:id/delay',
  paramId(),
  validate(z.object({ minutes: z.number().int().min(1).max(120), reason: z.string().trim().max(120).optional() })),
  async (req, res) => {
    const trip = await driverTrip(req);
    const updated = await reportDelay(trip, req.body.minutes, req.body.reason, req.user);
    res.json({ ok: true, delayMinutes: updated.delayMinutes });
  },
);

export default router;

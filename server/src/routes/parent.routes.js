import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { idSchema, imageDataUrl, latitude, longitude, paramId, validate } from '../middleware/validate.js';
import { haversine } from '../utils/geo.js';
import { auditReq } from '../services/audit.service.js';
import { getLiveSnapshot } from '../services/gps.service.js';
import { buildPlan, publicPlan } from '../services/routePlan.service.js';
import { SAME_HOME_M, lastHomePoint, moveHome, notifyAdminsOfRequest, openMonths } from '../services/subscription.service.js';
import { reportLate, rideToday, setRide } from '../services/ride.service.js';
import { ensureTripsForDate } from '../services/trip.service.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { publicBus, publicDriver, publicRoute, stopsInclude } from '../utils/serializers.js';
import { dateKey, monthKey, monthLabel, zonedParts } from '../utils/time.js';

const router = Router();

/** Parents only ever see their own children. */
async function ownChild(req) {
  const student = await prisma.student.findFirst({ where: { id: req.params.id, parents: { some: { id: req.user.id } } } });
  if (!student) throw notFound('Child not found.');
  return student;
}

/**
 * The stops of a flexible route are other children's homes: a parent only sees their own
 * child's stop, the depot and the school. The route line is left out too, because its
 * corners would show where the other stops are.
 */
function ownStopsOnly(student, route, plan) {
  const out = publicRoute(route);
  if (!route?.flexible || !out) return { route: out, plan };
  const own = new Set([student.pickupStopId, student.dropoffStopId].filter(Boolean));
  return {
    route: { ...out, stops: out.stops.filter((s) => own.has(s.id)), distance: 0 },
    plan: plan && { ...plan, path: [], waypoints: plan.waypoints.filter((w) => w.type !== 'stop' || own.has(w.stopId)) },
  };
}

router.get('/overview', async (req, res) => {
  const students = await prisma.student.findMany({
    where: { isActive: true, parents: { some: { id: req.user.id } } },
    orderBy: { fullName: 'asc' },
    include: {
      route: { include: stopsInclude },
      bus: { include: { driver: { select: { id: true, fullName: true, phone: true, profileImage: true } } } },
    },
  });
  const today = dateKey();
  // Today's trips exist even when the driver has not opened the app yet (the parent's "Today" card).
  await ensureTripsForDate(today);
  const defaultDirection = zonedParts().hour < 12 ? 'morning' : 'afternoon';

  const children = await Promise.all(
    students.map(async (student) => {
      const { route, bus } = student;
      const [activeTrip, todayTrips] = route
        ? await Promise.all([
            prisma.trip.findFirst({ where: { routeId: route.id, status: 'in_progress' } }),
            prisma.trip.findMany({
              where: { routeId: route.id, scheduledDate: today },
              select: { id: true, direction: true, status: true, mode: true, startTime: true, endTime: true, kind: true },
              orderBy: { createdAt: 'asc' },
            }),
          ])
        : [null, []];
      const todayStatuses = todayTrips.length
        ? await prisma.studentTripStatus.findMany({ where: { studentId: student.id, tripId: { in: todayTrips.map((t) => t.id) } } })
        : [];
      const tripStatus = activeTrip ? todayStatuses.find((s) => s.tripId === activeTrip.id) ?? null : null;
      return {
        student: {
          id: student.id,
          fullName: student.fullName,
          photo: student.photo,
          grade: student.grade,
          pickupStopId: student.pickupStopId,
          dropoffStopId: student.dropoffStopId,
          pickupTime: student.pickupTime,
          dropoffTime: student.dropoffTime,
        },
        ...ownStopsOnly(student, route, route ? publicPlan(buildPlan(route, activeTrip?.direction ?? defaultDirection, activeTrip?.startPoint, activeTrip?.stopOrder)) : null),
        bus: publicBus(bus, { includeLocation: Boolean(activeTrip) }),
        driver: publicDriver(bus?.driver),
        activeTrip: activeTrip && {
          id: activeTrip.id,
          direction: activeTrip.direction,
          mode: activeTrip.mode,
          status: activeTrip.status,
          startTime: activeTrip.startTime,
          delayMinutes: activeTrip.delayMinutes,
          delayReason: activeTrip.delayReason,
          lastLocation: activeTrip.lastLocation,
          snapshot: activeTrip ? await getLiveSnapshot(activeTrip.id) : null,
        },
        tripStatus,
        today: todayTrips.map((t) => ({ ...t, studentStatus: todayStatuses.find((s) => s.tripId === t.id) ?? null })),
        // "Not riding today" for the morning and afternoon trips.
        rideToday: route ? await rideToday(student, todayTrips) : null,
      };
    }),
  );
  res.json({ children, serverTime: new Date().toISOString() });
});

router.get('/children/:id/history', paramId(), async (req, res) => {
  const student = await ownChild(req);
  const statuses = await prisma.studentTripStatus.findMany({
    where: { studentId: student.id },
    orderBy: { createdAt: 'desc' },
    take: Math.min(120, Number(req.query.limit) || 60),
    include: {
      trip: {
        select: {
          direction: true,
          scheduledDate: true,
          startTime: true,
          endTime: true,
          status: true,
          mode: true,
          bus: { select: { id: true, registrationNumber: true, name: true } },
          route: { select: { id: true, name: true, color: true } },
        },
      },
    },
  });
  const items = statuses.map((s) => ({
    id: s.id,
    date: s.trip.scheduledDate,
    direction: s.trip.direction,
    tripStatus: s.trip.status,
    mode: s.trip.mode,
    startTime: s.trip.startTime,
    endTime: s.trip.endTime,
    bus: s.trip.bus,
    route: s.trip.route,
    pickupStatus: s.pickupStatus,
    dropoffStatus: s.dropoffStatus,
    pickupTime: s.pickupTime,
    dropoffTime: s.dropoffTime,
  }));
  const completed = items.filter((i) => i.tripStatus === 'completed');
  res.json({
    student: { id: student.id, fullName: student.fullName, photo: student.photo },
    items,
    stats: {
      trips: completed.length,
      boarded: completed.filter((i) => i.pickupStatus === 'picked_up').length,
      absent: completed.filter((i) => i.pickupStatus === 'absent').length,
    },
  });
});

/** The family moved house: a new pick-up point for the child's current subscriptions. */
router.post(
  '/children/:id/move',
  paramId(),
  validate(
    z.object({
      pickupLat: latitude,
      pickupLng: longitude,
      pickupAddress: z.string().trim().max(160).optional().default(''),
      movedHouse: z.literal(true, { message: 'Confirm that you moved house' }),
    }),
  ),
  async (req, res) => {
    const student = await ownChild(req);
    const point = { lat: req.body.pickupLat, lng: req.body.pickupLng };
    const schools = await prisma.route.findMany({ where: { isActive: true }, select: { destination: true } });
    if (schools.length && !schools.some((r) => haversine(r.destination, point) <= MAX_SCHOOL_DISTANCE_M)) {
      throw badRequest('This point is too far from the school. Check the pick-up point on the map.');
    }
    const previous = await lastHomePoint(student.id);
    if (previous && haversine(previous, point) <= SAME_HOME_M) throw badRequest('This is the same place as the current pick-up point.');
    const updated = await moveHome({ student, point, address: req.body.pickupAddress, actor: req.user });
    await auditReq(req, 'subscription.move', { entityType: 'student', entityId: student.id, summary: `New pick-up point for ${student.fullName} (moved house)` });
    res.json({ ok: true, updated });
  },
);

/** "My child is a few minutes late, please wait" (morning trip). */
router.post('/children/:id/late', paramId(), validate(z.object({ minutes: z.number().int() })), async (req, res) => {
  const student = await ownChild(req);
  await ensureTripsForDate();
  res.json(await reportLate({ student, minutes: req.body.minutes, actor: req.user }));
});

/** The parent says their child is (absent=false) or is not (absent=true) taking today's trip. */
router.post(
  '/children/:id/ride',
  paramId(),
  validate(z.object({ direction: z.enum(['morning', 'afternoon']), absent: z.boolean() })),
  async (req, res) => {
    await ownChild(req);
    const student = await prisma.student.findUnique({ where: { id: req.params.id }, include: { parents: { select: { id: true } } } });
    const subscribed = await prisma.subscription.findFirst({ where: { studentId: student.id, month: monthKey(), status: 'approved' }, select: { id: true } });
    if (!subscribed) throw badRequest('Your child has no confirmed bus subscription this month.');
    await ensureTripsForDate();
    res.json(await setRide({ student, direction: req.body.direction, absent: req.body.absent, actor: req.user }));
  },
);

router.patch(
  '/children/:id',
  paramId(),
  validate(z.object({ photo: imageDataUrl, grade: z.string().trim().max(40).optional() })),
  async (req, res) => {
    const student = await ownChild(req);
    const data = {};
    if (req.body.photo !== undefined) data.photo = req.body.photo;
    if (req.body.grade !== undefined) data.grade = req.body.grade;
    const updated = await prisma.student.update({ where: { id: student.id }, data });
    await auditReq(req, 'student.update', { entityType: 'student', entityId: student.id, summary: `Parent updated ${student.fullName}'s profile` });
    res.json({ student: { id: updated.id, fullName: updated.fullName, photo: updated.photo, grade: updated.grade } });
  },
);

// ── Monthly bus subscriptions ──────────────────────────────────────────

const subscriptionSelect = {
  id: true,
  studentId: true,
  month: true,
  status: true,
  parentNote: true,
  adminNote: true,
  phone: true,
  pickupLat: true,
  pickupLng: true,
  pickupAddress: true,
  createdAt: true,
  decidedAt: true,
};

/** Home points further than this from every school are refused as mistakes. */
const MAX_SCHOOL_DISTANCE_M = 60000;

router.get('/subscriptions', async (req, res) => {
  const children = await prisma.student.findMany({
    where: { isActive: true, parents: { some: { id: req.user.id } } },
    orderBy: { fullName: 'asc' },
    select: {
      id: true,
      fullName: true,
      photo: true,
      grade: true,
      route: { select: { id: true, name: true, color: true } },
      pickupStop: { select: { id: true, name: true } },
    },
  });
  const items = await prisma.subscription.findMany({
    where: { studentId: { in: children.map((c) => c.id) } },
    orderBy: [{ month: 'desc' }, { createdAt: 'desc' }],
    take: 120,
    select: subscriptionSelect,
  });
  // Centre the map on the school when there is no home point yet.
  const school = await prisma.route.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, select: { destination: true } });
  res.json({ months: openMonths(), children, items, phone: req.user.phone, school: school?.destination ?? null });
});

router.post(
  '/subscriptions',
  validate(
    z.object({
      studentId: idSchema,
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      note: z.string().trim().max(300).optional().default(''),
      phone: z.string().trim().min(6, 'enter a phone number').max(30).regex(/^[+\d\s().-]+$/, 'must be a valid phone number'),
      pickupLat: latitude,
      pickupLng: longitude,
      pickupAddress: z.string().trim().max(160).optional().default(''),
      // A different pick-up point than before is only accepted when the family moved house.
      movedHouse: z.boolean().optional().default(false),
    }),
  ),
  async (req, res) => {
    const { studentId, month, note, phone, pickupLat, pickupLng, pickupAddress, movedHouse } = req.body;
    if (!openMonths().includes(month)) throw badRequest('You can ask for the current month or the next one.');
    const schools = await prisma.route.findMany({ where: { isActive: true }, select: { destination: true } });
    const point = { lat: pickupLat, lng: pickupLng };
    if (schools.length && !schools.some((r) => haversine(r.destination, point) <= MAX_SCHOOL_DISTANCE_M)) {
      throw badRequest('This point is too far from the school. Check the pick-up point on the map.');
    }
    const student = await prisma.student.findFirst({
      where: { id: studentId, isActive: true, parents: { some: { id: req.user.id } } },
      select: { id: true, fullName: true },
    });
    if (!student) throw notFound('Child not found.');

    const previous = await lastHomePoint(studentId);
    const moved = previous && haversine(previous, point) > SAME_HOME_M;
    if (moved && !movedHouse) {
      throw badRequest('The pick-up point can only change when you move house. Tick "We moved house" to use a new address.');
    }
    const existing = await prisma.subscription.findUnique({ where: { studentId_month: { studentId, month } } });
    if (existing && ['pending', 'approved'].includes(existing.status)) {
      throw conflict(existing.status === 'approved' ? 'This month is already confirmed.' : 'A request for this month is already waiting for the school.');
    }
    const fields = {
      status: 'pending',
      requestedById: req.user.id,
      parentNote: note,
      phone,
      pickupLat,
      pickupLng,
      pickupAddress,
      decidedById: null,
      decidedAt: null,
      adminNote: '',
    };
    const subscription = existing
      ? await prisma.subscription.update({ where: { id: existing.id }, data: { ...fields, createdAt: new Date() }, select: subscriptionSelect })
      : await prisma.subscription.create({ data: { ...fields, studentId, month }, select: subscriptionSelect });

    await auditReq(req, 'subscription.request', {
      entityType: 'subscription',
      entityId: subscription.id,
      summary: `Asked for the bus subscription of ${student.fullName} for ${monthLabel(month)}`,
    });
    // The number becomes the parent's contact number if their profile has none.
    if (!req.user.phone) await prisma.user.update({ where: { id: req.user.id }, data: { phone } });
    // A move applies to the child's other current subscriptions too (and the route follows).
    if (moved) {
      const child = await prisma.student.findUnique({ where: { id: studentId } });
      await moveHome({ student: child, point, address: pickupAddress, actor: req.user }).catch(() => {});
    }
    await notifyAdminsOfRequest(subscription, student, req.user);
    res.status(201).json({ subscription });
  },
);

router.delete('/subscriptions/:id', paramId(), async (req, res) => {
  const subscription = await prisma.subscription.findFirst({
    where: { id: req.params.id, student: { parents: { some: { id: req.user.id } } } },
    include: { student: { select: { fullName: true } } },
  });
  if (!subscription) throw notFound('Request not found.');
  // Conditional, so a request confirmed in the meantime is not cancelled by mistake.
  const { count } = await prisma.subscription.updateMany({ where: { id: subscription.id, status: 'pending' }, data: { status: 'cancelled' } });
  if (!count) throw conflict('Only a request that is still waiting can be cancelled.');
  await auditReq(req, 'subscription.cancel', {
    entityType: 'subscription',
    entityId: subscription.id,
    summary: `Cancelled the bus subscription request of ${subscription.student.fullName} for ${monthLabel(subscription.month)}`,
  });
  res.json({ ok: true });
});

export default router;

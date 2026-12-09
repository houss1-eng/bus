import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { idSchema, imageDataUrl, paramId, validate } from '../middleware/validate.js';
import { auditReq } from '../services/audit.service.js';
import { getLiveSnapshot } from '../services/gps.service.js';
import { buildPlan, publicPlan } from '../services/routePlan.service.js';
import { notifyAdminsOfRequest, openMonths } from '../services/subscription.service.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { publicBus, publicDriver, publicRoute, stopsInclude } from '../utils/serializers.js';
import { dateKey, monthLabel, zonedParts } from '../utils/time.js';

const router = Router();

/** Parents only ever see their own children. */
async function ownChild(req) {
  const student = await prisma.student.findFirst({ where: { id: req.params.id, parents: { some: { id: req.user.id } } } });
  if (!student) throw notFound('Child not found.');
  return student;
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
        route: publicRoute(route),
        bus: publicBus(bus, { includeLocation: Boolean(activeTrip) }),
        driver: publicDriver(bus?.driver),
        plan: route ? publicPlan(buildPlan(route, activeTrip?.direction ?? defaultDirection)) : null,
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
  createdAt: true,
  decidedAt: true,
};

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
  res.json({ months: openMonths(), children, items });
});

router.post(
  '/subscriptions',
  validate(z.object({ studentId: idSchema, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), note: z.string().trim().max(300).optional().default('') })),
  async (req, res) => {
    const { studentId, month, note } = req.body;
    if (!openMonths().includes(month)) throw badRequest('You can ask for the current month or the next one.');
    const student = await prisma.student.findFirst({
      where: { id: studentId, isActive: true, parents: { some: { id: req.user.id } } },
      select: { id: true, fullName: true },
    });
    if (!student) throw notFound('Child not found.');

    const existing = await prisma.subscription.findUnique({ where: { studentId_month: { studentId, month } } });
    if (existing && ['pending', 'approved'].includes(existing.status)) {
      throw conflict(existing.status === 'approved' ? 'This month is already confirmed.' : 'A request for this month is already waiting for the school.');
    }
    const fields = { status: 'pending', requestedById: req.user.id, parentNote: note, decidedById: null, decidedAt: null, adminNote: '' };
    const subscription = existing
      ? await prisma.subscription.update({ where: { id: existing.id }, data: { ...fields, createdAt: new Date() }, select: subscriptionSelect })
      : await prisma.subscription.create({ data: { ...fields, studentId, month }, select: subscriptionSelect });

    await auditReq(req, 'subscription.request', {
      entityType: 'subscription',
      entityId: subscription.id,
      summary: `Asked for the bus subscription of ${student.fullName} for ${monthLabel(month)}`,
    });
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

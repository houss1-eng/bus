import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { imageDataUrl, paramId, validate } from '../middleware/validate.js';
import { auditReq } from '../services/audit.service.js';
import { getLiveSnapshot } from '../services/gps.service.js';
import { buildPlan, publicPlan } from '../services/routePlan.service.js';
import { notFound } from '../utils/errors.js';
import { publicBus, publicDriver, publicRoute, stopsInclude } from '../utils/serializers.js';
import { dateKey, zonedParts } from '../utils/time.js';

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

export default router;

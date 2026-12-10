import { Router } from 'express';
import { prisma } from '../config/db.js';
import { getLiveSnapshot } from '../services/gps.service.js';
import { buildPlan, publicPlan } from '../services/routePlan.service.js';
import { stopsInclude } from '../utils/serializers.js';
import { addDays, dateKey } from '../utils/time.js';
import { tripCounts } from './trips.routes.js';

const router = Router();

router.get('/stats', async (_req, res) => {
  const today = dateKey();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const inWeek = { gte: days[0], lte: today };

  const [parents, students, drivers, buses, activeBuses, onRoute, completedToday, pendingToday, completedTotal, busStatusRows, routeRows, tripRows, attendanceRows, recentActivity] =
    await Promise.all([
      prisma.user.count({ where: { role: 'parent' } }),
      prisma.student.count({ where: { isActive: true } }),
      prisma.user.count({ where: { role: 'driver' } }),
      prisma.bus.count(),
      prisma.bus.count({ where: { status: { notIn: ['maintenance', 'offline'] }, driverId: { not: null } } }),
      prisma.trip.count({ where: { status: 'in_progress' } }),
      prisma.trip.count({ where: { status: 'completed', scheduledDate: today } }),
      prisma.trip.count({ where: { status: 'scheduled', scheduledDate: today } }),
      prisma.trip.count({ where: { status: 'completed' } }),
      prisma.bus.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.student.groupBy({ by: ['routeId'], where: { isActive: true }, _count: { _all: true } }),
      prisma.trip.groupBy({ by: ['scheduledDate', 'direction'], where: { status: 'completed', scheduledDate: inWeek }, _count: { _all: true } }),
      prisma.$queryRaw`
        SELECT t."scheduledDate" AS date,
               COUNT(*) FILTER (WHERE s."pickupStatus" = 'picked_up')::int AS boarded,
               COUNT(*) FILTER (WHERE s."pickupStatus" = 'absent')::int AS absent
        FROM "StudentTripStatus" s
        JOIN "Trip" t ON t.id = s."tripId"
        WHERE t.status = 'completed' AND t."scheduledDate" BETWEEN ${days[0]} AND ${today}
        GROUP BY t."scheduledDate"`,
      prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }),
    ]);

  const routes = await prisma.route.findMany({
    where: { id: { in: routeRows.map((r) => r.routeId).filter(Boolean) } },
    select: { id: true, name: true, code: true, color: true },
  });
  res.json({
    counts: { parents, students, drivers, buses, activeBuses, onRoute, completedToday, pendingToday, completedTotal },
    charts: {
      tripsByDay: days.map((d) => ({
        date: d,
        morning: tripRows.find((r) => r.scheduledDate === d && r.direction === 'morning')?._count._all ?? 0,
        afternoon: tripRows.find((r) => r.scheduledDate === d && r.direction === 'afternoon')?._count._all ?? 0,
      })),
      attendanceByDay: days.map((d) => {
        const row = attendanceRows.find((r) => r.date === d);
        return { date: d, boarded: row?.boarded ?? 0, absent: row?.absent ?? 0 };
      }),
      busStatus: busStatusRows.map((r) => ({ status: r.status, count: r._count._all })),
      studentsPerRoute: routeRows
        .map((r) => {
          const route = routes.find((x) => x.id === r.routeId);
          return { route: route ? route.code || route.name : 'Unassigned', name: route?.name ?? 'Unassigned', color: route?.color ?? null, count: r._count._all };
        })
        .sort((a, b) => b.count - a.count),
    },
    recentActivity,
  });
});

/** Everything the live monitor needs: every bus, its route plan and running trip. */
router.get('/live', async (_req, res) => {
  const buses = await prisma.bus.findMany({
    orderBy: { registrationNumber: 'asc' },
    include: {
      driver: { select: { id: true, fullName: true, phone: true, profileImage: true } },
      route: { include: stopsInclude },
      trips: { where: { status: 'in_progress' }, include: { route: { include: stopsInclude } }, take: 1 },
    },
  });
  const active = buses.flatMap((b) => b.trips);
  const counts = await tripCounts(active.map((t) => t.id));
  const snapshots = new Map(await Promise.all(active.map(async (t) => [t.id, await getLiveSnapshot(t.id)])));
  res.json({
    buses: buses.map(({ trips, route, ...bus }) => {
      const trip = trips[0] ?? null;
      const planRoute = trip?.route ?? route;
      return {
        bus,
        route: route && {
          id: route.id,
          name: route.name,
          code: route.code,
          color: route.color,
          stops: route.stops,
          startingPoint: route.startingPoint,
          destination: route.destination,
        },
        plan: planRoute ? publicPlan(buildPlan(planRoute, trip?.direction ?? 'morning', trip?.startPoint, trip?.stopOrder)) : null,
        activeTrip: trip && {
          ...trip,
          route: undefined,
          counts: counts.get(trip.id) ?? { total: 0, pickedUp: 0, absent: 0, droppedOff: 0 },
          snapshot: snapshots.get(trip.id) ?? null,
        },
      };
    }),
  });
});

export default router;

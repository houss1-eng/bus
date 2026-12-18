/**
 * Flexible routes: instead of fixed stops drawn by an administrator, the stops of a flexible
 * route are the home points that parents gave for the children confirmed for the month.
 *
 * A rebuild groups homes that are close together into one stop, orders the stops for the
 * shortest drive from the furthest stop to the school, estimates the pick-up and drop-off times and links
 * every confirmed child to their stop. It never runs while a trip of the route is in progress.
 */
import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { advisoryLock, prisma } from '../config/db.js';
import { haversine } from '../utils/geo.js';
import { logger } from '../utils/logger.js';
import { hmToMinutes, monthKey } from '../utils/time.js';
import { emitToBus } from './realtime.js';
import { DWELL_SEC, PLANNING_SPEED_KMH, fetchRoadGeometry, furthestFrom, optimizeStopOrder, routeMetrics } from './routePlan.service.js';

/** Homes closer than this share one stop. */
export const MERGE_RADIUS_M = 120;
/** Streets are longer than straight lines. */
const ROAD_FACTOR = 1.3;
const SPEED_MS = PLANNING_SPEED_KMH / 3.6;

const pad = (n) => String(n).padStart(2, '0');
const toHm = (minutes) => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};
const travelMin = (a, b) => (haversine(a, b) * ROAD_FACTOR) / SPEED_MS / 60;

/** Groups points so that every point is within MERGE_RADIUS_M of its group's centre. */
function cluster(points) {
  const groups = [];
  for (const p of points) {
    const group = groups.find((g) => haversine(g, p) <= MERGE_RADIUS_M);
    if (group) {
      group.members.push(p);
      group.lat = group.members.reduce((s, m) => s + m.lat, 0) / group.members.length;
      group.lng = group.members.reduce((s, m) => s + m.lng, 0) / group.members.length;
    } else {
      groups.push({ lat: p.lat, lng: p.lng, members: [p] });
    }
  }
  return groups;
}

/** The home point of every child confirmed for `month` on the route. */
async function confirmedHomes(tx, routeId, month) {
  const subscriptions = await tx.subscription.findMany({
    where: { month, status: 'approved', student: { routeId, isActive: true } },
    select: {
      pickupLat: true,
      pickupLng: true,
      pickupAddress: true,
      student: { select: { id: true, pickupStop: { select: { lat: true, lng: true, address: true } } } },
    },
  });
  return subscriptions
    .map((s) => {
      // Requests made before home points existed fall back to the child's current stop.
      const lat = s.pickupLat ?? s.student.pickupStop?.lat;
      const lng = s.pickupLng ?? s.student.pickupStop?.lng;
      return lat == null || lng == null ? null : { studentId: s.student.id, lat, lng, address: s.pickupAddress || s.student.pickupStop?.address || '' };
    })
    .filter(Boolean);
}

/**
 * Rebuilds the stops of a flexible route for a month (the current one by default).
 * Returns null when nothing was done (not flexible, or a trip is in progress).
 */
export async function rebuildFlexibleRoute(routeId, month = monthKey()) {
  const result = await prisma.$transaction(
    async (tx) => {
      // One rebuild of a route at a time, even across server instances (busy: the next trigger does it).
      if (!(await advisoryLock(tx, `flex-route:${routeId}`))) return null;
      const route = await tx.route.findUnique({ where: { id: routeId }, include: { stops: true } });
      if (!route?.flexible) return null;
      if (await tx.trip.findFirst({ where: { routeId, status: 'in_progress' }, select: { id: true } })) return null;

      const school = route.destination;
      const groups = cluster(await confirmedHomes(tx, routeId, month));
      // No depot: the bus starts at the stop furthest from the school and works its way in.
      const first = furthestFrom(groups, school);
      const ordered = first ? optimizeStopOrder(first, groups, school).map((i) => groups[i]) : [];

      // Keep the id of an existing stop at (almost) the same place, so history stays linked.
      const free = new Set(route.stops.map((s) => s.id));
      for (const g of ordered) {
        const reuse = route.stops.find((s) => free.has(s.id) && haversine(s, g) <= MERGE_RADIUS_M);
        g.id = reuse?.id ?? crypto.randomUUID();
        free.delete(g.id);
      }

      // Times: the first pick-up is at the morning departure; the afternoon starts from the school.
      let t = hmToMinutes(route.morningDeparture) ?? 420;
      let prev = null;
      for (const g of ordered) {
        if (prev) t += travelMin(prev, g);
        g.pickupTime = toHm(t);
        t += DWELL_SEC / 60;
        prev = g;
      }
      const schoolArrival = prev ? toHm(t + travelMin(prev, school)) : route.schoolArrivalTime;
      t = hmToMinutes(route.afternoonDeparture) ?? 960;
      prev = school;
      for (const g of [...ordered].reverse()) {
        t += travelMin(prev, g);
        g.dropoffTime = toHm(t);
        t += DWELL_SEC / 60;
        prev = g;
      }

      const stops = ordered.map((g, i) => ({
        id: g.id,
        name: `Stop ${i + 1}`,
        address: g.members.map((m) => m.address).find(Boolean)?.slice(0, 240) ?? '',
        lat: Number(g.lat.toFixed(6)),
        lng: Number(g.lng.toFixed(6)),
        order: i,
        pickupTime: g.pickupTime,
        dropoffTime: g.dropoffTime,
      }));

      const same = (a, b) => ['id', 'name', 'address', 'lat', 'lng', 'order', 'pickupTime', 'dropoffTime'].every((k) => a[k] === b[k]);
      const current = [...route.stops].sort((a, b) => a.order - b.order);
      const unchanged = current.length === stops.length && stops.every((s, i) => same(s, current[i]));

      const linkChildren = async () => {
        for (const g of ordered) {
          await tx.student.updateMany({
            // Explicit null checks: in SQL a comparison with NULL is never true.
            where: {
              id: { in: g.members.map((m) => m.studentId) },
              OR: [{ pickupStopId: null }, { pickupStopId: { not: g.id } }, { dropoffStopId: null }, { dropoffStopId: { not: g.id } }],
            },
            data: { pickupStopId: g.id, dropoffStopId: g.id },
          });
        }
      };
      if (unchanged) {
        await linkChildren();
        return { route, stops: stops.length, children: ordered.reduce((n, g) => n + g.members.length, 0), unchanged: true };
      }

      await tx.stop.deleteMany({ where: { routeId, id: { notIn: stops.map((s) => s.id) } } });
      for (const { id, ...data } of stops) {
        await tx.stop.upsert({ where: { id }, create: { id, routeId, ...data }, update: data });
      }
      await linkChildren();
      const geometry = await fetchRoadGeometry([...stops, school]);
      const metrics = routeMetrics({ ...route, stops, geometry });
      await tx.route.update({
        where: { id: routeId },
        data: { ...metrics, geometry: geometry ?? Prisma.DbNull, schoolArrivalTime: schoolArrival },
      });
      return { route, stops: stops.length, children: ordered.reduce((n, g) => n + g.members.length, 0) };
    },
    { timeout: 30000, maxWait: 30000 },
  );
  if (!result) return null;
  if (result.unchanged) return { stops: result.stops, children: result.children, changed: false };
  if (result.route.assignedBusId) emitToBus(result.route.assignedBusId, 'route:update', { routeId });
  logger.info(`Flexible route ${result.route.name}: ${result.stops} stop(s) for ${result.children} child(ren) in ${month}`);
  return { stops: result.stops, children: result.children, changed: true };
}

/** Rebuilds every active flexible route (new day, new month). */
export async function rebuildAllFlexibleRoutes() {
  const routes = await prisma.route.findMany({ where: { flexible: true, isActive: true }, select: { id: true, name: true } });
  for (const r of routes) {
    await rebuildFlexibleRoute(r.id).catch((err) => logger.warn(`Rebuilding ${r.name} failed: ${err.message}`));
  }
}

import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { hhmm, idSchema, latitude, longitude, nullableId, optionalHhmm, paramId, validate } from '../middleware/validate.js';
import { auditReq } from '../services/audit.service.js';
import { assignBusToRoute } from '../services/assignment.service.js';
import { MESSAGES, sendNotifications } from '../services/notification.service.js';
import { emitToBus } from '../services/realtime.js';
import { buildPlan, fetchRoadGeometry, furthestFrom, optimizeStopOrder, polylineLength, publicPlan, routeMetrics } from '../services/routePlan.service.js';
import { rebuildFlexibleRoute } from '../services/flexRoute.service.js';
import { monthKey } from '../utils/time.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';

const router = Router();

const point = z.object({
  name: z.string().trim().max(120).optional().default(''),
  address: z.string().trim().max(240).optional().default(''),
  lat: latitude,
  lng: longitude,
});

const stop = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1, 'every stop needs a name').max(120),
  address: z.string().trim().max(240).optional().default(''),
  lat: latitude,
  lng: longitude,
  pickupTime: optionalHhmm,
  dropoffTime: optionalHhmm,
});

const routeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().max(12).optional().default(''),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#3B82F6'),
  // Routes have no depot any more: accepted from older clients, then dropped.
  startingPoint: point.nullable().optional(),
  destination: point,
  stops: z.array(stop).max(40).optional().default([]),
  assignedBusId: nullableId.optional().default(null),
  morningDeparture: hhmm.optional().default('07:00'),
  schoolArrivalTime: hhmm.optional().default('07:40'),
  afternoonDeparture: hhmm.optional().default('16:00'),
  isActive: z.boolean().optional(),
  // Stops rebuilt from the confirmed children's home points instead of drawn by hand
  flexible: z.boolean().optional(),
  // { [stopId]: studentIds[] } – authoritative list of students per stop when provided
  stopAssignments: z.record(z.string(), z.array(idSchema)).optional(),
  notifyParents: z.boolean().optional(),
});

const routeInclude = {
  stops: { orderBy: { order: 'asc' } },
  assignedBus: { select: { id: true, registrationNumber: true, name: true, status: true, driver: { select: { id: true, fullName: true } } } },
};

async function withStudentCounts(routes) {
  const students = await prisma.student.findMany({
    where: { routeId: { in: routes.map((r) => r.id) }, isActive: true },
    select: { routeId: true, pickupStopId: true },
  });
  return routes.map((r) => {
    const mine = students.filter((s) => s.routeId === r.id);
    return {
      ...r,
      studentCount: mine.length,
      stops: r.stops.map((s) => ({ ...s, studentCount: mine.filter((m) => m.pickupStopId === s.id).length })),
    };
  });
}

/** Normalises stops (order, ids), computes geometry and metrics. */
async function prepareRouteData(body) {
  const { stopAssignments, notifyParents, stops: rawStops, assignedBusId, ...rest } = body;
  const stops = rawStops.map((s, i) => ({
    id: s.id ?? crypto.randomUUID(),
    name: s.name,
    address: s.address ?? '',
    lat: s.lat,
    lng: s.lng,
    order: i,
    pickupTime: s.pickupTime ?? '',
    dropoffTime: s.dropoffTime ?? '',
  }));
  const geometry = await fetchRoadGeometry([...stops, rest.destination]);
  const metrics = routeMetrics({ ...rest, stops, geometry });
  return {
    route: { ...rest, ...metrics, startingPoint: Prisma.DbNull, geometry: geometry ?? Prisma.DbNull },
    stops,
    assignedBusId,
    stopAssignments,
    notifyParents,
  };
}

/** Replaces the stops of a route, keeping the ids of stops that still exist. */
async function saveStops(routeId, stops) {
  const keep = stops.map((s) => s.id);
  await prisma.$transaction([
    prisma.stop.deleteMany({ where: { routeId, id: { notIn: keep } } }),
    ...stops.map(({ id, ...data }) =>
      prisma.stop.upsert({ where: { id }, create: { id, routeId, ...data }, update: { ...data, routeId } }),
    ),
  ]);
}

async function applyStopAssignments(route, stopAssignments) {
  if (!stopAssignments) return;
  const stopIds = new Set(route.stops.map((s) => s.id));
  const assigned = new Set();
  for (const [stopId, studentIds] of Object.entries(stopAssignments)) {
    if (!stopIds.has(stopId)) continue;
    for (const studentId of studentIds) {
      if (assigned.has(studentId)) continue;
      assigned.add(studentId);
      const student = await prisma.student.findUnique({ where: { id: studentId } });
      if (!student) continue;
      const keepDropoff = student.routeId === route.id && student.dropoffStopId && stopIds.has(student.dropoffStopId);
      await prisma.student.update({
        where: { id: studentId },
        data: {
          routeId: route.id,
          busId: route.assignedBusId ?? null,
          pickupStopId: stopId,
          ...(keepDropoff ? {} : { dropoffStopId: stopId }),
        },
      });
    }
  }
  // Students of this route that are no longer on any stop are removed from the route.
  await prisma.student.updateMany({
    where: { routeId: route.id, id: { notIn: [...assigned] } },
    data: { routeId: null, busId: null, pickupStopId: null, dropoffStopId: null },
  });
}

async function notifyRouteChange(route, actor) {
  const students = await prisma.student.findMany({
    where: { routeId: route.id, isActive: true },
    select: { parents: { select: { id: true } } },
  });
  await sendNotifications(
    students.flatMap((s) => s.parents.map((p) => p.id)),
    {
      type: 'route_change',
      title: `Route update · ${route.name}`,
      message: MESSAGES.route_change(),
      busId: route.assignedBusId,
      sentById: actor.id,
      audience: `Parents · ${route.name}`,
      batchId: crypto.randomUUID(),
    },
  );
  if (route.assignedBusId) {
    const bus = await prisma.bus.findUnique({ where: { id: route.assignedBusId }, select: { driverId: true } });
    if (bus?.driverId) {
      await sendNotifications([bus.driverId], {
        type: 'schedule_change',
        title: 'Route updated',
        message: `🗺️ ${route.name} has been updated. Please review the stops before your next trip.`,
        busId: route.assignedBusId,
      });
    }
  }
}

router.get('/', async (_req, res) => {
  const routes = await prisma.route.findMany({ orderBy: { name: 'asc' }, include: routeInclude });
  res.json({ items: await withStudentCounts(routes) });
});

router.get('/:id', paramId(), async (req, res) => {
  const route = await prisma.route.findUnique({ where: { id: req.params.id }, include: routeInclude });
  if (!route) throw notFound('Route not found.');
  const students = await prisma.student.findMany({
    where: { routeId: route.id },
    select: { id: true, fullName: true, photo: true, grade: true, pickupStopId: true, dropoffStopId: true },
    orderBy: { fullName: 'asc' },
  });
  const [withCounts] = await withStudentCounts([route]);
  res.json({
    route: withCounts,
    students,
    plans: { morning: publicPlan(buildPlan(route, 'morning')), afternoon: publicPlan(buildPlan(route, 'afternoon')) },
  });
});

router.post('/', validate(routeSchema), async (req, res) => {
  // A flexible route starts without stops: they come from the confirmed children.
  if (req.body.flexible) Object.assign(req.body, { stops: [], stopAssignments: undefined });
  const { route: data, stops, assignedBusId, stopAssignments } = await prepareRouteData(req.body);
  const created = await prisma.route.create({ data });
  await saveStops(created.id, stops);
  if (assignedBusId) await assignBusToRoute(created.id, assignedBusId);
  const saved = await prisma.route.findUnique({ where: { id: created.id }, include: routeInclude });
  await applyStopAssignments(saved, stopAssignments);
  if (saved.flexible) await rebuildFlexibleRoute(saved.id);
  await auditReq(req, 'route.create', { entityType: 'route', entityId: saved.id, summary: `Created route ${saved.name} with ${stops.length} stops` });
  res.status(201).json({ route: saved });
});

router.patch('/:id', paramId(), validate(routeSchema), async (req, res) => {
  const existing = await prisma.route.findUnique({ where: { id: req.params.id } });
  if (!existing) throw notFound('Route not found.');
  if (await prisma.trip.findFirst({ where: { routeId: existing.id, status: 'in_progress' }, select: { id: true } })) {
    throw conflict('This route has a trip in progress. Edit it after the trip ends.');
  }
  if (req.body.flexible) {
    // The stops of a flexible route are managed automatically: whatever the editor sent is ignored.
    const current = await prisma.stop.findMany({ where: { routeId: existing.id }, orderBy: { order: 'asc' } });
    Object.assign(req.body, {
      stops: current.map(({ id, name, address, lat, lng, pickupTime, dropoffTime }) => ({ id, name, address, lat, lng, pickupTime, dropoffTime })),
      stopAssignments: undefined,
    });
  }
  const { route: data, stops, assignedBusId, stopAssignments, notifyParents } = await prepareRouteData(req.body);
  const foreign = await prisma.stop.findFirst({ where: { id: { in: stops.map((s) => s.id) }, routeId: { not: existing.id } }, select: { id: true } });
  if (foreign) throw badRequest('A stop in the request belongs to another route.');
  await prisma.route.update({ where: { id: existing.id }, data });
  await saveStops(existing.id, stops);
  await assignBusToRoute(existing.id, assignedBusId);
  const saved = await prisma.route.findUnique({ where: { id: existing.id }, include: routeInclude });
  await applyStopAssignments(saved, stopAssignments);
  if (saved.flexible) await rebuildFlexibleRoute(saved.id);
  // Refresh today's scheduled departure times
  await prisma.trip.updateMany({ where: { routeId: saved.id, status: 'scheduled', direction: 'morning' }, data: { scheduledStart: saved.morningDeparture } });
  await prisma.trip.updateMany({ where: { routeId: saved.id, status: 'scheduled', direction: 'afternoon' }, data: { scheduledStart: saved.afternoonDeparture } });
  if (notifyParents) await notifyRouteChange(saved, req.user);
  if (saved.assignedBusId) emitToBus(saved.assignedBusId, 'route:update', { routeId: saved.id });
  await auditReq(req, 'route.update', {
    entityType: 'route',
    entityId: saved.id,
    summary: `Updated route ${saved.name}${notifyParents ? ' and notified parents' : ''}`,
  });
  res.json({ route: saved });
});

router.delete('/:id', paramId(), async (req, res) => {
  const route = await prisma.route.findUnique({ where: { id: req.params.id } });
  if (!route) throw notFound('Route not found.');
  if (await prisma.trip.findFirst({ where: { routeId: route.id, status: 'in_progress' }, select: { id: true } })) {
    throw conflict('This route has a trip in progress.');
  }
  // Confirmed months of this route's children (this month and later) go back to the school,
  // which confirms them again on another route: without a route no driver has them.
  const { count: reopened } = await prisma.subscription.updateMany({
    where: { status: 'approved', month: { gte: monthKey() }, student: { routeId: route.id } },
    data: { status: 'pending', decidedById: null, decidedAt: null, adminNote: '' },
  });
  await prisma.student.updateMany({ where: { routeId: route.id }, data: { busId: null } });
  await prisma.trip.deleteMany({ where: { routeId: route.id, status: 'scheduled' } });
  // Stops cascade; students lose their route/stops (SET NULL); past trips keep their history.
  await prisma.route.delete({ where: { id: route.id } });
  await auditReq(req, 'route.delete', {
    entityType: 'route',
    entityId: route.id,
    summary: `Deleted route ${route.name}${reopened ? ` · ${reopened} confirmed subscription(s) waiting for a new route` : ''}`,
  });
  res.json({ ok: true });
});

const optimizeSchema = z.object({
  startingPoint: z.object({ lat: latitude, lng: longitude }).nullable().optional(),
  destination: z.object({ lat: latitude, lng: longitude }),
  stops: z.array(z.object({ lat: latitude, lng: longitude })).max(40),
});

router.post('/optimize', validate(optimizeSchema), (req, res) => {
  const { destination, stops } = req.body;
  if (stops.length < 2) throw badRequest('Add at least two stops to optimise the route.');
  // No depot: the route begins at the stop furthest from the school.
  const startingPoint = furthestFrom(stops, destination);
  const order = optimizeStopOrder(startingPoint, stops, destination);
  const before = polylineLength([startingPoint, ...stops, destination]);
  const after = polylineLength([startingPoint, ...order.map((i) => stops[i]), destination]);
  res.json({ order, before: Math.round(before), after: Math.round(after) });
});

export default router;

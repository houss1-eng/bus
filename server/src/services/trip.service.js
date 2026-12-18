import { Prisma } from '@prisma/client';
import { advisoryLock, prisma } from '../config/db.js';
import { stopsInclude } from '../utils/serializers.js';
import { env } from '../config/env.js';
import { subscribedIn } from './subscription.service.js';
import { rebuildFlexibleRoute } from './flexRoute.service.js';
import { ridersToday, tripStopOrder } from './ride.service.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { dateKey, formatHM, zonedDate } from '../utils/time.js';
import { audit } from './audit.service.js';
import { emitToAdmins, emitToBus, emitToUsers } from './realtime.js';
import { MESSAGES, firstName, notifyParentsGrouped, parentIdsOf, sendNotifications, studentForNotify } from './notification.service.js';
import { currentProgress, dropTripState, setTripDelay } from './gps.service.js';
import { startSimulation, stopSimulation } from './simulator.service.js';

export function tripSummary(t) {
  return {
    id: t.id,
    busId: t.busId,
    routeId: t.routeId,
    driverId: t.driverId,
    direction: t.direction,
    kind: t.kind,
    mode: t.mode,
    status: t.status,
    scheduledDate: t.scheduledDate,
    scheduledStart: t.scheduledStart,
    startTime: t.startTime,
    endTime: t.endTime,
    delayMinutes: t.delayMinutes,
    delayReason: t.delayReason,
    delayReportedAt: t.delayReportedAt,
    studentCount: t.studentCount,
  };
}

export function emitTripUpdate(trip) {
  const summary = tripSummary(trip);
  if (summary.busId) emitToBus(summary.busId, 'trip:update', summary);
  else emitToAdmins('trip:update', summary);
  if (summary.driverId) emitToUsers([summary.driverId], 'trip:update', summary);
}

/** Creates the day's morning & afternoon trips for every route that has a bus and a driver. */
export function ensureTripsForDate(key = dateKey()) {
  // A transaction-scoped advisory lock: several server instances (serverless) may run this
  // at the same moment, and only one of them may create the day's trips. If another instance
  // keeps the lock too long, it is doing the work: this one carries on.
  return prisma.$transaction(
    async (tx) => {
      if (!(await advisoryLock(tx, 'trips-for-date'))) return 0;
      return createTripsForDate(tx, key);
    },
    { timeout: 30000, maxWait: 30000 },
  );
}

async function createTripsForDate(tx, key) {
  const routes = await tx.route.findMany({
    where: { isActive: true, assignedBusId: { not: null } },
    include: { assignedBus: true, _count: { select: { students: { where: { isActive: true, ...subscribedIn(key.slice(0, 7)) } } } } },
  });
  let created = 0;
  for (const route of routes) {
    const bus = route.assignedBus;
    if (!bus?.driverId || bus.status === 'maintenance') continue;
    for (const direction of ['morning', 'afternoon']) {
      const exists = await tx.trip.findFirst({
        where: { routeId: route.id, scheduledDate: key, direction, kind: 'scheduled' },
        select: { id: true },
      });
      if (exists) continue;
      await tx.trip.create({
        data: {
          routeId: route.id,
          busId: bus.id,
          driverId: bus.driverId,
          scheduledDate: key,
          direction,
          kind: 'scheduled',
          status: 'scheduled',
          mode: 'live',
          scheduledStart: direction === 'morning' ? route.morningDeparture : route.afternoonDeparture,
          studentCount: route._count.students,
        },
      });
      created++;
    }
  }
  return created;
}

/** Where a morning trip starts: the driver's position, or the bus' position from the last 10 minutes. */
function tripStartPoint(direction, given, bus, now) {
  if (direction !== 'morning') return null;
  if (given && Number.isFinite(given.lat) && Number.isFinite(given.lng)) return { lat: given.lat, lng: given.lng };
  const last = bus.currentLocation;
  const fresh = bus.lastGpsUpdate && now.getTime() - new Date(bus.lastGpsUpdate).getTime() < 10 * 60000;
  return fresh && Number.isFinite(last?.lat) && Number.isFinite(last?.lng) ? { lat: last.lat, lng: last.lng } : null;
}

/**
 * Starts a trip for a bus on its route.
 * Stop schedules are measured from `scheduleBase`: the official departure time when the trip
 * starts within 45 minutes of it, otherwise the actual start time (ad-hoc / demo trips).
 */
export async function startTrip({ route, bus, direction, mode = 'live', multiplier = 1, startPoint = null, actor }) {
  if (mode === 'demo' && !env.demoMode) throw forbidden('Demo simulation is disabled on this server.');
  if (!bus) throw badRequest('No bus is assigned to this route.');
  if (bus.status === 'maintenance') throw conflict('This bus is under maintenance and cannot start a trip.');
  if (!bus.driverId) throw conflict('This bus has no driver assigned.');
  if (await prisma.trip.findFirst({ where: { busId: bus.id, status: 'in_progress' }, select: { id: true } })) {
    throw conflict('This bus already has a trip in progress.');
  }

  const today = dateKey();
  await ensureTripsForDate(today);
  const scheduledStart = direction === 'morning' ? route.morningDeparture : route.afternoonDeparture;
  const existing = await prisma.trip.findFirst({
    where: { routeId: route.id, scheduledDate: today, direction, status: 'scheduled' },
    orderBy: { kind: 'asc' }, // "scheduled" before "extra"
  });
  // One morning trip and one afternoon trip a day (simulated demo trips aside).
  if (mode === 'live' && !existing) {
    const done = await prisma.trip.findFirst({
      where: { routeId: route.id, scheduledDate: today, direction, mode: 'live', status: 'completed' },
      select: { id: true },
    });
    if (done) throw conflict(`Today's ${direction} trip is already done. There is one morning trip and one afternoon trip a day.`);
  }

  const now = new Date();
  const scheduledAt = zonedDate(today, scheduledStart);
  const scheduleBase = Math.abs(now.getTime() - scheduledAt.getTime()) <= 45 * 60000 ? scheduledAt : now;
  // A flexible route gets its stops from this month's confirmed children before it starts.
  if (route.flexible) await rebuildFlexibleRoute(route.id, today.slice(0, 7));
  // Only children with a confirmed bus subscription for this month are on the trip; those their
  // parents reported as not riding today are listed as absent and the bus skips their stop.
  const { students, riding, absent } = await ridersToday(route.id, direction, today);
  const fresh = await prisma.route.findUnique({ where: { id: route.id }, include: stopsInclude });
  const start = tripStartPoint(direction, startPoint, bus, now);
  const stopOrder = tripStopOrder(fresh ?? route, direction, riding, start);

  const data = {
    busId: bus.id,
    driverId: bus.driverId,
    routeId: route.id,
    scheduledDate: today,
    direction,
    status: 'in_progress',
    mode,
    startTime: now,
    endTime: null,
    scheduledStart,
    scheduleBase,
    distanceAlong: 0,
    visitedWaypoints: [],
    nextWaypointKey: '',
    delayMinutes: 0,
    delayReason: '',
    delayReportedAt: null,
    lastLocation: undefined,
    distanceTravelled: 0,
    studentCount: riding.length,
    // Routes have no depot: the morning route starts where the bus is. Without a position from the
    // driver's phone, a recent one is used; otherwise the first GPS fix of the trip sets it.
    startPoint: start ?? Prisma.DbNull,
    // The stops with children riding, in the fastest order from where the bus starts.
    stopOrder,
  };
  const trip = existing
    ? await prisma.trip.update({ where: { id: existing.id }, data })
    : await prisma.trip.create({ data: { ...data, kind: mode === 'live' ? 'scheduled' : 'extra' } });

  if (students.length) {
    await prisma.studentTripStatus.createMany({
      data: students.map((s) => ({
        studentId: s.id,
        tripId: trip.id,
        stopId: direction === 'morning' ? s.pickupStopId : s.dropoffStopId ?? s.pickupStopId,
        ...(absent.has(s.id) ? { pickupStatus: 'absent' } : {}),
      })),
      skipDuplicates: true,
    });
  }
  await prisma.bus.update({ where: { id: bus.id }, data: { status: 'on_route' } });
  await prisma.user.update({ where: { id: bus.driverId }, data: { availability: 'on_duty' } });
  dropTripState(trip.id);

  await notifyParentsGrouped(
    riding.map((s) => ({
      student: s,
      type: 'trip_started',
      message: MESSAGES.trip_started(),
      titleSuffix: direction === 'morning' ? 'Morning trip started' : 'Afternoon trip started',
    })),
    { tripId: trip.id, busId: bus.id },
  );
  emitTripUpdate(trip);
  emitToBus(bus.id, 'bus:status', { busId: bus.id, status: 'on_route', lastGpsUpdate: bus.lastGpsUpdate ?? null });
  await audit(actor, 'trip.start', {
    entityType: 'trip',
    entityId: trip.id,
    summary: `Started the ${direction} trip of ${bus.registrationNumber} on ${route.name} (${mode === 'demo' ? 'DEMO simulation' : 'live GPS'})`,
  });

  if (mode === 'demo') startSimulation(trip.id, { multiplier });
  return trip;
}

export async function endTrip(tripId, { actor = null, reason = 'completed' } = {}) {
  const current = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!current || current.status !== 'in_progress') throw conflict('This trip is not in progress.');
  stopSimulation(current.id);
  const status = reason === 'cancelled' ? 'cancelled' : 'completed';
  const trip = await prisma.trip.update({ where: { id: current.id }, data: { status, endTime: new Date(), endReason: reason } });
  dropTripState(trip.id);

  const busStatus = status === 'completed' ? 'completed' : 'available';
  const bus = trip.busId ? await prisma.bus.update({ where: { id: trip.busId }, data: { status: busStatus } }) : null;
  if (trip.driverId) await prisma.user.updateMany({ where: { id: trip.driverId, availability: 'on_duty' }, data: { availability: 'available' } });

  if (status === 'completed') {
    const statuses = await prisma.studentTripStatus.findMany({
      where: { tripId: trip.id, pickupStatus: { not: 'absent' } },
      include: { student: studentForNotify },
    });
    await notifyParentsGrouped(
      statuses.map((s) => ({ student: s.student, type: 'trip_completed', message: MESSAGES.trip_completed(), titleSuffix: 'Trip completed' })),
      { tripId: trip.id, busId: trip.busId },
    );
  }

  emitTripUpdate(trip);
  if (trip.busId) emitToBus(trip.busId, 'bus:status', { busId: trip.busId, status: busStatus });
  await audit(actor, status === 'completed' ? 'trip.end' : 'trip.cancel', {
    entityType: 'trip',
    entityId: trip.id,
    summary: `${status === 'completed' ? 'Completed' : 'Cancelled'} the ${trip.direction} trip of ${bus?.registrationNumber ?? 'bus'}${reason === 'auto' ? ' (automatically)' : ''}`,
  });
  return trip;
}

export async function cancelScheduledTrip(tripId, actor) {
  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip) throw notFound('Trip not found.');
  if (trip.status === 'in_progress') return endTrip(tripId, { actor, reason: 'cancelled' });
  if (trip.status !== 'scheduled') throw conflict('Only scheduled or running trips can be cancelled.');
  const updated = await prisma.trip.update({ where: { id: trip.id }, data: { status: 'cancelled', endReason: 'cancelled' } });
  emitTripUpdate(updated);
  await audit(actor, 'trip.cancel', { entityType: 'trip', entityId: trip.id, summary: `Cancelled a scheduled ${trip.direction} trip` });
  return updated;
}

const STATUS_LABELS = { waiting: 'Waiting', picked_up: 'Picked up', absent: 'Absent', dropped_off: 'Dropped off' };

/** Driver (or admin) updates a student's boarding status during a trip. */
export async function updateStudentStatus(trip, studentId, status, actor) {
  if (trip.status !== 'in_progress') throw conflict('Student statuses can only be updated during a trip.');
  const sts = await prisma.studentTripStatus.findUnique({
    where: { tripId_studentId: { tripId: trip.id, studentId } },
    include: { student: studentForNotify },
  });
  if (!sts) throw notFound('This student is not part of this trip.');
  const afternoon = trip.direction === 'afternoon';
  const now = new Date();
  let data;
  let notification = null;

  switch (status) {
    case 'waiting':
      data = { pickupStatus: 'waiting', dropoffStatus: 'pending', pickupTime: null, dropoffTime: null };
      break;
    case 'picked_up':
      if (sts.pickupStatus === 'picked_up' && sts.dropoffStatus === 'pending') return sts;
      data = { pickupStatus: 'picked_up', dropoffStatus: 'pending', pickupTime: now, dropoffTime: null };
      notification = { type: 'picked_up', message: MESSAGES.picked_up(afternoon), titleSuffix: 'On board' };
      break;
    case 'absent':
      if (sts.pickupStatus === 'absent') return sts;
      data = { pickupStatus: 'absent', dropoffStatus: 'pending', pickupTime: null, dropoffTime: null };
      notification = { type: 'absent', message: MESSAGES.absent(), titleSuffix: 'Marked absent' };
      break;
    case 'dropped_off':
      if (sts.pickupStatus !== 'picked_up') throw badRequest('Mark the student as picked up first.');
      if (sts.dropoffStatus === 'dropped_off') return sts;
      data = { dropoffStatus: 'dropped_off', dropoffTime: now };
      notification = {
        type: 'dropped_off',
        message: MESSAGES.dropped_off(afternoon),
        titleSuffix: afternoon ? 'Dropped off' : 'Arrived at school',
      };
      break;
    default:
      throw badRequest('Unknown status.');
  }
  const updated = await prisma.studentTripStatus.update({ where: { id: sts.id }, data: { ...data, updatedById: actor.id } });

  const student = sts.student;
  const payload = {
    tripId: trip.id,
    studentId: student.id,
    pickupStatus: updated.pickupStatus,
    dropoffStatus: updated.dropoffStatus,
    pickupTime: updated.pickupTime,
    dropoffTime: updated.dropoffTime,
  };
  // Only the child's own parents, the driver and admins receive status changes.
  emitToUsers([...parentIdsOf(student), trip.driverId].filter(Boolean), 'student:status', payload);
  emitToAdmins('student:status', payload);

  if (notification) await notifyParentsGrouped([{ student, ...notification }], { tripId: trip.id, busId: trip.busId });
  await audit(actor, 'student.status', {
    entityType: 'student',
    entityId: student.id,
    summary: `${firstName(student.fullName)} marked "${STATUS_LABELS[status]}" (${trip.direction} trip)`,
  });
  return updated;
}

/** Driver reports a delay: parents of children still expecting the bus get the new ETA. */
export async function reportDelay(trip, minutes, reason, actor) {
  if (trip.status !== 'in_progress') throw conflict('Delays can only be reported during a trip.');
  const updated = await prisma.trip.update({
    where: { id: trip.id },
    data: { delayMinutes: minutes, delayReason: reason ?? '', delayReportedAt: new Date() },
  });
  setTripDelay(trip.id, { minutes, reason: reason ?? '', reportedAt: updated.delayReportedAt });

  const progress = await currentProgress(trip.id);
  const afternoon = trip.direction === 'afternoon';
  const statuses = await prisma.studentTripStatus.findMany({
    where: { tripId: trip.id, pickupStatus: { not: 'absent' }, dropoffStatus: 'pending' },
    include: { student: studentForNotify },
  });
  const byKey = new Map((progress?.waypoints ?? []).map((w) => [w.key, w]));
  const items = [];
  const updates = [];
  for (const sts of statuses) {
    const onBoard = sts.pickupStatus === 'picked_up';
    if (afternoon && !onBoard) continue; // still at school – nothing to announce
    const key = !afternoon && onBoard ? 'school' : sts.stopId;
    const wp = byKey.get(key);
    const etaMs = wp ? Date.now() + wp.etaSec * 1000 : Date.now() + minutes * 60000;
    const hhmm = formatHM(new Date(etaMs));
    const message = MESSAGES.delay(hhmm) + (reason ? ` Reason: ${reason}.` : '');
    items.push({ student: sts.student, type: 'delay', message, titleSuffix: 'Bus delayed', data: { eta: hhmm, minutes } });
    updates.push(
      prisma.studentTripStatus.update({ where: { id: sts.id }, data: { notifiedDelayMin: Math.max(sts.notifiedDelayMin, minutes) } }),
    );
  }
  if (updates.length) await prisma.$transaction(updates);
  await notifyParentsGrouped(items, { tripId: trip.id, busId: trip.busId });
  emitTripUpdate(updated);
  await audit(actor, 'trip.delay', {
    entityType: 'trip',
    entityId: trip.id,
    summary: `Reported a ${minutes}-minute delay${reason ? ` (${reason})` : ''}`,
  });
  return updated;
}

/** Notifies the driver of a bus (new route / schedule change / admin message). */
export async function notifyDriverOfBus(busId, { type, title, message }) {
  const bus = await prisma.bus.findUnique({ where: { id: busId }, select: { driverId: true } });
  if (bus?.driverId) await sendNotifications([bus.driverId], { type, title, message, busId });
}

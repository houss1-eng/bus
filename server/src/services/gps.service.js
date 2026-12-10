/**
 * GPS ingestion pipeline.
 *
 * Every position (from a driver's device, or from the demo simulator) goes through
 * `ingestLocation`, which:
 *   1. validates the coordinates and rejects implausible jumps,
 *   2. projects the bus onto its route to measure progress and detect reached stops,
 *   3. stores the position (bus + trip GPS history),
 *   4. broadcasts it to authorised viewers over Socket.IO,
 *   5. fires parent notifications (approaching, arrived, arriving at school, delays).
 */
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { bearing, haversine, isValidCoordinate, projectOnPath } from '../utils/geo.js';
import { HttpError, badRequest, forbidden } from '../utils/errors.js';
import { formatHM } from '../utils/time.js';
import { logger } from '../utils/logger.js';
import { stopsInclude } from '../utils/serializers.js';
import { buildPlan, computeProgress, optimizeStopOrder } from './routePlan.service.js';
import { emitToBus } from './realtime.js';
import { MESSAGES, notifyParentsGrouped, studentForNotify } from './notification.service.js';

const states = new Map();
const queues = new Map();

/** Serialises work per trip so concurrent positions are processed in order. */
function enqueue(key, fn) {
  const prev = queues.get(key) ?? Promise.resolve();
  const run = prev.then(() => fn());
  const tail = run.catch(() => {});
  queues.set(key, tail);
  tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

const tripDelay = (trip) =>
  trip.delayMinutes ? { minutes: trip.delayMinutes, reason: trip.delayReason, reportedAt: trip.delayReportedAt } : null;

/**
 * On a serverless host several instances can process the same trip, so a cached state is
 * only reused while it still matches the database (same last position and delay report).
 */
async function cachedStateIsCurrent(id, state) {
  if (!env.serverless) return true;
  const row = await prisma.trip.findUnique({ where: { id }, select: { status: true, lastLocation: true, delayReportedAt: true } });
  if (!row || row.status !== 'in_progress') return false;
  const dbLast = row.lastLocation?.timestamp ? new Date(row.lastLocation.timestamp).getTime() : null;
  const cachedLast = state.last?.ts ?? null;
  const dbDelay = row.delayReportedAt?.getTime() ?? null;
  const cachedDelay = state.delay?.reportedAt ? new Date(state.delay.reportedAt).getTime() : null;
  return dbLast === cachedLast && dbDelay === cachedDelay;
}

export async function getTripState(tripId) {
  const id = String(tripId);
  if (states.has(id)) {
    if (await cachedStateIsCurrent(id, states.get(id))) return states.get(id);
    states.delete(id);
  }
  const trip = await prisma.trip.findUnique({ where: { id }, include: { route: { include: stopsInclude } } });
  if (!trip || trip.status !== 'in_progress' || !trip.route || !trip.busId) return null;
  const last = trip.lastLocation;
  const state = {
    tripId: id,
    busId: trip.busId,
    routeId: trip.routeId,
    driverId: trip.driverId,
    direction: trip.direction,
    mode: trip.mode,
    plan: buildPlan(trip.route, trip.direction, trip.startPoint, trip.stopOrder),
    route: trip.route,
    startPoint: trip.startPoint ?? null,
    stopOrder: trip.stopOrder ?? null,
    along: trip.distanceAlong ?? 0,
    visited: new Set(trip.visitedWaypoints ?? []),
    last: last?.timestamp ? { ...last, ts: new Date(last.timestamp).getTime() } : null,
    speedKmh: 0,
    stoppedSince: null,
    busStatus: 'on_route',
    wasOffline: false,
    offRoute: false,
    scheduleBase: trip.scheduleBase,
    scheduledStart: trip.scheduledStart,
    delay: tripDelay(trip),
    lastPayload: null,
  };
  if (!states.has(id)) states.set(id, state);
  return states.get(id);
}

export const dropTripState = (tripId) => states.delete(String(tripId));
/**
 * The latest live payload of a running trip, as broadcast to viewers. Rebuilt from the
 * database when this process has not handled the trip's last position itself.
 */
export async function getLiveSnapshot(tripId) {
  const cached = states.get(String(tripId))?.lastPayload;
  if (cached && !env.serverless) return cached;
  const state = await getTripState(tripId).catch(() => null);
  if (!state) return null;
  if (state.lastPayload) return state.lastPayload;
  if (!state.last) return null;
  const { lat, lng, heading, speed, accuracy, ts } = state.last;
  return {
    busId: state.busId,
    tripId: state.tripId,
    routeId: state.routeId,
    direction: state.direction,
    mode: state.mode,
    busStatus: state.busStatus,
    offRoute: state.offRoute,
    location: { lat, lng, heading, speed, accuracy, timestamp: new Date(ts).toISOString() },
    progress: computeProgress(state.plan, state, Date.now()),
  };
}

export function setTripDelay(tripId, delay) {
  const state = states.get(String(tripId));
  if (state) state.delay = delay;
}

export function markTripOffline(tripId) {
  const state = states.get(String(tripId));
  if (state) {
    state.wasOffline = true;
    state.busStatus = 'offline';
  }
}

/** Current progress of a trip (recomputed now), or null if no position was received yet. */
export async function currentProgress(tripId) {
  const state = await getTripState(tripId);
  if (!state?.last) return null;
  return computeProgress(state.plan, state, Date.now());
}

function parsePoint(raw) {
  const lat = Number(raw?.lat);
  const lng = Number(raw?.lng);
  if (!isValidCoordinate(lat, lng)) throw badRequest('Invalid GPS coordinates.');
  let accuracy = raw.accuracy == null || raw.accuracy === '' ? null : Number(raw.accuracy);
  if (accuracy != null && (!Number.isFinite(accuracy) || accuracy < 0)) accuracy = null;
  if (accuracy != null && accuracy > env.gps.maxAccuracyM) throw badRequest('GPS accuracy is too low to be used.');
  let speedMs = raw.speed == null || raw.speed === '' ? null : Number(raw.speed);
  if (speedMs != null && (!Number.isFinite(speedMs) || speedMs < 0 || speedMs > 70)) speedMs = null;
  let heading = raw.heading == null || raw.heading === '' ? null : Number(raw.heading);
  if (heading != null && (!Number.isFinite(heading) || heading < 0 || heading > 360)) heading = null;
  return { lat, lng, accuracy, speedMs, heading };
}

/**
 * Entry point for every GPS position.
 * @param source 'device' (driver phone) or 'demo' (server simulator)
 * @param timeScale demo fast-forward factor (1–4): ETAs shrink with it so countdowns match the accelerated bus
 */
export function ingestLocation(tripId, raw, { source = 'device', userId = null, timeScale = 1 } = {}) {
  return enqueue(String(tripId), () => processPoint(String(tripId), raw, { source, userId, timeScale }));
}

async function processPoint(tripId, raw, { source, userId, timeScale }) {
  const state = await getTripState(tripId);
  if (!state) throw new HttpError(409, 'This trip is not in progress.');
  state.timeScale = source === 'demo' ? Math.min(4, Math.max(1, Number(timeScale) || 1)) : 1;
  if (source === 'device') {
    if (!userId || state.driverId !== String(userId)) throw forbidden('This trip is not assigned to you.');
    if (state.mode === 'demo') throw new HttpError(409, 'Demo trips receive simulated positions only.');
  }

  const p = parsePoint(raw);
  const now = Date.now();
  let moved = 0;
  let dt = null;
  if (state.last) {
    dt = (now - state.last.ts) / 1000;
    if (dt < 0.8) return { accepted: false, reason: 'throttled' };
    moved = haversine(state.last, p);
    const implied = (moved / dt) * 3.6;
    if (source === 'device' && dt < 60 && implied > env.gps.maxSpeedKmh && moved > (p.accuracy ?? 0) * 2) {
      return { accepted: false, reason: 'implausible_jump' };
    }
  }

  let speedKmh = p.speedMs != null ? p.speedMs * 3.6 : dt ? (moved / dt) * 3.6 : 0;
  if (!Number.isFinite(speedKmh) || speedKmh < 0.5) speedKmh = 0;
  state.speedKmh = state.last ? state.speedKmh * 0.35 + speedKmh * 0.65 : speedKmh;
  const heading = p.heading ?? (state.last && moved > 3 ? bearing(state.last, p) : state.last?.heading ?? 0);

  // ── Progress along the route & reached waypoints ─────────────────────
  const newlyReached = [];
  const reliable = p.accuracy == null || p.accuracy <= 100;
  // A morning trip started without a position starts at its first reliable fix.
  if (reliable && state.direction === 'morning' && !state.startPoint && state.route) {
    state.startPoint = { lat: p.lat, lng: p.lng };
    // A flexible route takes the fastest order from here, now that it is known.
    if (state.route.flexible && Array.isArray(state.stopOrder) && state.stopOrder.length > 1) {
      const stops = state.stopOrder.map((id) => state.route.stops.find((s) => s.id === id)).filter(Boolean);
      state.stopOrder = optimizeStopOrder(state.startPoint, stops, state.route.destination).map((i) => stops[i].id);
    }
    state.plan = buildPlan(state.route, 'morning', state.startPoint, state.stopOrder);
    await prisma.trip.update({ where: { id: tripId }, data: { startPoint: state.startPoint, stopOrder: state.stopOrder ?? undefined } });
  }
  if (reliable) {
    const proj = projectOnPath(state.plan.path, p, { prevAlong: state.along });
    state.offRoute = proj.dist > 250;
    if (!state.offRoute && proj.along - state.along < 3000) state.along = Math.max(state.along, proj.along);
    state.plan.waypoints.forEach((wp, index) => {
      if (index === 0 || state.visited.has(wp.key)) return;
      const near = haversine(p, wp) <= env.gps.arrivalRadiusM;
      const isLast = index === state.plan.waypoints.length - 1;
      const passed = state.along >= wp.distanceAlong + 40 || (isLast && state.along >= wp.distanceAlong - 25);
      if (near || passed) {
        state.visited.add(wp.key);
        newlyReached.push(wp);
      }
    });
  }

  // ── Bus status ───────────────────────────────────────────────────────
  if (speedKmh < 3) state.stoppedSince ??= now;
  else state.stoppedSince = null;
  const busStatus = state.stoppedSince && now - state.stoppedSince >= 20000 ? 'stopped' : 'on_route';
  const statusChanged = busStatus !== state.busStatus || state.wasOffline;
  state.busStatus = busStatus;
  state.wasOffline = false;

  const timestamp = new Date(now);
  const location = {
    lat: p.lat,
    lng: p.lng,
    heading: Math.round(heading),
    speed: Math.round(speedKmh * 10) / 10,
    accuracy: p.accuracy,
  };
  state.last = { ...location, ts: now };
  const progress = computeProgress(state.plan, state, now);

  await prisma.$transaction([
    prisma.bus.update({
      where: { id: state.busId },
      data: { currentLocation: location, lastGpsUpdate: timestamp, status: busStatus },
    }),
    prisma.gpsPoint.create({ data: { tripId: state.tripId, ...location, timestamp } }),
    prisma.trip.update({
      where: { id: state.tripId },
      data: {
        lastLocation: { ...location, timestamp: timestamp.toISOString() },
        distanceAlong: Math.round(state.along),
        visitedWaypoints: [...state.visited],
        nextWaypointKey: progress.nextWaypointKey ?? '',
        distanceTravelled: { increment: moved > Math.max(5, p.accuracy ?? 0) ? Math.round(moved) : 0 },
      },
    }),
  ]);

  const payload = {
    busId: state.busId,
    tripId: state.tripId,
    routeId: state.routeId,
    direction: state.direction,
    mode: state.mode,
    busStatus,
    offRoute: state.offRoute,
    location: { ...location, timestamp: timestamp.toISOString() },
    progress,
  };
  state.lastPayload = payload;
  emitToBus(state.busId, 'bus:location', payload);
  if (statusChanged) {
    emitToBus(state.busId, 'bus:status', { busId: state.busId, status: busStatus, lastGpsUpdate: payload.location.timestamp });
  }

  try {
    await runTriggers(state, progress, newlyReached, now);
  } catch (err) {
    logger.warn(`Notification triggers failed for trip ${tripId}: ${err.message}`);
  }
  return { accepted: true, progress };
}

/** Geofence / ETA based automatic parent notifications. */
async function runTriggers(state, progress, newlyReached, now) {
  const statuses = await prisma.studentTripStatus.findMany({
    where: { tripId: state.tripId, pickupStatus: { not: 'absent' }, dropoffStatus: 'pending' },
    include: { student: studentForNotify },
  });
  if (!statuses.length) return;

  const afternoon = state.direction === 'afternoon';
  const byKey = new Map(progress.waypoints.map((w) => [w.key, w]));
  const reachedKeys = new Set(newlyReached.map((w) => w.key));
  const school = byKey.get('school');
  const approachSec = env.gps.approachMinutes * 60;
  const items = [];
  const updates = [];

  for (const sts of statuses) {
    const student = sts.student;
    if (!student?.parents?.length) continue;
    const data = {};
    // Morning: we watch the pickup stop until the child boards.
    // Afternoon: once the child has boarded at school we watch their drop-off stop.
    const watchingStop = afternoon ? sts.pickupStatus === 'picked_up' : sts.pickupStatus === 'waiting';
    const wp = watchingStop && sts.stopId ? byKey.get(sts.stopId) : null;

    if (wp) {
      if (!sts.notifiedArrived && reachedKeys.has(wp.key)) {
        items.push({ student, type: 'arrived', message: MESSAGES.arrived(afternoon), titleSuffix: 'Bus at the stop' });
        data.notifiedArrived = true;
        data.notifiedApproaching = true;
      } else if (!sts.notifiedApproaching && !wp.reached && wp.etaSec <= approachSec) {
        const minutes = Math.max(1, Math.round(wp.etaSec / 60));
        items.push({
          student,
          type: 'approaching',
          message: MESSAGES.approaching(minutes, afternoon),
          titleSuffix: 'Bus approaching',
          data: { etaMinutes: minutes },
        });
        data.notifiedApproaching = true;
      }
      if (!wp.reached && wp.delayMin != null && wp.delayMin >= 5 && wp.delayMin >= sts.notifiedDelayMin + 5) {
        const eta = formatHM(new Date(now + wp.etaSec * 1000));
        items.push({ student, type: 'delay', message: MESSAGES.delay(eta), titleSuffix: 'Bus delayed', data: { eta, delayMin: wp.delayMin } });
        data.notifiedDelayMin = wp.delayMin;
      }
    }

    if (!afternoon && sts.pickupStatus === 'picked_up' && !sts.notifiedSchool && school) {
      if (reachedKeys.has('school') || (!school.reached && (school.distance <= env.gps.schoolApproachM || school.etaSec <= 180))) {
        items.push({ student, type: 'arriving_school', message: MESSAGES.arriving_school(), titleSuffix: 'Arriving at school' });
        data.notifiedSchool = true;
      }
    }

    if (Object.keys(data).length) updates.push(prisma.studentTripStatus.update({ where: { id: sts.id }, data }));
  }

  if (updates.length) await prisma.$transaction(updates);
  if (items.length) await notifyParentsGrouped(items, { tripId: state.tripId, busId: state.busId });
}

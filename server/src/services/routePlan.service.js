import { env } from '../config/env.js';
import { buildPath, haversine, projectOnPath } from '../utils/geo.js';
import { hmToMinutes } from '../utils/time.js';
import { logger } from '../utils/logger.js';

/** Average city speed (incl. traffic lights) used for planning and ETA blending. */
export const PLANNING_SPEED_KMH = 25;
/** Expected time spent at each stop. */
export const DWELL_SEC = 45;

const cache = new Map();
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export const sortedStops = (route) => [...(route.stops ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

/**
 * Builds the measured path and the ordered waypoints of a route for a trip direction.
 * Routes have no depot: a trip starts where the bus is when the driver starts it.
 *  - morning:   bus start → stops → school (without a trip, the plan starts at the first stop)
 *  - afternoon: school → stops (reversed)
 */
export function buildPlan(route, direction = 'morning', startPoint = null, stopOrder = null) {
  const stamp = route.updatedAt ? new Date(route.updatedAt).getTime() : 0;
  const from = direction === 'morning' && isPoint(startPoint) ? `${startPoint.lat},${startPoint.lng}` : '';
  const order = Array.isArray(stopOrder) ? stopOrder.join(',') || '-' : '';
  const cacheKey = `${route.id}:${stamp}:${direction}:${from}:${order}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const plan = computePlan(route, direction, startPoint, stopOrder);
  if (cache.size > 300) cache.clear();
  cache.set(cacheKey, plan);
  return plan;
}

const isPoint = (p) => p != null && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/**
 * @param stopOrder a trip's own stop ids in the order it serves them (only stops with children
 *                  riding, in the direction of travel); null = every stop, in route order.
 */
function computePlan(route, direction, startPoint = null, stopOrder = null) {
  const byId = new Map((route.stops ?? []).map((s) => [s.id, s]));
  const ordered = Array.isArray(stopOrder);
  const travel = ordered ? stopOrder.map((id) => byId.get(id)).filter(Boolean) : null;
  // Stops in morning order (first pick-up → school).
  const stops = ordered ? (direction === 'afternoon' ? [...travel].reverse() : travel) : sortedStops(route);
  const school = route.destination;
  // The line from the first stop to the school (road-following when OSRM drew it for the route order).
  const line =
    !ordered && Array.isArray(route.geometry) && route.geometry.length >= 2
      ? route.geometry.map(([lat, lng]) => ({ lat, lng }))
      : [...stops, school].map((p) => ({ lat: p.lat, lng: p.lng }));

  let waypoints;
  let points;
  if (direction === 'afternoon') {
    points = [...line].reverse();
    waypoints = [
      { key: 'school', type: 'school', name: school.name || 'School', lat: school.lat, lng: school.lng, time: route.afternoonDeparture },
      ...[...stops].reverse().map((s) => ({ key: s.id, type: 'stop', stopId: s.id, name: s.name, lat: s.lat, lng: s.lng, time: s.dropoffTime })),
    ];
  } else {
    const start = isPoint(startPoint) ? { lat: startPoint.lat, lng: startPoint.lng } : line[0];
    points = isPoint(startPoint) ? [start, ...line] : line;
    waypoints = [
      { key: 'start', type: 'start', name: 'Bus start', lat: start.lat, lng: start.lng, time: route.morningDeparture },
      ...stops.map((s) => ({ key: s.id, type: 'stop', stopId: s.id, name: s.name, lat: s.lat, lng: s.lng, time: s.pickupTime })),
      { key: 'school', type: 'school', name: school.name || 'School', lat: school.lat, lng: school.lng, time: route.schoolArrivalTime },
    ];
  }

  const path = buildPath(points);
  let fromSeg = 0;
  for (const wp of waypoints) {
    const proj = projectOnPath(path, wp, { fromSeg });
    wp.distanceAlong = Math.round(proj.along);
    fromSeg = proj.seg;
  }
  waypoints[waypoints.length - 1].distanceAlong = Math.round(path.length);

  return { direction, path, totalDistance: path.length, waypoints };
}

/** The stop furthest from the school: where a route without a depot begins. */
export function furthestFrom(points, target) {
  let best = null;
  for (const p of points) if (!best || haversine(p, target) > haversine(best, target)) best = p;
  return best;
}

/** Client-safe representation of a plan. */
export function publicPlan(plan) {
  return {
    direction: plan.direction,
    totalDistance: Math.round(plan.totalDistance),
    path: plan.path.points.map((p) => [Number(p.lat.toFixed(6)), Number(p.lng.toFixed(6))]),
    waypoints: plan.waypoints.map(({ key, type, stopId, name, lat, lng, time, distanceAlong }) => ({
      key,
      type,
      stopId,
      name,
      lat,
      lng,
      time,
      distanceAlong,
    })),
  };
}

/**
 * Computes ETAs to every waypoint from the bus' progress along the route.
 * ETA = remaining distance / blended speed + dwell time at intermediate stops
 *       + any delay reported by the driver (decaying as time passes).
 */
export function computeProgress(plan, { along, visited, speedKmh, delay, scheduleBase, scheduledStart, timeScale = 1 }, now = Date.now()) {
  const recent = clamp(speedKmh ?? 0, 0, 90);
  const planningKmh = clamp(0.5 * PLANNING_SPEED_KMH + 0.5 * Math.max(recent, 10), 12, 50);
  const speedMs = planningKmh / 3.6;
  const reportedAt = delay?.reportedAt ? new Date(delay.reportedAt).getTime() : null;
  const extraDelaySec = delay?.minutes && reportedAt ? Math.max(0, delay.minutes * 60 - (now - reportedAt) / 1000) : 0;
  const startMin = hmToMinutes(scheduledStart);

  let pendingStops = 0;
  let next = null;
  const waypoints = plan.waypoints.map((wp, index) => {
    const reached = index === 0 || visited.has(wp.key);
    const distance = reached ? 0 : Math.max(0, wp.distanceAlong - along);
    // Travel and dwell time run faster in an accelerated demo; a delay reported by the driver is real time.
    const etaSec = reached ? 0 : Math.round((distance / speedMs + pendingStops * DWELL_SEC) / (timeScale || 1) + extraDelaySec);
    if (!reached) {
      if (!next) next = { ...wp, distance, etaSec };
      if (wp.type === 'stop') pendingStops++;
    }
    let scheduledAt = null;
    let delayMin = null;
    const wpMin = hmToMinutes(wp.time);
    if (scheduleBase && wpMin != null && startMin != null && wpMin - startMin >= -5) {
      scheduledAt = new Date(new Date(scheduleBase).getTime() + (wpMin - startMin) * 60000);
      if (!reached) delayMin = Math.round((now + etaSec * 1000 - scheduledAt.getTime()) / 60000);
    }
    return {
      key: wp.key,
      type: wp.type,
      stopId: wp.stopId,
      name: wp.name,
      reached,
      distance: Math.round(distance),
      etaSec,
      scheduledAt: scheduledAt?.toISOString() ?? null,
      delayMin,
    };
  });

  const nextWp = next ? waypoints.find((w) => w.key === next.key) : null;
  return {
    distanceAlong: Math.round(along),
    totalDistance: Math.round(plan.totalDistance),
    percent: plan.totalDistance ? Math.min(100, Math.round((along / plan.totalDistance) * 100)) : 0,
    nextWaypointKey: nextWp?.key ?? null,
    nextWaypointName: nextWp?.name ?? null,
    distanceToNext: nextWp?.distance ?? null,
    etaToNextSec: nextWp?.etaSec ?? null,
    delayMinutes: nextWp?.delayMin != null ? Math.max(0, nextWp.delayMin) : 0,
    reportedDelayMinutes: Math.ceil(extraDelaySec / 60),
    planningSpeedKmh: Math.round(planningKmh),
    waypoints,
  };
}

/** Distance (m) and estimated duration (min) of a route plan. */
export function routeMetrics(route) {
  const plan = computePlan(route, 'morning');
  const stopCount = route.stops?.length ?? 0;
  const minutes = Math.round((plan.totalDistance / (PLANNING_SPEED_KMH / 3.6) + stopCount * DWELL_SEC) / 60);
  return { distance: Math.round(plan.totalDistance), estimatedDuration: Math.max(1, minutes) };
}

/**
 * Optional road-following geometry from a self-hosted OSRM server.
 * Returns [[lat, lng], ...] or null (straight segments are used instead).
 */
export async function fetchRoadGeometry(points) {
  if (!env.osrmUrl || points.length < 2) return null;
  const coords = points.map((p) => `${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}`).join(';');
  try {
    const res = await fetch(`${env.osrmUrl}/route/v1/driving/${coords}?overview=full&geometries=geojson`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const line = json?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(line) || line.length < 2) return null;
    return line.map(([lng, lat]) => [lat, lng]);
  } catch (err) {
    logger.warn(`OSRM geometry unavailable: ${err.message}`);
    return null;
  }
}

/**
 * Re-orders stops to minimise the total distance of depot → stops → school
 * (nearest-neighbour construction followed by 2-opt improvement).
 * Returns the new order as indexes into `stops`.
 */
export function optimizeStopOrder(start, stops, end = null) {
  // Without an end point the path is open: it finishes at whichever stop comes last.
  const leg = (a, b) => (a && b ? haversine(a, b) : 0);
  const n = stops.length;
  if (n < 2) return stops.map((_, i) => i);
  const remaining = new Set(stops.map((_, i) => i));
  const order = [];
  let current = start;
  while (remaining.size) {
    let best = -1;
    let bestD = Infinity;
    for (const i of remaining) {
      const d = haversine(current, stops[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    order.push(best);
    remaining.delete(best);
    current = stops[best];
  }
  const at = (k) => (k < 0 ? start : k >= n ? end : stops[order[k]]);
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 200) {
    improved = false;
    for (let i = 0; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        const delta = leg(at(i - 1), at(k)) + leg(at(i), at(k + 1)) - leg(at(i - 1), at(i)) - leg(at(k), at(k + 1));
        if (delta < -0.5) {
          order.splice(i, k - i + 1, ...order.slice(i, k + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return order;
}

export function polylineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversine(points[i - 1], points[i]);
  return total;
}

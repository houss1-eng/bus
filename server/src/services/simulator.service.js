/**
 * DEMO MODE ONLY – simulated GPS.
 *
 * Moves a virtual bus along the route of a trip whose `mode` is "demo" and feeds the
 * positions through the exact same ingestion pipeline as a real device. Demo trips are
 * flagged everywhere in the UI. The simulator refuses to run when DEMO_MODE is off
 * (the default in production), so simulated data can never be mistaken for real GPS.
 */
import { env } from '../config/env.js';
import { prisma } from '../config/db.js';
import { offsetMeters, pointAtDistance } from '../utils/geo.js';
import { logger } from '../utils/logger.js';
import { getTripState, ingestLocation } from './gps.service.js';
import { endTrip } from './trip.service.js';

const TICK_MS = 2000;
const BASE_SPEED_MS = 8.9; // ≈ 32 km/h city driving
const MIN_DWELL_MS = 8000; // time spent at every stop
const MAX_WAIT_MS = 90000; // max wait for the driver to mark students at a stop
const AUTO_END_AFTER_MS = 10 * 60000; // demo trips idle at the end are completed automatically

const sims = new Map();

export const isSimulating = (tripId) => sims.has(String(tripId));

export function startSimulation(tripId, { multiplier = 1 } = {}) {
  if (!env.demoMode) {
    logger.warn('Refusing to start GPS simulation: DEMO_MODE is disabled.');
    return false;
  }
  stopSimulation(tripId);
  const sim = {
    tripId: String(tripId),
    multiplier: Math.min(4, Math.max(1, Number(multiplier) || 1)),
    distance: null,
    dwell: null, // { key, type, since }
    atEndSince: null,
    busy: false,
    timer: null,
  };
  sim.timer = setInterval(() => tick(sim), TICK_MS);
  sims.set(sim.tripId, sim);
  tick(sim);
  logger.info(`[demo] GPS simulation started for trip ${sim.tripId} (x${sim.multiplier})`);
  return true;
}

export function stopSimulation(tripId) {
  const sim = sims.get(String(tripId));
  if (!sim) return;
  clearInterval(sim.timer);
  sims.delete(String(tripId));
  logger.info(`[demo] GPS simulation stopped for trip ${tripId}`);
}

/** Students the bus is waiting for at a waypoint (boarding in the morning, leaving in the afternoon). */
async function pendingAtWaypoint(tripId, wp, direction) {
  if (wp.type === 'stop') {
    const filter =
      direction === 'morning'
        ? { tripId, stopId: wp.stopId, pickupStatus: 'waiting' }
        : { tripId, stopId: wp.stopId, pickupStatus: 'picked_up', dropoffStatus: 'pending' };
    return prisma.studentTripStatus.count({ where: filter });
  }
  if (wp.type === 'school') {
    const filter =
      direction === 'morning'
        ? { tripId, pickupStatus: 'picked_up', dropoffStatus: 'pending' }
        : { tripId, pickupStatus: 'waiting' };
    return prisma.studentTripStatus.count({ where: filter });
  }
  return 0;
}

async function tick(sim) {
  if (sim.busy) return;
  sim.busy = true;
  try {
    const state = await getTripState(sim.tripId);
    if (!state) return stopSimulation(sim.tripId);
    const { plan } = state;
    const now = Date.now();
    if (sim.distance == null) {
      sim.distance = state.along;
      // Afternoon trips begin by waiting at school for children to board.
      sim.dwell = { key: plan.waypoints[0].key, type: plan.waypoints[0].type, stopId: plan.waypoints[0].stopId, since: now };
    }

    let speedMs = 0;
    if (sim.dwell) {
      const waited = now - sim.dwell.since;
      const pending = waited >= MIN_DWELL_MS ? await pendingAtWaypoint(state.tripId, sim.dwell, state.direction) : 1;
      if (waited >= MIN_DWELL_MS && (pending === 0 || waited >= MAX_WAIT_MS)) sim.dwell = null;
    } else if (sim.distance >= plan.totalDistance - 0.5) {
      sim.atEndSince ??= now;
      if (now - sim.atEndSince > AUTO_END_AFTER_MS) {
        stopSimulation(sim.tripId);
        const trip = await prisma.trip.findUnique({ where: { id: sim.tripId }, select: { status: true } });
        if (trip?.status === 'in_progress') await endTrip(sim.tripId, { reason: 'auto' });
        return;
      }
    } else {
      const next = plan.waypoints.find((w, i) => i > 0 && w.distanceAlong > sim.distance + 0.5);
      // The reported speed stays realistic; fast-forward only covers more distance per tick.
      speedMs = BASE_SPEED_MS * (0.85 + Math.random() * 0.3);
      let step = speedMs * sim.multiplier * (TICK_MS / 1000);
      if (next) {
        const gap = next.distanceAlong - sim.distance;
        if (gap < 120) {
          speedMs *= 0.55;
          step *= 0.55;
        }
        if (step >= gap - 1) {
          step = gap;
          sim.dwell = { key: next.key, type: next.type, stopId: next.stopId, since: now };
        }
      }
      sim.distance = Math.min(plan.totalDistance, sim.distance + step);
    }

    const pos = pointAtDistance(plan.path, sim.distance);
    const jitter = speedMs > 0 ? offsetMeters(pos, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3) : pos;
    await ingestLocation(
      sim.tripId,
      { lat: jitter.lat, lng: jitter.lng, speed: speedMs, heading: pos.heading, accuracy: 5 },
      { source: 'demo', timeScale: sim.multiplier },
    );
  } catch (err) {
    if (err?.status === 409) stopSimulation(sim.tripId);
    else logger.warn(`[demo] simulation tick failed: ${err.message}`);
  } finally {
    sim.busy = false;
  }
}

/** Resumes simulations of demo trips that were running before a server restart. */
export async function resumeDemoSimulations() {
  if (!env.demoMode) return;
  const trips = await prisma.trip.findMany({ where: { status: 'in_progress', mode: 'demo' }, select: { id: true } });
  for (const t of trips) startSimulation(t.id);
}

import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { dateKey } from '../utils/time.js';
import { logger } from '../utils/logger.js';
import { emitToBus } from './realtime.js';
import { markTripOffline } from './gps.service.js';
import { ensureTripsForDate } from './trip.service.js';
import { rebuildAllFlexibleRoutes } from './flexRoute.service.js';
import { sendRideReminders } from './ride.service.js';
import { resumeDemoSimulations } from './simulator.service.js';

/** Marks buses of running trips as offline when their GPS stops reporting. */
export async function checkStaleBuses() {
  const cutoff = Date.now() - env.gps.staleAfterSec * 1000;
  const trips = await prisma.trip.findMany({
    where: { status: 'in_progress', busId: { not: null } },
    select: { id: true, startTime: true, bus: { select: { id: true, status: true, lastGpsUpdate: true } } },
  });
  for (const trip of trips) {
    const bus = trip.bus;
    if (!bus || bus.status === 'offline') continue;
    const reference = Math.max(bus.lastGpsUpdate?.getTime() ?? 0, trip.startTime?.getTime() ?? 0);
    if (reference < cutoff) {
      // Conditional so that, with several server instances, only one announces it, and
      // never after a GPS update that arrived in the meantime.
      const { count } = await prisma.bus.updateMany({
        where: { id: bus.id, status: { not: 'offline' }, lastGpsUpdate: bus.lastGpsUpdate },
        data: { status: 'offline' },
      });
      if (count === 0) continue;
      markTripOffline(trip.id);
      emitToBus(bus.id, 'bus:status', { busId: bus.id, status: 'offline', lastGpsUpdate: bus.lastGpsUpdate });
      logger.warn(`Bus ${bus.id} marked offline (no GPS for ${env.gps.staleAfterSec}s)`);
    }
  }
}

export async function startBackgroundJobs() {
  let currentDay = dateKey();
  const created = await ensureTripsForDate(currentDay);
  if (created) logger.info(`Scheduled ${created} trip(s) for ${currentDay}`);
  await rebuildAllFlexibleRoutes();
  await resumeDemoSimulations();

  setInterval(() => checkStaleBuses().catch((err) => logger.warn(`Stale check failed: ${err.message}`)), 10000);
  // Reminders an hour before the bus (also sent by GET /api/cron/tick on serverless hosts).
  setInterval(() => sendRideReminders().catch((err) => logger.warn(`Ride reminders failed: ${err.message}`)), 60000);
  setInterval(async () => {
    const day = dateKey();
    if (day === currentDay) return;
    currentDay = day;
    try {
      const n = await ensureTripsForDate(day);
      logger.info(`New school day ${day}: scheduled ${n} trip(s)`);
      // A new month has new confirmed children: flexible routes follow them.
      await rebuildAllFlexibleRoutes();
    } catch (err) {
      logger.warn(`Daily scheduling failed: ${err.message}`);
    }
  }, 5 * 60000);
}

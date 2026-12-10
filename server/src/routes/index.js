import crypto from 'node:crypto';
import { Router } from 'express';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { emailConfigured } from '../services/email.service.js';
import { pushConfigured } from '../services/push.service.js';
import { rebuildAllFlexibleRoutes } from '../services/flexRoute.service.js';
import { sendRideReminders } from '../services/ride.service.js';
import { checkStaleBuses } from '../services/scheduler.service.js';
import { ensureTripsForDate } from '../services/trip.service.js';
import adminRoutes from './admin.routes.js';
import auditRoutes from './audit.routes.js';
import authRoutes from './auth.routes.js';
import busRoutes from './buses.routes.js';
import driverRoutes from './driver.routes.js';
import notificationRoutes from './notifications.routes.js';
import parentRoutes from './parent.routes.js';
import routeRoutes from './routes.routes.js';
import studentRoutes from './students.routes.js';
import subscriptionRoutes from './subscriptions.routes.js';
import tripRoutes from './trips.routes.js';
import userRoutes from './users.routes.js';

const router = Router();

router.get('/health', async (_req, res) => {
  const db = await prisma.$queryRaw`SELECT 1`.then(() => 'connected').catch(() => 'disconnected');
  res.status(db === 'connected' ? 200 : 503).json({ status: db === 'connected' ? 'ok' : 'degraded', db, time: new Date().toISOString() });
});

/** Public, non-sensitive client configuration. */
router.get('/config', (_req, res) => {
  const pushReady = pushConfigured() && Boolean(env.firebase.webConfig) && Boolean(env.firebase.vapidKey);
  res.json({
    appName: 'SchoolBus Connect',
    schoolName: env.schoolName,
    timezone: env.timezone,
    demoMode: env.demoMode,
    gps: { staleAfterSec: env.gps.staleAfterSec, approachMinutes: env.gps.approachMinutes },
    map: { tileUrl: env.map.tileUrl, attribution: env.map.attribution },
    // Serverless hosts only keep WebSocket sessions on one instance; long-polling needs a single server.
    realtime: { transports: env.serverless ? ['websocket'] : ['websocket', 'polling'] },
    push: { enabled: pushReady, webConfig: pushReady ? env.firebase.webConfig : null, vapidKey: pushReady ? env.firebase.vapidKey : null },
    email: emailConfigured(),
  });
});

/**
 * Scheduled work, called every few minutes by an outside scheduler (GitHub Actions) with
 * "Authorization: Bearer <CRON_SECRET>": on a serverless host nothing runs between requests.
 * Every job is safe to repeat and to run on several servers at once.
 */
router.get('/cron/tick', async (req, res) => {
  const given = Buffer.from(String(req.headers.authorization ?? ''));
  const expected = Buffer.from(`Bearer ${env.cronSecret}`);
  if (!env.cronSecret || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(404).json({ message: 'Route not found: GET /api/cron/tick' });
  }
  const trips = await ensureTripsForDate();
  await rebuildAllFlexibleRoutes();
  await checkStaleBuses();
  const reminders = await sendRideReminders();
  res.json({ ok: true, tripsCreated: trips, reminders, time: new Date().toISOString() });
});

router.use('/auth', authRoutes);
router.use('/notifications', authenticate, notificationRoutes);
router.use('/admin', authenticate, authorize('admin'), adminRoutes);
router.use('/users', authenticate, authorize('admin'), userRoutes);
router.use('/students', authenticate, authorize('admin'), studentRoutes);
router.use('/subscriptions', authenticate, authorize('admin'), subscriptionRoutes);
router.use('/buses', authenticate, authorize('admin'), busRoutes);
router.use('/routes', authenticate, authorize('admin'), routeRoutes);
router.use('/trips', authenticate, authorize('admin'), tripRoutes);
router.use('/audit', authenticate, authorize('admin'), auditRoutes);
router.use('/driver', authenticate, authorize('driver'), driverRoutes);
router.use('/parent', authenticate, authorize('parent'), parentRoutes);

export default router;

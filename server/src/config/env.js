import 'dotenv/config';

const bool = (value, fallback) =>
  value === undefined || value === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
const num = (value, fallback) =>
  value === undefined || value === '' || Number.isNaN(Number(value)) ? fallback : Number(value);
const json = (value) => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

// Any Vercel deployment is treated as production (rate limits, no dev-only reset links, strict secrets).
const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

export const env = {
  isProd,
  // Running as a Vercel Function: several short-lived instances instead of one long-running server.
  serverless: Boolean(process.env.VERCEL),
  // Direct (non-pooled) connection, needed for LISTEN/NOTIFY between serverless instances.
  directDatabaseUrl: process.env.DATABASE_URL_UNPOOLED || process.env.DIRECT_URL || '',
  port: num(process.env.PORT, 4000),
  databaseUrl: process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5433/schoolbus?schema=public',
  runMigrations: bool(process.env.RUN_MIGRATIONS, true),
  jwtSecret: process.env.JWT_SECRET || (isProd ? '' : 'dev-only-insecure-jwt-secret-change-me'),
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  demoMode: bool(process.env.DEMO_MODE, !isProd),
  seedOnEmpty: bool(process.env.SEED_ON_EMPTY, !isProd),
  timezone: process.env.SCHOOL_TIMEZONE || 'Africa/Tunis',
  schoolName: process.env.SCHOOL_NAME || 'Horizon International School',
  osrmUrl: (process.env.OSRM_URL || '').replace(/\/$/, ''),
  // Days with school (0 = Sunday … 6 = Saturday): ride reminders are only sent on these days.
  schoolDays: (process.env.SCHOOL_DAYS || '1,2,3,4,5,6')
    .split(',')
    .map((d) => Number(d.trim()))
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  // How long before the bus the parents are reminded (and can say the child is not riding).
  rideReminderMinutes: num(process.env.RIDE_REMINDER_MINUTES, 60),
  // Shared secret of the scheduled "tick" (GET /api/cron/tick); empty = the endpoint is off.
  cronSecret: process.env.CRON_SECRET || '',
  forceHttps: bool(process.env.FORCE_HTTPS, false),
  map: {
    tileUrl: process.env.MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      process.env.MAP_TILE_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  gps: {
    staleAfterSec: num(process.env.GPS_STALE_AFTER_SEC, 45),
    maxSpeedKmh: num(process.env.GPS_MAX_SPEED_KMH, 150),
    approachMinutes: num(process.env.GPS_APPROACH_MINUTES, 5),
    arrivalRadiusM: 60,
    schoolApproachM: 800,
    maxAccuracyM: 500,
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: num(process.env.SMTP_PORT, 587),
    secure: bool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'SchoolBus Connect <no-reply@schoolbus.local>',
  },
  firebase: {
    serviceAccount: process.env.FIREBASE_SERVICE_ACCOUNT || '',
    webConfig: json(process.env.FIREBASE_WEB_CONFIG),
    vapidKey: process.env.FIREBASE_VAPID_KEY || '',
  },
};

if (!env.jwtSecret) {
  throw new Error('JWT_SECRET must be set in production. Refusing to start with an insecure configuration.');
}
if (env.isProd && env.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long in production.');
}

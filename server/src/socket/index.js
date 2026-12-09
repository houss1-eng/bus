import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { verifyToken } from '../middleware/auth.js';
import { prisma } from '../config/db.js';
import { isId } from '../middleware/validate.js';
import { ingestLocation } from '../services/gps.service.js';
import { setIO } from '../services/realtime.js';
import { logger } from '../utils/logger.js';

/** Only admins, the bus' own driver and parents of a child on that bus may watch it. */
export async function canViewBus(user, busId) {
  if (!isId(busId)) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'driver') return Boolean(await prisma.bus.findFirst({ where: { id: busId, driverId: user.id }, select: { id: true } }));
  if (user.role === 'parent') {
    return Boolean(
      await prisma.student.findFirst({ where: { busId, isActive: true, parents: { some: { id: user.id } } }, select: { id: true } }),
    );
  }
  return false;
}

/** Socket.IO lives under /api so that it is served by the same function as the API on Vercel. */
export const SOCKET_PATH = '/api/socket.io';
// Long-polling needs every request of a session to reach the same process, which a serverless
// host does not guarantee: there, WebSocket only.
export const SOCKET_TRANSPORTS = env.serverless ? ['websocket'] : ['polling', 'websocket'];

/**
 * Serverless instances share rooms and broadcasts through PostgreSQL LISTEN/NOTIFY, so a
 * position received by one instance reaches parents connected to another.
 */
async function attachPostgresAdapter(io) {
  if (!env.directDatabaseUrl) {
    logger.warn('No DATABASE_URL_UNPOOLED: real-time events will not reach other server instances.');
    return;
  }
  const [{ createAdapter }, { default: pg }] = await Promise.all([import('@socket.io/postgres-adapter'), import('pg')]);
  const pool = new pg.Pool({ connectionString: env.directDatabaseUrl, max: 3 });
  pool.on('error', (err) => logger.warn(`Socket.IO adapter database error: ${err.message}`));
  try {
    await pool.query(
      'CREATE TABLE IF NOT EXISTS socket_io_attachments (id bigserial UNIQUE, created_at timestamptz DEFAULT NOW(), payload bytea)',
    );
  } catch (err) {
    // Two instances starting together can race on IF NOT EXISTS: the table then exists anyway.
    if (!['23505', '42P07'].includes(err.code)) throw err;
  }
  io.adapter(createAdapter(pool));
}

export function initSocket(httpServer) {
  const io = new Server(httpServer, {
    path: SOCKET_PATH,
    transports: SOCKET_TRANSPORTS,
    cors: { origin: env.clientUrls, credentials: true },
    pingInterval: 20000,
    pingTimeout: 20000,
  });
  if (env.serverless) {
    io.adapterReady = attachPostgresAdapter(io).catch((err) => logger.error(`Socket.IO adapter failed: ${err.message}`));
  }

  // Every socket must present a valid JWT – no anonymous access to locations.
  io.use(async (socket, next) => {
    try {
      await io.adapterReady;
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('unauthorized'));
      socket.data.user = await verifyToken(token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.id}`);
    if (user.role === 'admin') socket.join('admins');

    socket.on('bus:subscribe', async (payload, ack) => {
      const busId = String(payload?.busId ?? '');
      try {
        if (!(await canViewBus(user, busId))) return ack?.({ ok: false, error: 'forbidden' });
        socket.join(`bus:${busId}`);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: err.message });
      }
    });

    socket.on('bus:unsubscribe', (payload) => socket.leave(`bus:${payload?.busId}`));

    // Live GPS from the driver's device
    socket.on('driver:location', async (payload, ack) => {
      if (user.role !== 'driver') return ack?.({ ok: false, error: 'forbidden' });
      if (!isId(payload?.tripId)) return ack?.({ ok: false, error: 'invalid trip' });
      try {
        const result = await ingestLocation(payload.tripId, payload, { source: 'device', userId: user.id });
        ack?.({ ok: true, accepted: result.accepted, reason: result.reason });
      } catch (err) {
        ack?.({ ok: false, error: err.message, status: err.status ?? 500 });
      }
    });
  });

  io.engine.on('connection_error', (err) => {
    if (err.message !== 'unauthorized') logger.warn(`Socket connection error: ${err.message}`);
  });

  setIO(io, io.adapterReady);
  return io;
}

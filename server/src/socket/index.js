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

export function initSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.clientUrls, credentials: true },
    pingInterval: 20000,
    pingTimeout: 20000,
  });

  // Every socket must present a valid JWT – no anonymous access to locations.
  io.use(async (socket, next) => {
    try {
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

  setIO(io);
  return io;
}

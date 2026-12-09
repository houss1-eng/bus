/**
 * Thin wrapper around the Socket.IO server so services can emit events
 * without importing the socket layer.
 *
 * Rooms:
 *  - user:<userId>  every socket of a user (notifications, child status)
 *  - bus:<busId>    authorised viewers of a bus (parents of children on it, its driver)
 *  - admins         every administrator socket
 */
let io = null;
// Resolves once the server can broadcast to every instance (serverless: after the adapter is attached).
let ready = Promise.resolve();

export const setIO = (server, whenReady) => {
  io = server;
  ready = whenReady ?? Promise.resolve();
};

/** Runs `fn` once broadcasting is ready; events keep their order. */
function withIO(fn) {
  if (!io) return;
  const server = io;
  ready.then(() => fn(server));
}

export function emitToUsers(userIds, event, payload) {
  if (!userIds?.length) return;
  const rooms = [...new Set(userIds.map((id) => `user:${id}`))];
  withIO((s) => s.to(rooms).emit(event, payload));
}

/** Emits to everyone watching a bus (and admins, de-duplicated by Socket.IO). */
export function emitToBus(busId, event, payload, { includeAdmins = true } = {}) {
  const rooms = [`bus:${busId}`];
  if (includeAdmins) rooms.push('admins');
  withIO((s) => s.to(rooms).emit(event, payload));
}

export function emitToAdmins(event, payload) {
  withIO((s) => s.to('admins').emit(event, payload));
}

export function disconnectUser(userId) {
  withIO((s) => s.in(`user:${userId}`).disconnectSockets(true));
}

/** Removes every socket of a user from a bus room (e.g. after a child is moved to another bus). */
export function leaveBusRoom(userId, busId) {
  withIO((s) => s.in(`user:${userId}`).socketsLeave(`bus:${busId}`));
}

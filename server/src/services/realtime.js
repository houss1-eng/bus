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

export const setIO = (server) => {
  io = server;
};

export function emitToUsers(userIds, event, payload) {
  if (!io || !userIds?.length) return;
  const rooms = [...new Set(userIds.map((id) => `user:${id}`))];
  io.to(rooms).emit(event, payload);
}

/** Emits to everyone watching a bus (and admins, de-duplicated by Socket.IO). */
export function emitToBus(busId, event, payload, { includeAdmins = true } = {}) {
  if (!io) return;
  const rooms = [`bus:${busId}`];
  if (includeAdmins) rooms.push('admins');
  io.to(rooms).emit(event, payload);
}

export function emitToAdmins(event, payload) {
  io?.to('admins').emit(event, payload);
}

export function disconnectUser(userId) {
  io?.in(`user:${userId}`).disconnectSockets(true);
}

/** Removes every socket of a user from a bus room (e.g. after a child is moved to another bus). */
export function leaveBusRoom(userId, busId) {
  io?.in(`user:${userId}`).socketsLeave(`bus:${busId}`);
}

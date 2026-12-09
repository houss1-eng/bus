import { prisma } from '../config/db.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { leaveBusRoom } from './realtime.js';
import { sendNotifications } from './notification.service.js';

const busyTrip = (where) => prisma.trip.findFirst({ where: { ...where, status: 'in_progress' }, select: { id: true } });

/** Makes `studentIds` exactly the children of a parent. */
export async function setParentChildren(parentId, studentIds) {
  const before = await prisma.student.findMany({ where: { parents: { some: { id: parentId } } }, select: { busId: true } });
  await prisma.user.update({ where: { id: parentId }, data: { children: { set: studentIds.map((id) => ({ id })) } } });
  await refreshParentBusRooms([parentId], before.map((s) => s.busId));
}

export async function assertParents(ids) {
  if (!ids?.length) return;
  const unique = [...new Set(ids)];
  const count = await prisma.user.count({ where: { id: { in: unique }, role: 'parent' } });
  if (count !== unique.length) throw badRequest('Every selected parent must be an existing parent account.');
}

/**
 * Removes parents' live subscriptions to buses none of their children ride any more,
 * so location updates stop immediately after a reassignment.
 */
export async function refreshParentBusRooms(parentIds, busIds) {
  const buses = [...new Set((busIds ?? []).filter(Boolean))];
  if (!buses.length) return;
  for (const parentId of parentIds ?? []) {
    for (const busId of buses) {
      const stillRides = await prisma.student.findFirst({
        where: { busId, isActive: true, parents: { some: { id: parentId } } },
        select: { id: true },
      });
      if (!stillRides) leaveBusRoom(parentId, busId);
    }
  }
}

/** Assigns a driver to a bus (a driver drives at most one bus). Pass busId=null to unassign. */
export async function assignDriverToBus(driverId, busId) {
  const driver = await prisma.user.findFirst({ where: { id: driverId, role: 'driver' }, select: { id: true } });
  if (!driver) throw badRequest('The selected user is not a driver.');
  const currentBus = await prisma.bus.findUnique({ where: { driverId }, select: { id: true } });
  if ((currentBus?.id ?? null) === (busId ?? null)) return null;
  if (await busyTrip({ driverId })) throw conflict('This driver is currently on a trip.');
  if (currentBus) await prisma.bus.update({ where: { id: currentBus.id }, data: { driverId: null } });
  if (!busId) return null;

  const bus = await prisma.bus.findUnique({ where: { id: busId } });
  if (!bus) throw notFound('Bus not found.');
  if (await busyTrip({ busId })) throw conflict('This bus is currently on a trip.');
  const updated = await prisma.bus.update({ where: { id: busId }, data: { driverId } });
  await prisma.trip.updateMany({ where: { busId, status: 'scheduled' }, data: { driverId } });
  const route = await prisma.route.findUnique({ where: { assignedBusId: busId }, select: { name: true } });
  await sendNotifications([driverId], {
    type: 'new_route',
    title: 'New bus assignment',
    message: `🚌 You have been assigned to bus ${bus.registrationNumber}${route ? ` on ${route.name}` : ''}.`,
    busId,
  });
  return updated;
}

/** Sets the bus serving a route (a bus serves at most one route) and syncs its students. */
export async function assignBusToRoute(routeId, busId) {
  const route = await prisma.route.findUnique({ where: { id: routeId } });
  if (!route) throw notFound('Route not found.');
  const previousBusId = route.assignedBusId ?? null;
  if (previousBusId === (busId ?? null)) return route;
  if (previousBusId && (await busyTrip({ busId: previousBusId, routeId }))) {
    throw conflict('The current bus of this route is on a trip. End the trip before changing the bus.');
  }
  if (busId) {
    if (!(await prisma.bus.findUnique({ where: { id: busId }, select: { id: true } }))) throw notFound('Bus not found.');
    const other = await prisma.route.findUnique({ where: { assignedBusId: busId }, select: { id: true } });
    if (other && other.id !== routeId) {
      await prisma.route.update({ where: { id: other.id }, data: { assignedBusId: null } });
      await prisma.student.updateMany({ where: { routeId: other.id }, data: { busId: null } });
      await prisma.trip.deleteMany({ where: { routeId: other.id, status: 'scheduled' } });
    }
  }
  const updated = await prisma.route.update({ where: { id: routeId }, data: { assignedBusId: busId || null } });
  const students = await prisma.student.findMany({ where: { routeId }, select: { parents: { select: { id: true } } } });
  await prisma.student.updateMany({ where: { routeId }, data: { busId: busId || null } });
  await prisma.trip.deleteMany({ where: { routeId, status: 'scheduled' } });
  if (previousBusId) await refreshParentBusRooms(students.flatMap((s) => s.parents.map((p) => p.id)), [previousBusId]);
  if (busId) {
    const bus = await prisma.bus.findUnique({ where: { id: busId }, select: { driverId: true, registrationNumber: true } });
    if (bus?.driverId) {
      await sendNotifications([bus.driverId], {
        type: 'new_route',
        title: 'New route assigned',
        message: `🗺️ Your bus ${bus.registrationNumber} now serves ${route.name}.`,
        busId,
      });
    }
  }
  return updated;
}

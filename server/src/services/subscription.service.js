/**
 * Monthly bus subscriptions: a parent asks for a month of bus service for a child, an
 * administrator confirms or rejects it, and the driver of the child's route is told
 * who rides their bus that month.
 */
import { prisma } from '../config/db.js';
import { badRequest } from '../utils/errors.js';
import { monthKey, monthLabel, nextMonthKey } from '../utils/time.js';
import { rebuildFlexibleRoute } from './flexRoute.service.js';
import { sendNotifications } from './notification.service.js';

/**
 * Prisma filter for students with a confirmed subscription for a month (YYYY-MM).
 * Only these children are on a trip, on the driver's list and notified about it.
 */
export const subscribedIn = (month) => ({ subscriptions: { some: { month, status: 'approved' } } });

/** The months a parent can ask for: the current one and the next. */
export function openMonths() {
  const current = monthKey();
  return [current, nextMonthKey(current)];
}

/** Notifies every active administrator that a request is waiting. */
export async function notifyAdminsOfRequest(subscription, student, parent) {
  const admins = await prisma.user.findMany({ where: { role: 'admin', isActive: true }, select: { id: true } });
  await sendNotifications(
    admins.map((a) => a.id),
    {
      type: 'subscription_request',
      title: 'Bus subscription request',
      message: `📝 ${parent.fullName} asked for the bus subscription of ${student.fullName} for ${monthLabel(subscription.month)}.`,
      studentId: student.id,
      data: { subscriptionId: subscription.id, month: subscription.month },
    },
  );
}

/** The driver currently driving the bus of a route, if any. */
async function routeDriver(routeId) {
  if (!routeId) return null;
  const route = await prisma.route.findUnique({
    where: { id: routeId },
    select: { assignedBus: { select: { id: true, driverId: true } } },
  });
  return route?.assignedBus?.driverId ? route.assignedBus : null;
}

/** Tells the parents (and, when it affects their list, the driver) about a decision. */
export async function notifyDecision(subscription, student, { status, note = '' }) {
  const label = monthLabel(subscription.month);
  const parentIds = student.parents.map((p) => p.id);
  const data = { subscriptionId: subscription.id, month: subscription.month };
  const reason = note ? ` ${status === 'rejected' ? 'Reason' : 'Note'}: ${note}` : '';
  // Parent notifications name a child by first name only, like every other parent notification.
  const child = student.fullName.split(' ')[0];

  if (status === 'approved') {
    await sendNotifications(parentIds, {
      type: 'subscription_approved',
      title: 'Bus subscription confirmed',
      message: `✅ The bus subscription of ${child} for ${label} is confirmed.${reason}`,
      studentId: student.id,
      data,
    });
  } else if (status === 'rejected') {
    await sendNotifications(parentIds, {
      type: 'subscription_rejected',
      title: 'Bus subscription not accepted',
      message: `❌ The bus subscription request of ${child} for ${label} was not accepted.${reason}`,
      studentId: student.id,
      data,
    });
  } else if (status === 'cancelled') {
    await sendNotifications(parentIds, {
      type: 'subscription_cancelled',
      title: 'Bus subscription cancelled',
      message: `ℹ️ The bus subscription of ${child} for ${label} has been cancelled by the school.${reason}`,
      studentId: student.id,
      data,
    });
  }

  if (status !== 'approved' && status !== 'cancelled') return;
  const bus = await routeDriver(student.routeId);
  if (!bus) return;
  const stop = student.pickupStopId
    ? await prisma.stop.findUnique({ where: { id: student.pickupStopId }, select: { name: true, address: true } })
    : null;
  await sendNotifications([bus.driverId], {
    type: status === 'approved' ? 'subscription_driver_added' : 'subscription_driver_removed',
    title: status === 'approved' ? 'New student on your bus' : 'Student removed from your bus',
    message:
      status === 'approved'
        ? `🧒 ${student.fullName} rides your bus in ${label}${stop ? ` · stop: ${stop.name}${stop.address ? ` (${stop.address})` : ''}` : ''}.`
        : `ℹ️ ${student.fullName} no longer rides your bus in ${label}.`,
    busId: bus.id,
    data,
  });
}

/** Two points closer than this are the same home (GPS and map taps are never exact). */
export const SAME_HOME_M = 80;

/** The last pick-up point a parent gave for a child, if any. */
export async function lastHomePoint(studentId) {
  const sub = await prisma.subscription.findFirst({
    where: { studentId, pickupLat: { not: null }, pickupLng: { not: null } },
    orderBy: [{ month: 'desc' }, { updatedAt: 'desc' }],
    select: { pickupLat: true, pickupLng: true, pickupAddress: true },
  });
  return sub ? { lat: sub.pickupLat, lng: sub.pickupLng, address: sub.pickupAddress } : null;
}

/**
 * The family moved house: the new pick-up point replaces the old one on the child's waiting and
 * confirmed subscriptions from this month on. A flexible route is rebuilt (unless one of its
 * trips is running: then before the next trip); the driver and the administrators are told.
 */
export async function moveHome({ student, point, address, actor }) {
  const { count } = await prisma.subscription.updateMany({
    where: { studentId: student.id, status: { in: ['pending', 'approved'] }, month: { gte: monthKey() } },
    data: { pickupLat: point.lat, pickupLng: point.lng, pickupAddress: address },
  });
  if (!count) throw badRequest('Your child has no current bus subscription to update. Ask for the bus with the new address instead.');
  if (student.routeId) await rebuildFlexibleRoute(student.routeId);

  const label = address ? ` (${address})` : '';
  const route = student.routeId
    ? await prisma.route.findUnique({ where: { id: student.routeId }, select: { name: true, flexible: true, assignedBus: { select: { id: true, driverId: true } } } })
    : null;
  if (route?.assignedBus?.driverId) {
    await sendNotifications([route.assignedBus.driverId], {
      type: 'home_moved',
      title: `${student.fullName} moved house`,
      message: `📍 ${student.fullName}'s family moved: new pick-up point${label}.${route.flexible ? ' The route has been updated.' : ''}`,
      busId: route.assignedBus.id,
    });
  }
  const admins = await prisma.user.findMany({ where: { role: 'admin', isActive: true }, select: { id: true } });
  await sendNotifications(
    admins.map((a) => a.id),
    {
      type: 'home_moved',
      title: `${student.fullName} moved house`,
      message: `📍 ${actor.fullName} gave a new pick-up point for ${student.fullName}${label}.${
        route && !route.flexible ? ` ${route.name} is a fixed route: choose the child's new stop on the Students page.` : ''
      }`,
      studentId: student.id,
    },
  );
  return count;
}

/**
 * Monthly bus subscriptions: a parent asks for a month of bus service for a child, an
 * administrator confirms or rejects it, and the driver of the child's route is told
 * who rides their bus that month.
 */
import { prisma } from '../config/db.js';
import { monthKey, monthLabel, nextMonthKey } from '../utils/time.js';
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

import { prisma } from '../config/db.js';
import { emitToUsers } from './realtime.js';
import { sendPush } from './push.service.js';
import { emailNotification } from './email.service.js';
import { logger } from '../utils/logger.js';

export const CATEGORY_BY_TYPE = {
  trip_started: 'trip',
  approaching: 'trip',
  arriving_school: 'trip',
  trip_completed: 'trip',
  arrived: 'pickup',
  picked_up: 'pickup',
  dropped_off: 'pickup',
  absent: 'pickup',
  delay: 'alert',
  route_change: 'alert',
  bus_unavailable: 'alert',
  schedule_change: 'alert',
  new_route: 'alert',
  gps_lost: 'alert',
  announcement: 'announcement',
  admin_message: 'announcement',
  subscription_request: 'system',
  subscription_approved: 'system',
  subscription_rejected: 'system',
  subscription_cancelled: 'system',
  subscription_driver_added: 'system',
  subscription_driver_removed: 'system',
};

/** Message templates for automatic parent notifications. */
export const MESSAGES = {
  trip_started: () => "🚌 Your child's school bus has started its journey!",
  approaching: (minutes, afternoon) =>
    `🚌 The bus will arrive at your child's ${afternoon ? 'drop-off ' : ''}stop in approximately ${minutes} minute${minutes === 1 ? '' : 's'}.` +
    (afternoon ? ' Please be there to meet your child.' : ' Please bring your child down to the pick-up point.'),
  arrived: (afternoon) =>
    afternoon
      ? "📍 The school bus has arrived at your child's drop-off location."
      : "📍 The school bus has arrived at your child's pickup location.",
  picked_up: (afternoon) =>
    afternoon ? '✅ Your child has safely boarded the school bus at school.' : '✅ Your child has safely boarded the school bus.',
  arriving_school: () => "🏫 Your child's bus is approaching the school.",
  dropped_off: (afternoon) =>
    afternoon ? '✅ Your child has been dropped off at their stop.' : '✅ Your child has been dropped off at the school.',
  absent: () => 'ℹ️ Your child was marked absent for this trip.',
  delay: (hhmm) => `⚠️ Your child's school bus is delayed. New estimated arrival: ${hhmm}.`,
  route_change: () => '🔔 The school bus route has been modified.',
  trip_completed: () => '✅ The school bus trip has been completed.',
};

/**
 * Creates one notification per recipient, pushes it in real time (Socket.IO),
 * to registered devices (FCM) and by email for users who opted in.
 */
export async function sendNotifications(recipientIds, payload) {
  const ids = [...new Set((recipientIds ?? []).filter(Boolean).map(String))];
  if (!ids.length) return [];
  const { type, title, message, studentId = null, tripId = null, busId = null, data, batchId = null, sentById = null, audience = '' } = payload;
  const category = CATEGORY_BY_TYPE[type] ?? 'system';
  // Anything caused by a simulated trip says so wherever it is read (app, push, email).
  const demo = tripId ? (await prisma.trip.findUnique({ where: { id: tripId }, select: { mode: true } }))?.mode === 'demo' : false;
  const shownTitle = demo ? `[DEMO] ${title}` : title;
  const docs = await prisma.notification.createManyAndReturn({
    data: ids.map((recipientId) => ({
      recipientId,
      type,
      category,
      title: shownTitle,
      message,
      studentId,
      tripId,
      busId,
      data: demo ? { ...(data ?? {}), demo: true } : (data ?? undefined),
      batchId,
      sentById,
      audience,
    })),
  });
  for (const doc of docs) emitToUsers([doc.recipientId], 'notification:new', doc);

  sendPush(ids, { title: shownTitle, body: message, data: { type, category, tripId, studentId }, link: '/' }).catch((err) =>
    logger.warn(`Push failed: ${err.message}`),
  );
  emailNotification(ids, { title: shownTitle, message }).catch((err) => logger.warn(`Email notification failed: ${err.message}`));
  return docs;
}

export const firstName = (fullName = '') => fullName.split(' ')[0] || fullName;

/** "Yassine", "Yassine & Lina", "Yassine, Lina & Omar" */
export function joinNames(names) {
  const unique = [...new Set(names)];
  if (unique.length <= 1) return unique[0] ?? '';
  return `${unique.slice(0, -1).join(', ')} & ${unique[unique.length - 1]}`;
}

/** Parent ids of a student loaded with `parents: { select: { id: true } }` (or already flattened). */
export const parentIdsOf = (student) => student?.parentIds ?? (student?.parents ?? []).map((p) => p.id);

/** Prisma include/select fragment for notification grouping. */
export const studentForNotify = { select: { id: true, fullName: true, parents: { select: { id: true } } } };

/**
 * Sends a per-student event to the parents of each student, merging
 * siblings so a parent gets a single notification per event.
 * `items` = [{ student, type, message, titleSuffix, data }]
 */
export async function notifyParentsGrouped(items, common = {}) {
  const groups = new Map();
  for (const item of items) {
    for (const parentId of parentIdsOf(item.student)) {
      const key = `${parentId}|${item.type}|${item.message}`;
      if (!groups.has(key)) groups.set(key, { parentId: String(parentId), ...item, students: [] });
      groups.get(key).students.push(item.student);
    }
  }
  const results = [];
  for (const g of groups.values()) {
    const names = joinNames(g.students.map((s) => firstName(s.fullName)));
    const docs = await sendNotifications([g.parentId], {
      ...common,
      type: g.type,
      title: `${names} · ${g.titleSuffix}`,
      message: g.message,
      studentId: g.students[0].id,
      data: { ...(g.data ?? {}), studentIds: g.students.map((s) => s.id) },
    });
    results.push(...docs);
  }
  return results;
}

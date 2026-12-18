/**
 * Daily rides: which children take a trip, the order the bus serves their stops, the reminder
 * sent to parents before the bus comes, and "my child is not riding today".
 */
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { badRequest, conflict } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { dateKey, hmToMinutes, monthKey, zonedDate, zonedParts } from '../utils/time.js';
import { audit } from './audit.service.js';
import { firstName, sendNotifications } from './notification.service.js';
import { emitToAdmins, emitToUsers } from './realtime.js';
import { furthestFrom, optimizeStopOrder } from './routePlan.service.js';
import { subscribedIn } from './subscription.service.js';

const DIRECTION_WORD = { morning: 'morning', afternoon: 'afternoon' };

/** Student ids marked as not riding a direction on a day. */
export async function absentIds(date, direction, studentIds = null) {
  const rows = await prisma.rideNotice.findMany({
    where: { date, direction, absent: true, ...(studentIds ? { studentId: { in: studentIds } } : {}) },
    select: { studentId: true },
  });
  return new Set(rows.map((r) => r.studentId));
}

/** The stop a child uses in a direction. */
const stopOf = (student, direction) => (direction === 'afternoon' ? student.dropoffStopId ?? student.pickupStopId : student.pickupStopId);

/**
 * The stops a trip serves, in the order of travel: only stops with a child riding.
 * A flexible route gets the shortest order from where the bus is (morning) or from the school
 * (afternoon); a fixed route keeps the order the administrator drew, without empty stops.
 */
export function tripStopOrder(route, direction, ridingStudents, startPoint = null) {
  const used = new Set(ridingStudents.map((s) => stopOf(s, direction)).filter(Boolean));
  const stops = [...(route.stops ?? [])].sort((a, b) => a.order - b.order).filter((s) => used.has(s.id));
  if (!route.flexible) return (direction === 'afternoon' ? [...stops].reverse() : stops).map((s) => s.id);
  if (stops.length < 2) return stops.map((s) => s.id);
  const school = route.destination;
  if (direction === 'afternoon') return optimizeStopOrder(school, stops, null).map((i) => stops[i].id);
  const from = startPoint ?? furthestFrom(stops, school);
  return optimizeStopOrder(from, stops, school).map((i) => stops[i].id);
}

/** The children of a route who ride a direction today: confirmed for the month and not reported absent. */
export async function ridersToday(routeId, direction, date = dateKey()) {
  const students = await prisma.student.findMany({
    where: { routeId, isActive: true, ...subscribedIn(date.slice(0, 7)) },
    include: { parents: { select: { id: true } } },
  });
  const absent = await absentIds(date, direction, students.map((s) => s.id));
  return { students, riding: students.filter((s) => !absent.has(s.id)), absent };
}

// ── Reminders ───────────────────────────────────────────────────────────

/** When the bus is due for a child: their stop time in the morning, the departure from school in the afternoon. */
function dueTime(student, route, direction) {
  if (direction === 'afternoon') return route.afternoonDeparture;
  if (student.pickupTime) return student.pickupTime;
  return route.stops.find((s) => s.id === student.pickupStopId)?.pickupTime || route.morningDeparture;
}

export const isSchoolDay = (date = new Date()) => {
  const p = zonedParts(date);
  return env.schoolDays.includes(new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay());
};

/**
 * Sends each parent a reminder about RIDE_REMINDER_MINUTES before the bus is due for their child,
 * once per child, day and direction (safe to run often and on several servers at once).
 */
export async function sendRideReminders(now = new Date()) {
  if (!isSchoolDay(now)) return 0;
  const date = dateKey(now);
  const lead = env.rideReminderMinutes;
  const routes = await prisma.route.findMany({
    where: { isActive: true, assignedBus: { driverId: { not: null } } },
    include: { stops: true },
  });
  let sent = 0;
  for (const route of routes) {
    const trips = await prisma.trip.findMany({ where: { routeId: route.id, scheduledDate: date, status: 'scheduled' }, select: { direction: true } });
    const open = new Set(trips.map((t) => t.direction));
    if (!open.size) continue;
    const students = await prisma.student.findMany({
      where: { routeId: route.id, isActive: true, ...subscribedIn(monthKey(now)) },
      include: { parents: { select: { id: true } } },
    });
    for (const direction of open) {
      for (const student of students) {
        const due = dueTime(student, route, direction);
        if (hmToMinutes(due) == null) continue;
        const at = zonedDate(date, due).getTime();
        // From an hour before until 5 minutes before: a late scheduler still sends it in time.
        if (now.getTime() < at - lead * 60000 || now.getTime() > at - 5 * 60000) continue;
        const notice = await prisma.rideNotice.upsert({
          where: { studentId_date_direction: { studentId: student.id, date, direction } },
          create: { studentId: student.id, date, direction },
          update: {},
        });
        // Conditional: only one server sends it, and never to a child already reported absent.
        const { count } = await prisma.rideNotice.updateMany({
          where: { id: notice.id, reminderSentAt: null, absent: false },
          data: { reminderSentAt: now },
        });
        if (!count) continue;
        const name = firstName(student.fullName);
        const minutes = Math.max(5, Math.round((at - now.getTime()) / 60000));
        await sendNotifications(
          student.parents.map((p) => p.id),
          {
            type: 'ride_reminder',
            title: `${name} · ${direction === 'morning' ? 'Bus this morning' : 'Bus home this afternoon'}`,
            message:
              direction === 'morning'
                ? `⏰ The bus picks up ${name} around ${due} (in about ${minutes} min). If ${name} is not going to school today, tap "Not riding today" in the app so the driver doesn't stop for them.`
                : `⏰ The bus takes ${name} home after school, leaving at ${due}. If ${name} won't take the bus home today, tap "Not riding today" in the app so the driver knows.`,
            studentId: student.id,
            busId: route.assignedBusId,
            data: { direction, date },
          },
        );
        sent++;
      }
    }
  }
  if (sent) logger.info(`Sent ${sent} ride reminder(s)`);
  return sent;
}

// ── "Not riding today" ──────────────────────────────────────────────────

/**
 * A parent says their child does (absent=false) or does not (absent=true) take today's trip in
 * a direction. The driver is told. During a trip, a child still waiting is marked absent at once.
 */
export async function setRide({ student, direction, absent, actor }) {
  const date = dateKey();
  if (!student.routeId) throw badRequest('Your child has no bus route.');
  const trip = await prisma.trip.findFirst({
    where: { routeId: student.routeId, scheduledDate: date, direction },
    orderBy: { createdAt: 'desc' },
    include: { bus: { select: { id: true, driverId: true } } },
  });
  if (trip?.status === 'completed' || trip?.status === 'cancelled') throw conflict(`Today's ${direction} trip is already over.`);

  let status = null;
  if (trip?.status === 'in_progress') {
    status = await prisma.studentTripStatus.findUnique({ where: { tripId_studentId: { tripId: trip.id, studentId: student.id } } });
    if (!absent) throw conflict('The trip has already started, so this can no longer be changed in the app. Call the driver if your child is coming after all.');
    const boarded = status?.pickupStatus === 'picked_up';
    if (boarded) throw conflict('Your child is already on the bus for this trip.');
  }

  await prisma.rideNotice.upsert({
    where: { studentId_date_direction: { studentId: student.id, date, direction } },
    create: { studentId: student.id, date, direction, absent, reportedById: actor.id, reportedAt: new Date() },
    update: { absent, reportedById: actor.id, reportedAt: new Date() },
  });

  // A running trip: the child is marked absent for the driver right away.
  if (status && status.pickupStatus !== 'absent') {
    const updated = await prisma.studentTripStatus.update({
      where: { id: status.id },
      data: { pickupStatus: 'absent', dropoffStatus: 'pending', pickupTime: null, dropoffTime: null, updatedById: actor.id },
    });
    const payload = { tripId: trip.id, studentId: student.id, pickupStatus: updated.pickupStatus, dropoffStatus: updated.dropoffStatus, pickupTime: null, dropoffTime: null };
    emitToUsers([...student.parents.map((p) => p.id), trip.driverId].filter(Boolean), 'student:status', payload);
    emitToAdmins('student:status', payload);
  }

  const driverId = trip?.driverId ?? trip?.bus?.driverId ?? (await routeDriverId(student.routeId));
  if (driverId) {
    const stop = student.pickupStopId ? await prisma.stop.findUnique({ where: { id: stopOf(student, direction) ?? '' }, select: { name: true, address: true } }) : null;
    const where = stop ? ` (${stop.name}${stop.address ? ` · ${stop.address}` : ''})` : '';
    await sendNotifications([driverId], {
      type: absent ? 'ride_absence' : 'ride_back',
      title: absent ? `${student.fullName} is not riding` : `${student.fullName} is riding`,
      message: absent
        ? `🚫 ${student.fullName}${where} is not taking the ${DIRECTION_WORD[direction]} trip today${direction === 'morning' ? ': no need to stop for them' : ''}.`
        : `✅ ${student.fullName}${where} is taking the ${DIRECTION_WORD[direction]} trip today after all.`,
      busId: trip?.busId ?? null,
      data: { direction, date },
    });
  }
  await audit(actor, absent ? 'ride.absent' : 'ride.back', {
    entityType: 'student',
    entityId: student.id,
    summary: `${firstName(student.fullName)} ${absent ? 'not riding' : 'riding again'}: ${direction} trip of ${date}`,
  });
  return { date, direction, absent };
}

async function routeDriverId(routeId) {
  const route = await prisma.route.findUnique({ where: { id: routeId }, select: { assignedBus: { select: { driverId: true } } } });
  return route?.assignedBus?.driverId ?? null;
}

/** Today's ride state of a child, for the parent's screen. */
export async function rideToday(student, todayTrips) {
  const date = dateKey();
  const notices = await prisma.rideNotice.findMany({ where: { studentId: student.id, date } });
  const out = {};
  for (const direction of ['morning', 'afternoon']) {
    const trip = todayTrips.find((t) => t.direction === direction) ?? null;
    const absent = notices.some((n) => n.direction === direction && n.absent);
    const over = trip?.status === 'completed' || trip?.status === 'cancelled';
    const late = direction === 'morning' ? notices.find((n) => n.direction === 'morning')?.lateMinutes ?? 0 : 0;
    out[direction] = {
      absent,
      lateMinutes: late,
      tripStatus: trip?.status ?? null,
      // Before the trip: both ways. During it: only "not riding" (the driver may have passed).
      canChange: Boolean(trip) && !over && (trip.status === 'scheduled' || !absent),
    };
  }
  return out;
}

/** How many minutes a parent can ask the driver to wait. */
export const LATE_CHOICES = [2, 5, 10];

/**
 * "My child is a few minutes late, please wait": morning trip only, before the child is picked
 * up, once a day. The driver is told at once and sees it next to the child.
 */
export async function reportLate({ student, minutes, actor }) {
  const date = dateKey();
  if (!LATE_CHOICES.includes(minutes)) throw badRequest(`Choose ${LATE_CHOICES.join(', ')} minutes.`);
  if (!student.routeId) throw badRequest('Your child has no bus route.');
  const trip = await prisma.trip.findFirst({
    where: { routeId: student.routeId, scheduledDate: date, direction: 'morning' },
    orderBy: { createdAt: 'desc' },
  });
  if (!trip || trip.status === 'completed' || trip.status === 'cancelled') throw conflict("There is no morning trip still to come today.");
  const notice = await prisma.rideNotice.findUnique({ where: { studentId_date_direction: { studentId: student.id, date, direction: 'morning' } } });
  if (notice?.absent) throw conflict('Your child is marked as not riding this morning.');
  if (notice?.lateMinutes) throw conflict('The driver has already been told your child is late this morning.');
  if (trip.status === 'in_progress') {
    const status = await prisma.studentTripStatus.findUnique({ where: { tripId_studentId: { tripId: trip.id, studentId: student.id } } });
    if (status && status.pickupStatus !== 'waiting') throw conflict('Your child has already been picked up or marked absent.');
  }

  const now = new Date();
  await prisma.rideNotice.upsert({
    where: { studentId_date_direction: { studentId: student.id, date, direction: 'morning' } },
    create: { studentId: student.id, date, direction: 'morning', lateMinutes: minutes, lateAt: now },
    update: { lateMinutes: minutes, lateAt: now },
  });
  const driverId = trip.driverId ?? (await routeDriverId(student.routeId));
  if (driverId) {
    const stop = student.pickupStopId ? await prisma.stop.findUnique({ where: { id: student.pickupStopId }, select: { name: true, address: true } }) : null;
    const where = stop ? ` at ${stop.name}${stop.address ? ` (${stop.address})` : ''}` : '';
    await sendNotifications([driverId], {
      type: 'ride_late',
      title: `${student.fullName} is running late`,
      message: `⏱️ ${student.fullName} is about ${minutes} minutes late${where}. Please wait for them.`,
      busId: trip.busId,
      data: { minutes, date },
    });
    emitToUsers([driverId], 'student:late', { tripId: trip.id, studentId: student.id, minutes, at: now });
  }
  await audit(actor, 'ride.late', { entityType: 'student', entityId: student.id, summary: `${firstName(student.fullName)} about ${minutes} min late (morning trip of ${date})` });
  return { minutes, at: now };
}

/** Today's "running late" messages of the morning trip, by student id. */
export async function lateToday(studentIds) {
  const rows = await prisma.rideNotice.findMany({
    where: { date: dateKey(), direction: 'morning', lateMinutes: { gt: 0 }, studentId: { in: studentIds } },
    select: { studentId: true, lateMinutes: true, lateAt: true },
  });
  return Object.fromEntries(rows.map((r) => [r.studentId, { minutes: r.lateMinutes, at: r.lateAt }]));
}

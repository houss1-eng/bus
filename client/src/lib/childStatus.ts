import type { Direction, LiveUpdate, ParentChild, ProgressWaypoint } from './types';
import { firstName, formatTime } from './utils';

export type StatusTone = 'green' | 'yellow' | 'blue' | 'purple' | 'white' | 'red';

export interface ChildStatus {
  tone: StatusTone;
  emoji: string;
  title: string;
  detail: string;
}

export const TONE_STYLES: Record<StatusTone, { emoji: string; card: string; dot: string }> = {
  green: { emoji: '🟢', card: 'bg-green-50 ring-green-200 dark:bg-green-500/10 dark:ring-green-500/25', dot: 'bg-green-500' },
  yellow: { emoji: '🟡', card: 'bg-amber-50 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/25', dot: 'bg-amber-400' },
  blue: { emoji: '🔵', card: 'bg-blue-50 ring-blue-200 dark:bg-blue-500/10 dark:ring-blue-500/25', dot: 'bg-blue-500' },
  purple: { emoji: '🟣', card: 'bg-violet-50 ring-violet-200 dark:bg-violet-500/10 dark:ring-violet-500/25', dot: 'bg-violet-500' },
  white: { emoji: '⚪', card: 'bg-slate-50 ring-slate-200 dark:bg-slate-500/10 dark:ring-slate-500/25', dot: 'bg-slate-300' },
  red: { emoji: '🔴', card: 'bg-red-50 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/25', dot: 'bg-red-500' },
};

/** The stop that matters to this child for a trip direction. */
export function childStopId(child: ParentChild, direction: Direction) {
  return direction === 'afternoon' ? child.student.dropoffStopId ?? child.student.pickupStopId : child.student.pickupStopId;
}

/** Arrival time of a waypoint, from the position timestamp + ETA. */
export function arrivalAt(live: LiveUpdate | null, wp: ProgressWaypoint | undefined | null) {
  if (!live || !wp || wp.reached) return null;
  return new Date(new Date(live.location.timestamp).getTime() + wp.etaSec * 1000);
}

const minutesUntil = (date: Date | null, now: number) => (date ? Math.max(0, Math.round((date.getTime() - now) / 60000)) : null);
const inMinutes = (m: number | null) => (m == null ? '' : m <= 0 ? 'any moment now' : `in about ${m} min`);

/**
 * Status shown to parents:
 * 🟢 on the way · 🟡 approaching / at the stop · 🔵 on board · 🟣 arrived · ⚪ waiting / no trip · 🔴 absent
 */
export function deriveChildStatus(child: ParentChild, live: LiveUpdate | null, now: number, approachMinutes: number): ChildStatus {
  const name = firstName(child.student.fullName);
  const trip = child.activeTrip;
  const s = child.tripStatus;

  if (!child.route || !child.bus) {
    return { tone: 'white', emoji: '⚪', title: 'No bus assigned', detail: `${name} is not assigned to a bus route yet.` };
  }

  if (!trip) {
    const done = [...child.today].reverse().find((t) => t.status === 'completed' && t.studentStatus);
    if (done?.studentStatus?.pickupStatus === 'absent') {
      return { tone: 'red', emoji: '🔴', title: 'Absent today', detail: `${name} was marked absent for the ${done.direction} trip.` };
    }
    if (done?.studentStatus?.dropoffStatus === 'dropped_off') {
      return done.direction === 'morning'
        ? { tone: 'purple', emoji: '🟣', title: 'Arrived at school', detail: `${name} arrived at school at ${formatTime(done.studentStatus.dropoffTime)}.` }
        : { tone: 'purple', emoji: '🟣', title: 'Dropped off', detail: `${name} was dropped off at ${formatTime(done.studentStatus.dropoffTime)}.` };
    }
    const next = child.today.find((t) => t.status === 'scheduled');
    const stop = child.route.stops.find((st) => st.id === child.student.pickupStopId);
    const when = next
      ? next.direction === 'morning'
        ? child.student.pickupTime || stop?.pickupTime || child.route.morningDeparture
        : child.route.afternoonDeparture
      : null;
    return {
      tone: 'white',
      emoji: '⚪',
      title: 'No trip in progress',
      detail: next ? `Next: ${next.direction} trip${when ? ` around ${when}` : ''}. We'll notify you when the bus leaves.` : 'Live tracking starts when the bus begins its trip.',
    };
  }

  const direction = trip.direction;
  const stopId = childStopId(child, direction);
  const stopName = child.route.stops.find((st) => st.id === stopId)?.name ?? 'your stop';
  const wps = live?.progress.waypoints ?? [];
  const stopWp = wps.find((w) => w.key === stopId);
  const schoolWp = wps.find((w) => w.key === 'school');
  // Reached and then driven on: the bus has left the stop (the driver may not have confirmed yet).
  const planWp = child.plan?.direction === direction ? child.plan.waypoints.find((w) => w.key === stopId) : undefined;
  const leftStop = Boolean(stopWp?.reached && live && planWp && live.progress.distanceAlong - planWp.distanceAlong > 150);

  if (s?.pickupStatus === 'absent') {
    return { tone: 'red', emoji: '🔴', title: 'Marked absent', detail: `The driver marked ${name} absent for this trip.` };
  }
  if (s?.dropoffStatus === 'dropped_off') {
    return direction === 'morning'
      ? { tone: 'purple', emoji: '🟣', title: 'Arrived at school', detail: `${name} was dropped off at school at ${formatTime(s.dropoffTime)}.` }
      : { tone: 'purple', emoji: '🟣', title: 'Dropped off', detail: `${name} was dropped off at ${stopName} at ${formatTime(s.dropoffTime)}.` };
  }

  const approachSec = approachMinutes * 60;
  if (direction === 'morning') {
    if (s?.pickupStatus === 'picked_up') {
      const at = arrivalAt(live, schoolWp);
      return {
        tone: 'blue',
        emoji: '🔵',
        title: 'On the bus',
        detail: `${name} boarded at ${formatTime(s.pickupTime)}.${at ? ` Arriving at school ${inMinutes(minutesUntil(at, now))} (${formatTime(at)}).` : ''}`,
      };
    }
    if (!live) return { tone: 'green', emoji: '🟢', title: 'Bus on the way', detail: 'The trip has started. Waiting for the first GPS position…' };
    if (stopWp?.reached && leftStop) {
      return { tone: 'yellow', emoji: '🟡', title: 'Bus has left your stop', detail: `The driver hasn't confirmed that ${name} boarded yet.` };
    }
    if (stopWp?.reached) return { tone: 'yellow', emoji: '🟡', title: 'Bus at your stop', detail: `The bus has arrived at ${stopName}.` };
    const at = arrivalAt(live, stopWp);
    const remaining = at ? (at.getTime() - now) / 1000 : null;
    if (remaining != null && remaining <= approachSec) {
      return { tone: 'yellow', emoji: '🟡', title: 'Bus approaching', detail: `Arriving at ${stopName} ${inMinutes(minutesUntil(at, now))}.` };
    }
    return { tone: 'green', emoji: '🟢', title: 'Bus on the way', detail: at ? `Expected at ${stopName} at ${formatTime(at)}.` : `Heading to ${stopName}.` };
  }

  // Afternoon: children board at school, then the bus drives them home.
  if (s?.pickupStatus === 'picked_up') {
    if (stopWp?.reached && leftStop) {
      return { tone: 'yellow', emoji: '🟡', title: 'Bus has left your stop', detail: `The driver hasn't confirmed that ${name} got off yet.` };
    }
    if (stopWp?.reached) return { tone: 'yellow', emoji: '🟡', title: 'Bus at your stop', detail: `The bus has arrived at ${stopName}.` };
    const at = arrivalAt(live, stopWp);
    const remaining = at ? (at.getTime() - now) / 1000 : null;
    if (remaining != null && remaining <= approachSec) {
      return { tone: 'yellow', emoji: '🟡', title: 'Almost home', detail: `Arriving at ${stopName} ${inMinutes(minutesUntil(at, now))}.` };
    }
    return { tone: 'blue', emoji: '🔵', title: 'On the bus', detail: at ? `${name} is on the way home — expected at ${stopName} at ${formatTime(at)}.` : `${name} is on the way home.` };
  }
  return { tone: 'white', emoji: '⚪', title: 'Boarding at school', detail: `The afternoon trip has started; ${name} hasn't boarded yet.` };
}

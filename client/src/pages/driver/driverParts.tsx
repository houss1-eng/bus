import { useState } from 'react';
import { CheckCircle2, CircleSlash, FlaskConical, Radio, RotateCcw, Satellite, SignalZero, Sunrise, Sunset } from 'lucide-react';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { GpsStatus } from '@/hooks/useDriverGps';
import { STUDENT_STATUS } from '@/lib/labels';
import type { Direction, DriverStudent, StudentAction, StudentTripStatus, TripMode } from '@/lib/types';
import { cn, formatTime, timeAgo } from '@/lib/utils';

export function studentAction(s: StudentTripStatus | undefined): StudentAction {
  if (!s) return 'waiting';
  if (s.pickupStatus === 'absent') return 'absent';
  if (s.dropoffStatus === 'dropped_off') return 'dropped_off';
  if (s.pickupStatus === 'picked_up') return 'picked_up';
  return 'waiting';
}

/** Optimistic local version of a status change (mirrors the server rules). */
export function applyAction(s: StudentTripStatus, action: StudentAction): StudentTripStatus {
  const now = new Date().toISOString();
  switch (action) {
    case 'waiting':
      return { ...s, pickupStatus: 'waiting', dropoffStatus: 'pending', pickupTime: null, dropoffTime: null };
    case 'picked_up':
      return { ...s, pickupStatus: 'picked_up', dropoffStatus: 'pending', pickupTime: now, dropoffTime: null };
    case 'absent':
      return { ...s, pickupStatus: 'absent', dropoffStatus: 'pending', pickupTime: null, dropoffTime: null };
    case 'dropped_off':
      return { ...s, dropoffStatus: 'dropped_off', dropoffTime: now };
  }
}

/** One student with large, glove-friendly action buttons. */
export function StudentRow({
  student,
  status,
  direction,
  context,
  onAction,
  disabled,
  late,
}: {
  student: DriverStudent;
  status: StudentTripStatus | undefined;
  /** The parents said the child is a few minutes late (morning trip) */
  late?: { minutes: number; at: string };
  direction: Direction;
  /** "stop": boarding/leaving at this stop · "school": the school waypoint */
  context: 'stop' | 'school';
  onAction: (action: StudentAction) => void;
  disabled?: boolean;
}) {
  const action = studentAction(status);
  const meta = STUDENT_STATUS[action];
  // Who boards / leaves here?
  const boardsHere = (direction === 'morning' && context === 'stop') || (direction === 'afternoon' && context === 'school');
  const leavesHere = !boardsHere;

  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-3', action === 'absent' && 'opacity-70')}>
      <UserAvatar name={student.fullName} src={student.photo} emoji="🧒" className="size-11" />
      {/* The name keeps a readable width; on narrow phones the buttons move to their own line. */}
      <div className="min-w-[8.5rem] flex-1">
        <p className="line-clamp-2 leading-tight font-bold break-words">{student.fullName}</p>
        <p className="text-xs text-muted-foreground">
          <span aria-hidden>{meta.icon}</span> {meta.label}
          {status?.pickupTime && action !== 'absent' ? ` · on board ${formatTime(status.pickupTime)}` : ''}
          {status?.dropoffTime ? ` · off ${formatTime(status.dropoffTime)}` : ''}
        </p>
        {late && action === 'waiting' && (
          <p className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            ⏱️ About {late.minutes} min late · parents told you at {formatTime(late.at)}
          </p>
        )}
      </div>
      <div className="ml-auto flex shrink-0 gap-2">
        {boardsHere && action === 'waiting' && (
          <>
            <Button variant="outline" size="lg" className="h-12 px-3" onClick={() => onAction('absent')} disabled={disabled} aria-label={`${student.fullName} is absent`}>
              <CircleSlash className="size-5 text-destructive" />
              <span className="hidden sm:inline">Absent</span>
            </Button>
            <Button variant="success" size="lg" className="h-12 px-4" onClick={() => onAction('picked_up')} disabled={disabled}>
              <CheckCircle2 className="size-5" /> On board
            </Button>
          </>
        )}
        {leavesHere && action === 'picked_up' && (
          <Button variant="sky" size="lg" className="h-12 px-4" onClick={() => onAction('dropped_off')} disabled={disabled}>
            <CheckCircle2 className="size-5" /> Dropped off
          </Button>
        )}
        {(action === 'absent' || (boardsHere && action === 'picked_up') || action === 'dropped_off') && (
          <Button
            variant="ghost"
            size="lg"
            className="h-12 px-3 text-muted-foreground"
            onClick={() => onAction(action === 'dropped_off' ? 'picked_up' : 'waiting')}
            disabled={disabled}
            aria-label={`Undo for ${student.fullName}`}
          >
            <RotateCcw className="size-5" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function GpsPill({ mode, status, lastSentAt, accuracy, now, error }: { mode: TripMode; status: GpsStatus; lastSentAt: number | null; accuracy: number | null; now: number; error: string | null }) {
  if (mode === 'demo') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-3 py-1 text-xs font-bold text-white">
        <FlaskConical className="size-3.5" /> DEMO SIMULATION
      </span>
    );
  }
  const good = status === 'active' && !error && lastSentAt && now - lastSentAt < 20000;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold',
        good ? 'bg-green-600 text-white' : status === 'starting' ? 'bg-amber-400 text-navy' : 'bg-red-600 text-white',
      )}
    >
      {good ? <Radio className="size-3.5" /> : status === 'starting' ? <Satellite className="size-3.5" /> : <SignalZero className="size-3.5" />}
      {good
        ? `LIVE GPS · ±${Math.round(accuracy ?? 0)} m · sent ${timeAgo(lastSentAt, now)}`
        : status === 'starting'
          ? 'Searching for GPS…'
          : status === 'active'
            ? 'GPS not sending'
            : 'GPS unavailable'}
    </span>
  );
}

export function StartTripDialog({
  open,
  onOpenChange,
  defaultDirection,
  done = new Set(),
  demoAvailable,
  onStart,
  loading,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  defaultDirection: Direction;
  /** Directions already driven today (one morning and one afternoon trip a day) */
  done?: Set<Direction>;
  demoAvailable: boolean;
  onStart: (opts: { direction: Direction; mode: TripMode; multiplier: number }) => void;
  loading: boolean;
}) {
  const [direction, setDirection] = useState<Direction>(done.has(defaultDirection) ? (defaultDirection === 'morning' ? 'afternoon' : 'morning') : defaultDirection);
  const [mode, setMode] = useState<TripMode>('live');
  const [multiplier, setMultiplier] = useState(2);
  const blocked = done.has(direction) && mode === 'live';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Start a trip</DialogTitle>
          <DialogDescription>Parents are notified as soon as the trip starts.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {(['morning', 'afternoon'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDirection(d)}
              className={cn(
                'flex flex-col items-center gap-2 rounded-2xl border-2 p-4 text-sm font-bold transition',
                direction === d ? 'border-sky bg-sky/10' : 'border-border hover:bg-accent',
                done.has(d) && 'opacity-60',
              )}
            >
              {d === 'morning' ? <Sunrise className="size-7 text-amber-500" /> : <Sunset className="size-7 text-orange-500" />}
              {d === 'morning' ? 'Morning · to school' : 'Afternoon · home'}
              {done.has(d) && <span className="text-xs font-semibold text-muted-foreground">Done today</span>}
            </button>
          ))}
        </div>
        {demoAvailable && (
          <div className="space-y-3 rounded-2xl bg-muted/60 p-4">
            <p className="text-sm font-semibold">GPS source</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('live')}
                className={cn('rounded-xl border-2 p-3 text-left text-sm transition', mode === 'live' ? 'border-green-600 bg-card' : 'border-transparent bg-card/60')}
              >
                <span className="flex items-center gap-1.5 font-bold">
                  <Radio className="size-4 text-green-600" /> Live GPS
                </span>
                <span className="text-xs text-muted-foreground">This phone's real location</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('demo')}
                className={cn('rounded-xl border-2 p-3 text-left text-sm transition', mode === 'demo' ? 'border-violet-600 bg-card' : 'border-transparent bg-card/60')}
              >
                <span className="flex items-center gap-1.5 font-bold">
                  <FlaskConical className="size-4 text-violet-600" /> Demo
                </span>
                <span className="text-xs text-muted-foreground">Simulated, labelled DEMO</span>
              </button>
            </div>
            {mode === 'demo' && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Speed</span>
                {[1, 2, 4].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMultiplier(m)}
                    className={cn('rounded-lg px-3 py-1 font-bold', multiplier === m ? 'bg-violet-600 text-white' : 'bg-card')}
                  >
                    {m}×
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="sun" size="lg" loading={loading} disabled={blocked} onClick={() => onStart({ direction, mode, multiplier })}>
            {blocked ? `${direction === 'morning' ? 'Morning' : 'Afternoon'} trip done today` : `Start ${direction} trip`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const DELAY_MINUTES = [5, 10, 15, 20, 30];
const DELAY_REASONS = ['Traffic', 'Weather', 'Road works', 'Mechanical issue', 'Accident on the road'];

export function DelayDialog({
  open,
  onOpenChange,
  onSubmit,
  loading,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSubmit: (minutes: number, reason: string) => void;
  loading: boolean;
}) {
  const [minutes, setMinutes] = useState(10);
  const [reason, setReason] = useState('Traffic');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Report a delay</DialogTitle>
          <DialogDescription>Waiting parents receive the new estimated arrival time.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-5 gap-2">
            {DELAY_MINUTES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMinutes(m)}
                className={cn('h-14 rounded-xl border-2 text-lg font-extrabold transition', minutes === m ? 'border-warning bg-orange-50 text-warning dark:bg-orange-500/10' : 'hover:bg-accent')}
              >
                {m}′
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {DELAY_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={cn('rounded-full border px-3 py-1.5 text-sm font-semibold transition', reason === r ? 'border-navy bg-navy text-white dark:border-sky dark:bg-sky' : 'hover:bg-accent')}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="default" size="lg" loading={loading} onClick={() => onSubmit(minutes, reason)}>
            Notify parents · {minutes} min
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

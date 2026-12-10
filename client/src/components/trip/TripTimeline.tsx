import { Check } from 'lucide-react';
import type { LiveUpdate, Plan } from '@/lib/types';
import { cn, formatDistance, formatTime } from '@/lib/utils';

/** Ordered list of a trip's waypoints with passed / next / ETA state. */
export function TripTimeline({
  plan,
  live,
  highlightStopId,
  now,
  compact = false,
  counts,
}: {
  plan: Plan;
  live: LiveUpdate | null;
  highlightStopId?: string | null;
  now: number;
  compact?: boolean;
  /** Optional per-waypoint badge (e.g. number of students at a stop). */
  counts?: Record<string, string>;
}) {
  const progress = live?.progress;
  const byKey = new Map(progress?.waypoints.map((w) => [w.key, w]) ?? []);
  const base = live ? new Date(live.location.timestamp).getTime() : null;
  const stops = plan.waypoints.filter((w) => w.type === 'stop');

  return (
    <ol className="relative">
      {/* Routes have no depot: the timeline runs from the first stop (or the school) on. */}
      {plan.waypoints.filter((wp) => wp.type !== 'start' && wp.type !== 'end').map((wp, i, shown) => {
        const p = byKey.get(wp.key);
        const reached = Boolean(p?.reached);
        const isNext = progress?.nextWaypointKey === wp.key;
        const mine = wp.stopId != null && wp.stopId === highlightStopId;
        const eta = p && !p.reached && base != null ? new Date(base + p.etaSec * 1000) : null;
        const mins = eta ? Math.max(0, Math.round((eta.getTime() - now) / 60000)) : null;
        const last = i === shown.length - 1;
        const number = wp.type === 'stop' ? (plan.direction === 'afternoon' ? stops.length - stops.indexOf(wp) : stops.indexOf(wp) + 1) : null;
        const icon = wp.type === 'school' ? '🏫' : mine ? '📍' : wp.type === 'stop' ? number : 'D';
        return (
          <li key={wp.key} className={cn('relative flex gap-3', compact ? 'pb-3' : 'pb-4', last && 'pb-0')}>
            {!last && (
              <span
                className={cn('absolute top-8 bottom-0 left-[15px] w-0.5 rounded-full', reached && byKey.get(plan.waypoints[i + 1]?.key)?.reached ? 'bg-slate-300 dark:bg-slate-600' : 'bg-sky/30')}
                aria-hidden
              />
            )}
            <span
              className={cn(
                'relative z-10 grid size-8 shrink-0 place-items-center rounded-full border-2 text-xs font-extrabold',
                reached ? 'border-slate-300 bg-slate-100 text-slate-500 dark:border-slate-600 dark:bg-slate-800' : 'border-sky bg-card text-navy dark:text-white',
                isNext && 'border-sun bg-sun/20 ring-4 ring-sun/20',
                (wp.type === 'school' || mine) && 'text-base',
              )}
            >
              {reached && wp.type === 'stop' && !mine ? <Check className="size-4" strokeWidth={3} /> : icon}
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex items-start justify-between gap-3">
                <p className={cn('truncate text-sm leading-tight font-semibold', reached && 'text-muted-foreground', mine && 'text-sky')}>
                  {wp.name}
                  {mine && <span className="ml-1.5 rounded-md bg-sky/15 px-1.5 py-0.5 text-[10px] font-bold text-sky uppercase">Your stop</span>}
                </p>
                <div className="shrink-0 text-right text-xs">
                  {reached ? (
                    <span className="font-semibold text-muted-foreground">Passed</span>
                  ) : eta ? (
                    <span className="font-bold tabular-nums">{formatTime(eta)}</span>
                  ) : wp.time ? (
                    <span className="text-muted-foreground tabular-nums">{wp.time}</span>
                  ) : null}
                </div>
              </div>
              {!compact && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {isNext && p ? `Next stop · ${formatDistance(p.distance)} · ${mins === 0 ? 'arriving now' : `${mins} min`}` : null}
                  {!isNext && !reached && eta && mins != null ? `in ${mins} min` : null}
                  {!eta && !reached && wp.time ? 'Scheduled' : null}
                  {p?.delayMin != null && p.delayMin >= 3 && !reached ? <span className="ml-1 font-semibold text-warning">· {p.delayMin} min late</span> : null}
                  {counts?.[wp.key] ? <span className="ml-1">· {counts[wp.key]}</span> : null}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

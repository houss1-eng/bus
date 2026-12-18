import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type L from 'leaflet';
import { AlertTriangle, Clock, Gauge, MapPin, Maximize2, Navigation, Phone, Route as RouteIcon, SignalZero } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { ModeBadge } from '@/components/common/StatusBadges';
import { UserAvatar } from '@/components/common/UserAvatar';
import { AnimatedBusMarker } from '@/components/map/AnimatedBusMarker';
import { BaseMap, FitBounds, FollowPosition, MapRef } from '@/components/map/BaseMap';
import { MapButton } from '@/components/map/MapOverlay';
import { WaypointMarkers } from '@/components/map/RouteLayers';
import { TripTimeline } from '@/components/trip/TripTimeline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { useConfig } from '@/contexts/ConfigContext';
import { useBusTracking } from '@/hooks/useBusTracking';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/api';
import { TONE_STYLES, arrivalAt, childStopId, deriveChildStatus } from '@/lib/childStatus';
import { DIRECTION_LABEL } from '@/lib/labels';
import type { Direction, LiveUpdate, ParentChild, ParentOverview } from '@/lib/types';
import { cn, firstName, formatDistance, formatTime, timeAgo } from '@/lib/utils';

export const PARENT_OVERVIEW_KEY = ['parent', 'overview'] as const;
const CHILD_KEY = 'sbc.child';

export default function ParentHomePage() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: PARENT_OVERVIEW_KEY,
    queryFn: () => api.get<ParentOverview>('/parent/overview'),
    refetchInterval: 30000,
  });
  // An explicit choice wins; otherwise open on the child whose bus is on the road (then the last child viewed).
  const [selected, setSelected] = useState<string | null>(null);
  const children = query.data?.children ?? [];
  const stored = localStorage.getItem(CHILD_KEY);
  const child =
    children.find((c) => c.student.id === selected) ??
    children.find((c) => c.student.id === stored && c.activeTrip) ??
    children.find((c) => c.activeTrip) ??
    children.find((c) => c.student.id === stored) ??
    children[0] ??
    null;

  const select = (id: string) => {
    setSelected(id);
    localStorage.setItem(CHILD_KEY, id);
  };

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey: PARENT_OVERVIEW_KEY }), [queryClient]);

  if (query.isLoading) return <ParentSkeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} className="min-h-[60vh]" />;
  if (!child) {
    return (
      <EmptyState
        className="min-h-[70vh]"
        icon="🧒"
        title="No children linked yet"
        description="Your account is not linked to a student yet. Please contact the school administration."
      />
    );
  }
  return <ChildTracker key={child.student.id} child={child} siblings={children} onSelect={select} onRefresh={refresh} />;
}

function ChildTracker({
  child,
  siblings,
  onSelect,
  onRefresh,
}: {
  child: ParentChild;
  siblings: ParentChild[];
  onSelect: (id: string) => void;
  onRefresh: () => void;
}) {
  const config = useConfig();
  const now = useNow(1000);
  const [map, setMap] = useState<L.Map | null>(null);
  const [follow, setFollow] = useState(true);

  const trip = child.activeTrip;
  const { live: rawLive, busStatus } = useBusTracking(child.bus?.id, trip?.snapshot ?? null, {
    onTripUpdate: onRefresh,
    onStudentStatus: onRefresh,
    onRouteUpdate: onRefresh,
  });
  const live: LiveUpdate | null = rawLive && (!trip || rawLive.tripId === trip.id) ? rawLive : null;

  const plan = child.plan;
  const direction = trip?.direction ?? plan?.direction ?? 'morning';
  const stopId = childStopId(child, direction);
  const stop = child.route?.stops.find((s) => s.id === stopId) ?? null;

  const position = live?.location ?? (trip ? trip.lastLocation ?? child.bus?.currentLocation ?? null : null);
  const lastTs = position?.timestamp ? new Date(position.timestamp).getTime() : null;
  const stale = Boolean(trip && lastTs && now - lastTs > config.gps.staleAfterSec * 1000);
  const offline = Boolean(trip && (busStatus === 'offline' || stale));
  const noFixYet = Boolean(trip && !position);
  const markerState = offline ? 'offline' : (live?.location.speed ?? 0) > 2 && busStatus !== 'stopped' ? 'moving' : 'idle';

  const status = deriveChildStatus(child, live, now, config.gps.approachMinutes);
  const tone = TONE_STYLES[status.tone];
  const reachedKeys = useMemo(() => new Set(live?.progress.waypoints.filter((w) => w.reached).map((w) => w.key) ?? []), [live]);

  // What the ETA card counts down to
  const s = child.tripStatus;
  const targetKey = !trip
    ? null
    : direction === 'morning'
      ? s?.pickupStatus === 'picked_up'
        ? s.dropoffStatus === 'dropped_off'
          ? null
          : 'school'
        : s?.pickupStatus === 'absent'
          ? null
          : stopId
      : s?.pickupStatus === 'picked_up' && s.dropoffStatus !== 'dropped_off'
        ? stopId
        : null;
  const targetWp = live?.progress.waypoints.find((w) => w.key === targetKey) ?? null;
  const eta = arrivalAt(live, targetWp);
  const etaMin = eta ? Math.max(0, Math.round((eta.getTime() - now) / 60000)) : null;
  const delay = Math.max(live?.progress.delayMinutes ?? 0, live?.progress.reportedDelayMinutes ?? 0);

  const fitPoints = useMemo<[number, number][]>(() => {
    if (!plan) return [];
    return [...plan.path, ...(stop ? [[stop.lat, stop.lng] as [number, number]] : [])];
  }, [plan, stop]);

  const fitRoute = () => {
    setFollow(false);
    if (map && fitPoints.length) map.fitBounds(fitPoints, { padding: [48, 48], maxZoom: 16 });
  };
  const centerStop = () => {
    setFollow(false);
    if (map && stop) map.setView([stop.lat, stop.lng], 17, { animate: true });
  };
  const followBus = () => {
    setFollow(true);
    if (map && position) map.setView([position.lat, position.lng], Math.max(map.getZoom(), 15), { animate: true });
  };

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-4rem)] lg:flex-row">
      {/* ── Map ─────────────────────────────────────────────── */}
      <div className="relative h-[50dvh] min-h-[320px] shrink-0 lg:h-auto lg:flex-1">
        <BaseMap center={stop ? [stop.lat, stop.lng] : undefined} zoom={14}>
          {plan && <WaypointMarkers plan={plan} reachedKeys={reachedKeys} highlightStopIds={stopId ? [stopId] : []} color={child.route?.color} />}
          {position && child.bus && (
            <AnimatedBusMarker
              position={position}
              heading={position.heading}
              state={markerState}
              label={child.bus.registrationNumber}
              demo={trip?.mode === 'demo'}
            />
          )}
          <FitBounds points={fitPoints} fitKey={`${child.student.id}:${direction}`} />
          <FollowPosition position={position} enabled={follow && Boolean(trip)} onUserMove={() => setFollow(false)} />
          <MapRef onReady={setMap} />
        </BaseMap>

        {/* Overlays */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-[500] flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {trip ? (
              <>
                <span className="pointer-events-auto rounded-xl bg-card/95 px-1 py-1 shadow-soft backdrop-blur">
                  <ModeBadge mode={trip.mode} />
                </span>
                <span className="rounded-xl bg-card/95 px-3 py-1.5 text-xs font-semibold shadow-soft backdrop-blur">
                  <Clock className="mr-1 inline size-3.5 -translate-y-px" />
                  {lastTs ? `Updated ${timeAgo(lastTs, now)}` : 'Waiting for GPS…'}
                </span>
              </>
            ) : (
              <span className="rounded-xl bg-card/95 px-3 py-1.5 text-xs font-semibold text-muted-foreground shadow-soft backdrop-blur">
                No trip in progress · showing the {direction} route
              </span>
            )}
          </div>
          {trip?.mode === 'demo' && (
            <div className="w-fit rounded-xl bg-violet-600/95 px-3 py-1.5 text-xs font-semibold text-white shadow-soft">
              Demonstration: simulated bus movement, not a real GPS position.
            </div>
          )}
          {offline && (
            <div role="alert" className="flex w-fit items-center gap-2 rounded-xl bg-red-600/95 px-3 py-2 text-sm font-semibold text-white shadow-soft">
              <SignalZero className="size-4" />
              No GPS update from the bus{lastTs ? ` · last position ${timeAgo(lastTs, now)}` : ''}. Tracking resumes automatically.
            </div>
          )}
          {noFixYet && !offline && (
            <div className="w-fit rounded-xl bg-amber-500/95 px-3 py-2 text-sm font-semibold text-navy shadow-soft">Waiting for the bus's first GPS position…</div>
          )}
        </div>
        <div className="pointer-events-none absolute right-3 bottom-28 z-[500] flex flex-col items-end gap-2 lg:bottom-32">
          {trip && position && (
            <MapButton label="Follow the bus" onClick={followBus} active={follow}>
              <Navigation /> <span className="hidden sm:inline">Follow bus</span>
            </MapButton>
          )}
          {stop && (
            <MapButton label="Show my stop" onClick={centerStop}>
              <MapPin /> <span className="hidden sm:inline">My stop</span>
            </MapButton>
          )}
          <MapButton label="Show the whole route" onClick={fitRoute}>
            <Maximize2 /> <span className="hidden sm:inline">Whole route</span>
          </MapButton>
        </div>
      </div>

      {/* ── Side panel ───────────────────────────────────────── */}
      <aside className="thin-scroll w-full space-y-4 p-4 lg:w-[420px] lg:overflow-y-auto lg:border-l lg:bg-card/40 lg:p-5">
        {siblings.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Your children">
            {siblings.map((c) => {
              const active = c.student.id === child.student.id;
              return (
                <button
                  key={c.student.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelect(c.student.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold transition',
                    active ? 'border-sky bg-sky/10 text-foreground' : 'bg-card text-muted-foreground hover:bg-accent',
                  )}
                >
                  <UserAvatar name={c.student.fullName} src={c.student.photo} emoji="🧒" className="size-7" />
                  {firstName(c.student.fullName)}
                  {c.activeTrip && <span className="size-2 animate-pulse rounded-full bg-green-500" aria-label="trip in progress" />}
                </button>
              );
            })}
          </div>
        )}

        {/* Child + status */}
        <Card className="overflow-hidden">
          <div className="flex items-center gap-3 p-4">
            <UserAvatar name={child.student.fullName} src={child.student.photo} emoji="🧒" className="size-12" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg leading-tight font-bold">{child.student.fullName}</p>
              <p className="truncate text-sm text-muted-foreground">
                {child.student.grade || 'Student'}
                {child.route && (
                  <>
                    {' · '}
                    <span className="inline-flex items-center gap-1">
                      <span className="size-2 rounded-full" style={{ background: child.route.color }} />
                      {child.route.name}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className={cn('mx-4 mb-4 rounded-2xl p-4 ring-1', tone.card)} aria-live="polite">
            <div className="flex items-start gap-3">
              <span className="text-2xl leading-none" aria-hidden>
                {status.emoji}
              </span>
              <div className="min-w-0">
                <p className="text-lg leading-tight font-extrabold">{status.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{status.detail}</p>
              </div>
            </div>
            {trip && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge variant="secondary">{DIRECTION_LABEL[trip.direction]} trip</Badge>
                {delay >= 3 && (
                  <Badge variant="warning">
                    <AlertTriangle /> ~{delay} min late{trip.delayReason ? ` · ${trip.delayReason}` : ''}
                  </Badge>
                )}
                {live?.offRoute && <Badge variant="warning">Bus is off its usual route</Badge>}
              </div>
            )}
          </div>
        </Card>

        {/* Live metrics */}
        {trip && (
          <div className="grid grid-cols-3 gap-3">
            <Metric
              icon={<Clock />}
              label={targetKey === 'school' ? 'At school' : 'At your stop'}
              value={eta ? formatTime(eta) : '—'}
              sub={etaMin == null ? (targetWp?.reached ? 'Arrived' : ' ') : etaMin === 0 ? 'Arriving now' : `in ${etaMin} min`}
            />
            <Metric icon={<RouteIcon />} label="Distance" value={targetWp ? formatDistance(targetWp.distance) : '—'} sub={targetKey === 'school' ? 'to school' : 'to your stop'} />
            <Metric icon={<Gauge />} label="Speed" value={live ? `${Math.round(live.location.speed ?? 0)}` : '—'} sub="km/h" />
          </div>
        )}

        {/* Timeline */}
        {plan && (
          <Card>
            <CardHeader className="flex-row items-center justify-between pb-2">
              <CardTitle>{trip ? 'Trip progress' : `${DIRECTION_LABEL[direction]} route`}</CardTitle>
              {live && <span className="text-xs font-semibold text-muted-foreground">{live.progress.percent}% done</span>}
            </CardHeader>
            <CardContent>
              <TripTimeline plan={plan} live={live} highlightStopId={stopId} now={now} />
            </CardContent>
          </Card>
        )}

        {/* Driver & bus */}
        {child.bus && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Bus & driver</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="grid size-11 place-items-center rounded-xl text-xl" style={{ background: `${child.bus.color}33` }}>
                  🚌
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{child.bus.registrationNumber}</p>
                  <p className="truncate text-sm text-muted-foreground">{[child.bus.name, child.bus.model].filter(Boolean).join(' · ')}</p>
                </div>
              </div>
              {child.driver ? (
                <div className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3">
                  <UserAvatar name={child.driver.fullName} src={child.driver.profileImage} className="size-11" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{child.driver.fullName}</p>
                    <p className="text-xs text-muted-foreground">Bus driver</p>
                  </div>
                  {child.driver.phone && (
                    <Button asChild variant="success" size="sm">
                      <a href={`tel:${child.driver.phone.replace(/\s+/g, '')}`}>
                        <Phone /> Call
                      </a>
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No driver assigned at the moment.</p>
              )}
            </CardContent>
          </Card>
        )}

        {/* Today */}
        <TodayCard child={child} />
      </aside>
    </div>
  );
}

function Metric({ icon, label, value, sub }: { icon: ReactNode; label: string; value: string; sub: string }) {
  return (
    <Card className="p-3">
      <p className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground [&_svg]:size-3.5">
        {icon} {label}
      </p>
      <p className="mt-1 text-xl leading-tight font-extrabold">{value}</p>
      <p className="text-[11px] text-muted-foreground">{sub}</p>
    </Card>
  );
}

function TodayCard({ child }: { child: ParentChild }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<Direction | null>(null);
  const name = firstName(child.student.fullName);
  const ride = useMutation({
    mutationFn: ({ direction, absent }: { direction: Direction; absent: boolean }) =>
      api.post(`/parent/children/${child.student.id}/ride`, { direction, absent }),
    onSuccess: (_d, { direction, absent }) => {
      toast.success(absent ? `The driver knows ${name} is not riding this ${direction}.` : `The driver knows ${name} is riding this ${direction}.`);
      queryClient.invalidateQueries({ queryKey: PARENT_OVERVIEW_KEY });
    },
  });
  const late = useMutation({
    mutationFn: (minutes: number) => api.post(`/parent/children/${child.student.id}/late`, { minutes }),
    onSuccess: (_d, minutes) => {
      toast.success(`The driver knows ${name} is about ${minutes} minutes late.`);
      queryClient.invalidateQueries({ queryKey: PARENT_OVERVIEW_KEY });
    },
  });
  if (!child.today.length) return null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Today</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {child.today.map((t) => {
          const st = t.studentStatus;
          const day = child.rideToday?.[t.direction];
          return (
            <div key={t.id} className="flex items-start gap-3 rounded-xl border p-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-base">{t.direction === 'morning' ? '🌅' : '🌇'}</span>
              <div className="min-w-0 flex-1 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{DIRECTION_LABEL[t.direction]} trip</p>
                  {t.mode === 'demo' && t.status !== 'scheduled' && <ModeBadge mode="demo" />}
                  {day?.absent && <Badge variant="danger">Not riding today</Badge>}
                </div>
                {t.status === 'scheduled' && <p className="text-muted-foreground">Not started yet</p>}
                {t.status === 'cancelled' && <p className="text-muted-foreground">Cancelled</p>}
                {(t.status === 'in_progress' || t.status === 'completed') && (
                  <ul className="mt-1 space-y-0.5 text-muted-foreground">
                    {!st && <li>{t.status === 'in_progress' ? 'In progress' : 'Completed'}</li>}
                    {st?.pickupStatus === 'absent' && <li>🔴 Marked absent</li>}
                    {st?.pickupTime && <li>🔵 Boarded at {formatTime(st.pickupTime)}</li>}
                    {st?.dropoffTime && <li>🟣 Dropped off at {formatTime(st.dropoffTime)}</li>}
                    {st && st.pickupStatus === 'waiting' && t.status === 'in_progress' && <li>⚪ Waiting for pick-up</li>}
                  </ul>
                )}
                {/* Morning: "my child is a few minutes late, please wait" (once, before the pick-up). */}
                {t.direction === 'morning' && day && !day.absent && day.lateMinutes > 0 && (
                  <p className="mt-1 font-semibold text-amber-700 dark:text-amber-300">⏱️ The driver knows {name} is about {day.lateMinutes} min late</p>
                )}
                {t.direction === 'morning' &&
                  day &&
                  !day.absent &&
                  day.lateMinutes === 0 &&
                  (t.status === 'scheduled' || (t.status === 'in_progress' && st?.pickupStatus === 'waiting')) && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-muted-foreground">⏱️ Running late?</span>
                      {[2, 5, 10].map((m) => (
                        <Button key={m} size="sm" variant="outline" disabled={late.isPending} onClick={() => late.mutate(m)}>
                          {m} min
                        </Button>
                      ))}
                    </div>
                  )}
                {day?.canChange && (
                  <div className="mt-2">
                    {day.absent ? (
                      <Button size="sm" variant="outline" loading={ride.isPending} onClick={() => ride.mutate({ direction: t.direction, absent: false })}>
                        {name} rides after all
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => setConfirming(t.direction)}>
                        🚫 Not riding today
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </CardContent>
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={`${name} is not taking the ${confirming ?? ''} bus today?`}
        description="The driver is told right away and does not stop for your child. You can change your mind until the trip starts."
        confirmLabel="Not riding today"
        destructive
        onConfirm={() => ride.mutateAsync({ direction: confirming!, absent: true })}
      />
    </Card>
  );
}

function ParentSkeleton() {
  return (
    <div className="flex flex-col lg:h-[calc(100dvh-4rem)] lg:flex-row">
      <Skeleton className="h-[50dvh] rounded-none lg:h-auto lg:flex-1" />
      <div className="w-full space-y-4 p-4 lg:w-[420px]">
        <Skeleton className="h-40" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}


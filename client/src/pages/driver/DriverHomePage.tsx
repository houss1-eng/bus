import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Clock, Flag, Lock, MapPin, Play, ShieldAlert, Timer, Unlock, Users } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { ModeBadge, TripStatusBadge } from '@/components/common/StatusBadges';
import { Page } from '@/components/layout/AppShell';
import { useNotifications } from '@/contexts/NotificationsContext';
import { AnimatedBusMarker } from '@/components/map/AnimatedBusMarker';
import { BaseMap, FitBounds, FollowPosition } from '@/components/map/BaseMap';
import { WaypointMarkers } from '@/components/map/RouteLayers';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ProgressBar, Skeleton } from '@/components/ui/misc';
import { useUser } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useBusTracking } from '@/hooks/useBusTracking';
import { useDriverGps } from '@/hooks/useDriverGps';
import { useNow } from '@/hooks/useNow';
import { useWakeLock } from '@/hooks/useWakeLock';
import { api, qs } from '@/lib/api';
import { haversine } from '@/lib/geo';
import { DIRECTION_LABEL } from '@/lib/labels';
import type { Direction, DriverOverview, DriverStudent, Plan, StudentAction, Trip, TripMode, Waypoint } from '@/lib/types';
import { cn, firstName, formatDistance, formatDuration, formatTime } from '@/lib/utils';
import { DelayDialog, GpsPill, StartTripDialog, StudentRow, applyAction, studentAction } from './driverParts';

export const DRIVER_OVERVIEW_KEY = ['driver', 'overview'] as const;

/** The phone's position, or null after 6 s or when location is off (the first GPS fix is used then). */
function currentPosition(): Promise<{ lat: number; lng: number } | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(pos.coords.accuracy <= 200 ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 },
    );
  });
}

export default function DriverHomePage() {
  const query = useQuery({
    queryKey: DRIVER_OVERVIEW_KEY,
    queryFn: () => api.get<DriverOverview>('/driver/overview'),
    refetchInterval: 60000,
  });

  if (query.isLoading) {
    return (
      <Page className="max-w-3xl space-y-4">
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
        <Skeleton className="h-40" />
      </Page>
    );
  }
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} className="min-h-[60vh]" />;
  const data = query.data!;
  if (!data.bus) {
    return (
      <EmptyState
        className="min-h-[70vh]"
        icon="🚌"
        title="No bus assigned yet"
        description="The school administration has not assigned a bus to you. You'll be notified when it's done."
      />
    );
  }
  if (!data.activeTrip) return <DriverReady data={data} />;
  return <ActiveTrip key={data.activeTrip.id} data={data} />;
}

// ─────────────────────────────────────────────────────────────────────────
// Before the trip
// ─────────────────────────────────────────────────────────────────────────
function DriverReady({ data }: { data: DriverOverview }) {
  const user = useUser();
  const config = useConfig();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const bus = data.bus!;
  const route = data.route;
  const refresh = () => queryClient.invalidateQueries({ queryKey: DRIVER_OVERVIEW_KEY });
  useBusTracking(bus.id, null, { onTripUpdate: refresh, onRouteUpdate: refresh });
  const { unreadCount } = useNotifications();
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: DRIVER_OVERVIEW_KEY });
  }, [unreadCount, queryClient]);

  const nextScheduled = data.todayTrips.find((t) => t.status === 'scheduled');
  const defaultDirection: Direction = nextScheduled?.direction ?? (new Date().getHours() < 12 ? 'morning' : 'afternoon');
  // One morning and one afternoon trip a day: a direction already done can't be started again.
  const done = new Set(data.todayTrips.filter((t) => t.status === 'completed' && t.mode === 'live').map((t) => t.direction));
  const absentNow = new Set(data.absentToday?.[defaultDirection] ?? []);

  // Today's fastest circuit from where the phone is (morning), without the stops of absent children.
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (defaultDirection === 'morning') currentPosition().then(setHere);
  }, [defaultDirection]);
  const preview = useQuery({
    queryKey: ['driver', 'preview', defaultDirection, here?.lat, here?.lng, data.absentToday?.[defaultDirection]?.join(',')],
    queryFn: () => api.get<{ plan: Plan | null }>(`/driver/preview${qs({ direction: defaultDirection, lat: here!.lat, lng: here!.lng })}`),
    enabled: Boolean(here && route),
  });
  const plan = preview.data?.plan ?? data.plans?.[defaultDirection] ?? null;

  const start = useMutation({
    mutationFn: async (opts: { direction: Direction; mode: TripMode; multiplier: number }) => {
      // Routes have no depot: a live morning trip starts where the phone is.
      const start = opts.mode === 'live' && opts.direction === 'morning' ? await currentPosition() : null;
      return api.post<{ trip: Trip }>('/driver/trips/start', { ...opts, ...(start ? { start } : {}) });
    },
    onSuccess: ({ trip }) => {
      setOpen(false);
      toast.success(`${DIRECTION_LABEL[trip.direction]} trip started — parents have been notified.`);
      refresh();
    },
  });

  const byStop = useMemo(() => {
    const map = new Map<string, DriverStudent[]>();
    for (const s of data.students) {
      const key = s.pickupStopId ?? 'none';
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return map;
  }, [data.students]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <Page className="max-w-5xl">
      <div className="mb-6">
        <p className="text-sm font-medium text-muted-foreground">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 className="text-2xl font-extrabold tracking-tight">
          {greeting}, {firstName(user.fullName)} 👋
        </h1>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="flex items-center gap-4 bg-navy p-5 text-white">
              <div className="grid size-14 place-items-center rounded-2xl bg-sun text-3xl">🚌</div>
              <div className="min-w-0">
                <p className="text-xl font-extrabold">{bus.registrationNumber}</p>
                <p className="truncate text-sm text-white/70">{[bus.name, bus.model].filter(Boolean).join(' · ')}</p>
              </div>
            </div>
            <CardContent className="grid grid-cols-3 divide-x p-0">
              <Fact label="Route" value={route?.code || route?.name || '—'} />
              <Fact label="Students" value={String(data.students.length)} />
              <Fact label="Stops" value={String(route?.stops.length ?? 0)} />
            </CardContent>
          </Card>

          {route ? (
            <Button variant="sun" size="xl" className="h-20 w-full text-xl shadow-lift" onClick={() => setOpen(true)}>
              <Play className="size-7 fill-current" /> START TRIP
            </Button>
          ) : (
            <Card className="p-5 text-sm text-muted-foreground">Your bus has no route yet. The administration will assign one.</Card>
          )}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle>Today's trips</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.todayTrips.length === 0 && <p className="text-sm text-muted-foreground">No trips scheduled today.</p>}
              {data.todayTrips.map((t) => (
                <div key={t.id} className="flex items-center gap-3 rounded-xl border p-3">
                  <span className="text-xl">{t.direction === 'morning' ? '🌅' : '🌇'}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{DIRECTION_LABEL[t.direction]} trip</p>
                    <p className="text-xs text-muted-foreground">
                      Departure {t.scheduledStart}
                      {t.endTime ? ` · finished ${formatTime(t.endTime)}` : ''}
                    </p>
                  </div>
                  {t.mode === 'demo' && t.status !== 'scheduled' && <ModeBadge mode="demo" />}
                  <TripStatusBadge status={t.status} />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5">
          {plan && route && (
            <Card className="overflow-hidden">
              <div className="h-72">
                <BaseMap>
                  <WaypointMarkers plan={plan} color={route.color} />
                  <FitBounds points={plan.path} fitKey={`${route.id}:${defaultDirection}`} padding={30} />
                </BaseMap>
              </div>
              <div className="flex items-center justify-between gap-2 p-4 text-sm">
                <span className="font-semibold">
                  {route.name}
                  {preview.data?.plan && <span className="block text-xs font-normal text-muted-foreground">Fastest circuit from where you are</span>}
                </span>
                <span className="text-muted-foreground">
                  {formatDistance(route.distance)} · ~{route.estimatedDuration} min
                </span>
              </div>
            </Card>
          )}
          {route && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>Students by stop</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {route.stops.map((stop, i) => (
                  <div key={stop.id}>
                    <p className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
                      <span className="grid size-6 place-items-center rounded-full bg-sky/15 text-xs font-bold text-sky">{i + 1}</span>
                      {stop.name}
                      {stop.address && <span className="truncate text-xs font-normal text-muted-foreground">· {stop.address}</span>}
                      <span className="ml-auto text-xs font-medium text-muted-foreground">{stop.pickupTime}</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5 pl-8">
                      {(byStop.get(stop.id) ?? []).map((s) =>
                        absentNow.has(s.id) ? (
                          <Badge key={s.id} variant="danger" title="The parents said this child is not riding today">
                            <span className="line-through">{s.fullName}</span> · not riding
                          </Badge>
                        ) : (
                          <Badge key={s.id} variant={data.lateToday?.[s.id] && defaultDirection === 'morning' ? 'warning' : 'secondary'}>
                            {s.fullName}
                            {data.lateToday?.[s.id] && defaultDirection === 'morning' && ` · ⏱️ ${data.lateToday[s.id].minutes} min late`}
                          </Badge>
                        ),
                      )}
                      {!byStop.get(stop.id)?.length && <span className="text-xs text-muted-foreground">No students</span>}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <StartTripDialog
        open={open}
        onOpenChange={setOpen}
        defaultDirection={defaultDirection}
        done={done}
        demoAvailable={config.demoMode}
        onStart={(o) => start.mutate(o)}
        loading={start.isPending}
      />
    </Page>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-4 text-center">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-lg font-bold">{value}</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// During the trip
// ─────────────────────────────────────────────────────────────────────────

/** Moving above 10 km/h; stationary after 3 s below 4 km/h. */
function useMoving(speed: number) {
  const [moving, setMoving] = useState(false);
  const belowSince = useRef<number | null>(null);
  useEffect(() => {
    if (speed >= 10) {
      belowSince.current = null;
      setMoving(true);
      return;
    }
    if (speed < 4) {
      belowSince.current ??= Date.now();
      const t = setTimeout(() => setMoving(false), Math.max(0, 3000 - (Date.now() - belowSince.current)));
      return () => clearTimeout(t);
    }
  }, [speed]);
  return moving;
}

interface Group {
  wp: Waypoint;
  students: DriverStudent[];
}

function ActiveTrip({ data }: { data: DriverOverview }) {
  const trip = data.activeTrip!;
  const bus = data.bus!;
  const route = data.route;
  const plan = data.plans?.[trip.direction] ?? null;
  const queryClient = useQueryClient();
  const now = useNow(1000);
  const [attendant, setAttendant] = useState(false);
  const [delayOpen, setDelayOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: DRIVER_OVERVIEW_KEY });
  // "Not riding" and "running late" from parents arrive as notifications: reload the list.
  const { unreadCount } = useNotifications();
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: DRIVER_OVERVIEW_KEY });
  }, [unreadCount, queryClient]);
  const { live } = useBusTracking(bus.id, trip.snapshot, {
    onTripUpdate: (t) => {
      if (t.id === trip.id && t.status !== 'in_progress') toast.success('Trip completed. Well done! 👏');
      refresh();
    },
    onStudentStatus: refresh,
    onRouteUpdate: refresh,
  });
  const gps = useDriverGps(trip.id, trip.mode === 'live');
  const wake = useWakeLock(true);

  const speed = trip.mode === 'live' ? gps.position?.speedKmh ?? live?.location.speed ?? 0 : live?.location.speed ?? 0;
  const moving = useMoving(speed);
  const locked = moving && !attendant;

  const position = live?.location ?? (gps.position ? { lat: gps.position.lat, lng: gps.position.lng, heading: gps.position.heading } : null);
  const progress = live?.progress ?? null;

  const statusById = useMemo(() => new Map(data.statuses.map((s) => [s.studentId, s])), [data.statuses]);
  const studentsById = useMemo(() => new Map(data.students.map((s) => [s.id, s])), [data.students]);
  const tripStudents = useMemo(
    () => data.statuses.map((s) => studentsById.get(s.studentId)).filter(Boolean) as DriverStudent[],
    [data.statuses, studentsById],
  );

  const counts = useMemo(() => {
    let onBoard = 0;
    let waiting = 0;
    let absent = 0;
    let dropped = 0;
    for (const s of data.statuses) {
      const a = studentAction(s);
      if (a === 'picked_up') onBoard++;
      else if (a === 'waiting') waiting++;
      else if (a === 'absent') absent++;
      else dropped++;
    }
    return { onBoard, waiting, absent, dropped, total: data.statuses.length };
  }, [data.statuses]);

  // Groups of students per waypoint, in trip order
  const groups = useMemo<Group[]>(() => {
    if (!plan) return [];
    return plan.waypoints
      .filter((wp) => wp.type === 'stop' || wp.type === 'school')
      .map((wp) => {
        let students: DriverStudent[];
        if (wp.type === 'school') {
          students =
            trip.direction === 'afternoon'
              ? tripStudents
              : tripStudents.filter((s) => {
                  const a = studentAction(statusById.get(s.id));
                  return a === 'picked_up' || a === 'dropped_off';
                });
        } else {
          students = tripStudents.filter((s) => statusById.get(s.id)?.stopId === wp.stopId);
        }
        return { wp, students };
      });
  }, [plan, tripStudents, statusById, trip.direction]);
  const unassigned = tripStudents.filter((s) => !statusById.get(s.id)?.stopId);

  // Which waypoint the driver is at (dwelling) or heading to
  const reached = useMemo(() => new Set(progress?.waypoints.filter((w) => w.reached).map((w) => w.key) ?? (plan ? [plan.waypoints[0].key] : [])), [progress, plan]);
  const focusKey = useMemo(() => {
    if (!plan) return null;
    const last = [...plan.waypoints].reverse().find((w) => reached.has(w.key) && w.type !== 'start' && w.type !== 'end');
    if (last && position && haversine(position, last) < 120) return last.key;
    return progress?.nextWaypointKey ?? plan.waypoints[1]?.key ?? null;
  }, [plan, reached, position, progress]);
  const focusWp = plan?.waypoints.find((w) => w.key === focusKey) ?? null;
  const focusProgress = progress?.waypoints.find((w) => w.key === focusKey);
  const atFocus = Boolean(focusWp && reached.has(focusWp.key));
  const finished = Boolean(plan && reached.has(plan.waypoints[plan.waypoints.length - 1].key));
  const nextEta = focusProgress && !focusProgress.reached && live ? new Date(new Date(live.location.timestamp).getTime() + focusProgress.etaSec * 1000) : null;

  // ── Mutations ─────────────────────────────────────────────────────
  const setStatus = useMutation({
    mutationFn: ({ studentId, action }: { studentId: string; action: StudentAction }) =>
      api.patch(`/driver/trips/${trip.id}/students/${studentId}`, { status: action }),
    onMutate: async ({ studentId, action }) => {
      await queryClient.cancelQueries({ queryKey: DRIVER_OVERVIEW_KEY });
      const prev = queryClient.getQueryData<DriverOverview>(DRIVER_OVERVIEW_KEY);
      queryClient.setQueryData<DriverOverview>(DRIVER_OVERVIEW_KEY, (old) =>
        old ? { ...old, statuses: old.statuses.map((s) => (s.studentId === studentId ? applyAction(s, action) : s)) } : old,
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && queryClient.setQueryData(DRIVER_OVERVIEW_KEY, ctx.prev),
    onSettled: refresh,
  });
  const dropAll = useMutation({
    mutationFn: () => api.post<{ updated: number }>(`/driver/trips/${trip.id}/students/drop-all`, {}),
    onSuccess: (r) => {
      toast.success(`${r.updated} student${r.updated === 1 ? '' : 's'} dropped off — parents notified.`);
      refresh();
    },
  });
  const delay = useMutation({
    mutationFn: ({ minutes, reason }: { minutes: number; reason: string }) => api.post(`/driver/trips/${trip.id}/delay`, { minutes, reason }),
    onSuccess: () => {
      setDelayOpen(false);
      toast.success('Delay reported — parents have the new arrival time.');
    },
  });
  const endTrip = useMutation({
    mutationFn: () => api.post(`/driver/trips/${trip.id}/end`),
    onSuccess: () => {
      toast.success('Trip completed. Well done! 👏');
      refresh();
    },
  });

  const elapsed = trip.startTime ? (now - new Date(trip.startTime).getTime()) / 1000 : 0;
  const onAction = (studentId: string) => (action: StudentAction) => setStatus.mutate({ studentId, action });

  const gpsProblem =
    trip.mode === 'live'
      ? gps.status === 'denied'
        ? 'Location access is blocked. Allow location for this site in your browser settings — parents cannot see the bus.'
        : gps.status === 'insecure'
          ? 'Live GPS needs a secure connection. Open the app with https:// (or on localhost).'
          : gps.status === 'unsupported' || gps.status === 'unavailable'
            ? 'This device cannot provide a GPS position right now.'
            : gps.sendError
              ? `Position not sent: ${gps.sendError}`
              : null
      : null;

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-4rem)] lg:flex-row">
      {/* Map */}
      <div className="relative h-[38dvh] min-h-[260px] shrink-0 lg:h-auto lg:flex-1">
        <BaseMap>
          {plan && <WaypointMarkers plan={plan} reachedKeys={reached} color={route?.color} />}
          {position && <AnimatedBusMarker position={position} heading={position.heading} state={moving ? 'moving' : 'idle'} label={bus.registrationNumber} demo={trip.mode === 'demo'} />}
          {plan && <FitBounds points={plan.path} fitKey={trip.id} />}
          <FollowPosition position={position} enabled />
        </BaseMap>
        <div className="pointer-events-none absolute inset-x-3 top-3 z-[500] flex flex-wrap items-center gap-2">
          <GpsPill mode={trip.mode} status={gps.status} lastSentAt={gps.lastSentAt} accuracy={gps.position?.accuracy ?? null} now={now} error={gps.sendError} />
          <span className="rounded-full bg-card/95 px-3 py-1 text-xs font-bold shadow-soft">
            <Timer className="mr-1 inline size-3.5 -translate-y-px" />
            {formatDuration(elapsed)}
          </span>
          {wake.locked && <span className="rounded-full bg-card/95 px-3 py-1 text-xs font-semibold text-muted-foreground shadow-soft">Screen stays on</span>}
        </div>
      </div>

      {/* Panel */}
      <div className="thin-scroll w-full space-y-4 p-4 lg:w-[460px] lg:overflow-y-auto lg:border-l lg:p-5">
        {gpsProblem && (
          <div role="alert" className="flex gap-3 rounded-2xl bg-red-600 p-4 text-sm font-semibold text-white">
            <ShieldAlert className="size-5 shrink-0" /> {gpsProblem}
          </div>
        )}

        {/* Next stop – large & glanceable */}
        <Card className="overflow-hidden">
          <div className={cn('p-5', atFocus ? 'bg-sun text-navy' : 'bg-navy text-white')}>
            <p className="text-xs font-bold tracking-wider uppercase opacity-75">
              {finished ? 'Destination reached' : atFocus ? 'At the stop' : 'Next stop'} · {DIRECTION_LABEL[trip.direction]}
            </p>
            <p className="mt-1 text-2xl leading-tight font-extrabold">{focusWp?.name ?? '—'}</p>
            <div className="mt-3 flex items-end justify-between gap-4">
              <div className="text-sm font-semibold opacity-90">
                {!atFocus && focusProgress ? (
                  <>
                    {formatDistance(focusProgress.distance)} · {nextEta ? formatTime(nextEta) : '—'}
                  </>
                ) : atFocus ? (
                  'Board or drop off the students below'
                ) : (
                  'Waiting for GPS…'
                )}
              </div>
              <div className="text-right">
                <span className="text-4xl leading-none font-black tabular-nums">{Math.round(speed)}</span>
                <span className="ml-1 text-sm font-bold opacity-75">km/h</span>
              </div>
            </div>
          </div>
          <div className="px-5 py-3">
            <ProgressBar value={progress?.percent ?? 0} />
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-muted-foreground">
              <span>🔵 {counts.onBoard} on board</span>
              <span>⚪ {counts.waiting} waiting</span>
              <span>🟣 {counts.dropped} dropped off</span>
              <span>🔴 {counts.absent} absent</span>
            </div>
          </div>
        </Card>

        {/* Driving lock: no interaction needed while the bus moves */}
        {locked ? (
          <Card className="p-6 text-center">
            <Lock className="mx-auto size-9 text-sky" />
            <p className="mt-3 text-xl font-extrabold">Drive safely 🚌</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Controls are hidden while the bus is moving. Tracking and parent notifications are automatic.
            </p>
            <Button variant="ghost" size="sm" className="mt-4 text-muted-foreground" onClick={() => setAttendant(true)}>
              <Unlock /> An attendant is using this phone
            </Button>
          </Card>
        ) : (
          <>
            {attendant && moving && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
                Attendant mode — the driver must not use the phone while driving.
                <Button size="sm" variant="ghost" onClick={() => setAttendant(false)}>
                  <Lock /> Lock
                </Button>
              </div>
            )}

            {groups
              .slice()
              .sort((a, b) => Number(b.wp.key === focusKey) - Number(a.wp.key === focusKey))
              .map(({ wp, students }) => {
                const isFocus = wp.key === focusKey;
                const pendingHere = students.filter((s) => {
                  const a = studentAction(statusById.get(s.id));
                  return wp.type === 'school' ? (trip.direction === 'morning' ? a === 'picked_up' : a === 'waiting') : trip.direction === 'morning' ? a === 'waiting' : a === 'picked_up';
                }).length;
                if (!isFocus && students.length === 0) return null;
                return (
                  <section key={wp.key} className={cn('rounded-2xl border p-3', isFocus ? 'border-sky bg-sky/5' : 'bg-card/50')}>
                    <div className="mb-2 flex items-center gap-2 px-1">
                      <span className="text-lg">{wp.type === 'school' ? '🏫' : '🚏'}</span>
                      <p className="min-w-0 flex-1 truncate font-bold">{wp.name}</p>
                      {reached.has(wp.key) && !isFocus && <Badge variant="muted">Passed</Badge>}
                      {pendingHere > 0 && <Badge variant={isFocus ? 'sun' : 'secondary'}>{pendingHere} to handle</Badge>}
                    </div>
                    {isFocus || pendingHere > 0 ? (
                      <div className="space-y-2">
                        {students.length === 0 && <p className="px-1 text-sm text-muted-foreground">No students at this stop.</p>}
                        {students.map((s) => (
                          <StudentRow
                            key={s.id}
                            student={s}
                            status={statusById.get(s.id)}
                            late={trip.direction === 'morning' ? data.lateToday?.[s.id] : undefined}
                            direction={trip.direction}
                            context={wp.type === 'school' ? 'school' : 'stop'}
                            onAction={onAction(s.id)}
                          />
                        ))}
                        {wp.type === 'school' && trip.direction === 'morning' && counts.onBoard > 0 && (
                          <Button variant="sky" size="lg" className="w-full" onClick={() => dropAll.mutate()} loading={dropAll.isPending}>
                            <Users /> Drop off all {counts.onBoard} at school
                          </Button>
                        )}
                      </div>
                    ) : (
                      <p className="px-1 text-xs text-muted-foreground">
                        {students.length} student{students.length === 1 ? '' : 's'} · all handled
                      </p>
                    )}
                  </section>
                );
              })}

            {unassigned.length > 0 && (
              <section className="rounded-2xl border bg-card/50 p-3">
                <p className="mb-2 px-1 font-bold">Without a stop</p>
                <div className="space-y-2">
                  {unassigned.map((s) => (
                    <StudentRow
                      key={s.id}
                      student={s}
                      status={statusById.get(s.id)}
                      late={trip.direction === 'morning' ? data.lateToday?.[s.id] : undefined}
                      direction={trip.direction}
                      context="stop"
                      onAction={onAction(s.id)}
                    />
                  ))}
                </div>
              </section>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <Button variant="outline" size="lg" onClick={() => setDelayOpen(true)}>
                <Clock /> Report delay
              </Button>
              <Button variant={finished ? 'success' : 'destructive'} size="lg" onClick={() => setEndOpen(true)}>
                <Flag /> End trip
              </Button>
            </div>
          </>
        )}
        <p className="flex items-center justify-center gap-1.5 pb-2 text-center text-xs text-muted-foreground">
          <MapPin className="size-3.5" /> Keep this screen open during the trip so GPS keeps working.
        </p>
      </div>

      <DelayDialog open={delayOpen} onOpenChange={setDelayOpen} loading={delay.isPending} onSubmit={(minutes, reason) => delay.mutate({ minutes, reason })} />
      <ConfirmDialog
        open={endOpen}
        onOpenChange={setEndOpen}
        title="End this trip?"
        description={
          counts.onBoard > 0 ? (
            <span className="flex gap-2 font-medium text-warning">
              <AlertTriangle className="size-4 shrink-0" /> {counts.onBoard} student{counts.onBoard === 1 ? ' is' : 's are'} still marked on board. Make sure every child has left the bus.
            </span>
          ) : (
            'GPS tracking stops and parents are told the trip is complete.'
          )
        }
        confirmLabel="End trip"
        destructive={!finished}
        onConfirm={() => endTrip.mutateAsync()}
      />
    </div>
  );
}


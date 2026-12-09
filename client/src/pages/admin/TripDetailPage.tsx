import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Marker, Polyline } from 'react-leaflet';
import { ArrowLeft, Ban, Clock, FlaskConical, Pause, Play, Radar, Route as RouteIcon, Square, UserCheck, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { TableCard, TableCell, TableRow } from '@/components/admin/TableCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { ErrorState } from '@/components/common/EmptyState';
import { StatCard } from '@/components/common/StatCard';
import { ModeBadge, StudentStatusBadge, TripStatusBadge } from '@/components/common/StatusBadges';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { AnimatedBusMarker } from '@/components/map/AnimatedBusMarker';
import { BaseMap, FitBounds } from '@/components/map/BaseMap';
import { busIcon } from '@/components/map/icons';
import { RoutePath, WaypointMarkers } from '@/components/map/RouteLayers';
import { TripTimeline } from '@/components/trip/TripTimeline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { SimpleSelect } from '@/components/ui/select';
import { useBusTracking } from '@/hooks/useBusTracking';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/api';
import { DIRECTION_LABEL } from '@/lib/labels';
import type { LiveUpdate, Plan, StudentAction, StudentTripStatus, Trip } from '@/lib/types';
import { formatDate, formatDistance, formatDuration, formatTime } from '@/lib/utils';

interface GpsSample {
  lat: number;
  lng: number;
  speed: number | null;
  heading: number | null;
  accuracy: number | null;
  timestamp: string;
}
interface TripDetail {
  trip: Trip & { gpsHistory: GpsSample[]; driver: { id: string; fullName: string; profileImage?: string; phone?: string } | null };
  plan: Plan | null;
  statuses: StudentTripStatus[];
  snapshot: LiveUpdate | null;
}

const END_REASON: Record<string, string> = {
  completed: 'Ended by the driver',
  ended_by_admin: 'Ended by an administrator',
  cancelled: 'Cancelled',
};
const TRACE_COLOR = { live: '#16A34A', demo: '#7C3AED' } as const;
const STATUS_OPTIONS: { value: StudentAction; label: string }[] = [
  { value: 'waiting', label: 'Waiting' },
  { value: 'picked_up', label: 'Picked up' },
  { value: 'absent', label: 'Absent' },
  { value: 'dropped_off', label: 'Dropped off' },
];
const actionOf = (s: StudentTripStatus): StudentAction => (s.dropoffStatus === 'dropped_off' ? 'dropped_off' : s.pickupStatus);

export default function TripDetailPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const now = useNow(1000);
  const key = ['trips', 'detail', id];
  const query = useQuery({ queryKey: key, queryFn: () => api.get<TripDetail>(`/trips/${id}`) });
  const [confirm, setConfirm] = useState<'end' | 'cancel' | null>(null);

  const data = query.data;
  const trip = data?.trip;
  const running = trip?.status === 'in_progress';
  const refetch = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['trips'], exact: false });
  };
  const { live } = useBusTracking(running ? trip?.busId : null, data?.snapshot ?? null, {
    onTripUpdate: (t) => t.id === id && refetch(),
    onStudentStatus: (e) => e.tripId === id && queryClient.invalidateQueries({ queryKey: key }),
  });

  // Positions received live since the page loaded extend the recorded trace.
  const [liveTrail, setLiveTrail] = useState<GpsSample[]>([]);
  useEffect(() => {
    if (!live || live.tripId !== id) return;
    setLiveTrail((cur) =>
      cur.length && cur[cur.length - 1].timestamp >= live.location.timestamp
        ? cur
        : [...cur, { lat: live.location.lat, lng: live.location.lng, speed: live.location.speed ?? null, heading: live.location.heading ?? null, accuracy: null, timestamp: live.location.timestamp }],
    );
  }, [live, id]);
  const trace = useMemo(() => {
    const history = data?.trip.gpsHistory ?? [];
    const last = history[history.length - 1]?.timestamp ?? '';
    return [...history, ...liveTrail.filter((p) => p.timestamp > last)];
  }, [data, liveTrail]);

  const end = useMutation({
    mutationFn: () => api.post(`/trips/${id}/end`),
    onSuccess: () => {
      toast.success('Trip ended. GPS tracking has stopped.');
      refetch();
    },
  });
  const cancel = useMutation({
    mutationFn: () => api.post(`/trips/${id}/cancel`),
    onSuccess: () => {
      toast.success('Trip cancelled');
      refetch();
    },
  });
  const setStatus = useMutation({
    mutationFn: ({ studentId, status }: { studentId: string; status: StudentAction }) => api.patch(`/trips/${id}/students/${studentId}`, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  if (query.error) {
    return (
      <Page>
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </Page>
    );
  }
  if (!data || !trip) {
    return (
      <Page className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-[420px]" />
        <Skeleton className="h-64" />
      </Page>
    );
  }

  const statuses = data.statuses;
  const boarded = statuses.filter((s) => s.pickupStatus === 'picked_up').length;
  const absent = statuses.filter((s) => s.pickupStatus === 'absent').length;
  const dropped = statuses.filter((s) => s.dropoffStatus === 'dropped_off').length;
  const startMs = trip.startTime ? new Date(trip.startTime).getTime() : null;
  const endMs = trip.endTime ? new Date(trip.endTime).getTime() : running ? now : null;
  const duration = startMs && endMs ? (endMs - startMs) / 1000 : null;

  return (
    <Page className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon-sm" className="mt-1" aria-label="Back to trips">
            <Link to="/admin/trips">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-extrabold tracking-tight">
              {trip.route && <span className="size-3 rounded-full" style={{ background: trip.route.color }} />}
              {trip.route?.name ?? 'Deleted route'} · {DIRECTION_LABEL[trip.direction]}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {formatDate(trip.scheduledDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · scheduled {trip.scheduledStart}
              {trip.kind === 'extra' ? ' · extra trip' : ''}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <TripStatusBadge status={trip.status} />
              {trip.status !== 'scheduled' && trip.status !== 'cancelled' && <ModeBadge mode={trip.mode} />}
              {trip.delayMinutes > 0 && (
                <Badge variant="warning">
                  Delay reported: {trip.delayMinutes} min{trip.delayReason ? ` · ${trip.delayReason}` : ''}
                </Badge>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {running && (
            <>
              <Button asChild variant="outline">
                <Link to="/admin/live" state={{ busId: trip.busId }}>
                  <Radar /> Live monitor
                </Link>
              </Button>
              <Button variant="destructive" onClick={() => setConfirm('end')}>
                <Square /> End trip
              </Button>
            </>
          )}
          {trip.status === 'scheduled' && (
            <Button variant="outline" onClick={() => setConfirm('cancel')}>
              <Ban /> Cancel trip
            </Button>
          )}
        </div>
      </div>

      {trip.mode === 'demo' && trip.status !== 'scheduled' && (
        <div className="flex items-center gap-3 rounded-xl border border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-900 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200">
          <FlaskConical className="size-4 shrink-0" />
          This trip used simulated GPS (demo mode). Its positions are not a real bus location.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Duration" value={duration != null ? formatDuration(duration) : '—'} context={trip.startTime ? `${formatTime(trip.startTime)} – ${trip.endTime ? formatTime(trip.endTime) : 'now'}` : 'Not started'} icon={<Clock />} />
        <StatCard label="Distance" value={trip.distanceTravelled ? formatDistance(trip.distanceTravelled) : '—'} context={`${trace.length} GPS points`} icon={<RouteIcon />} />
        <StatCard label="Boarded" value={`${boarded} / ${statuses.length}`} context={dropped ? `${dropped} dropped off` : 'students'} icon={<UserCheck />} iconClassName="bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300" />
        <StatCard label="Absent" value={absent} context={absent ? 'Parents were notified' : 'No absences'} icon={<UserX />} iconClassName="bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <TripMap trip={trip} plan={data.plan} trace={trace} live={running ? live : null} />
        <Card>
          <CardHeader>
            <CardTitle>{running ? 'Progress' : 'Details'}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Bus</dt>
              <dd className="text-right font-semibold">{trip.bus ? `${trip.bus.registrationNumber} · ${trip.bus.name}` : '—'}</dd>
              <dt className="text-muted-foreground">Driver</dt>
              <dd className="flex items-center justify-end gap-2 font-semibold">
                {trip.driver ? (
                  <>
                    <UserAvatar name={trip.driver.fullName} src={trip.driver.profileImage} className="size-6 text-[9px]" />
                    {trip.driver.fullName}
                  </>
                ) : (
                  '—'
                )}
              </dd>
              <dt className="text-muted-foreground">Started</dt>
              <dd className="text-right tabular-nums">{trip.startTime ? formatTime(trip.startTime) : '—'}</dd>
              <dt className="text-muted-foreground">Ended</dt>
              <dd className="text-right tabular-nums">{trip.endTime ? formatTime(trip.endTime) : running ? 'In progress' : '—'}</dd>
              {trip.endReason && (
                <>
                  <dt className="text-muted-foreground">Outcome</dt>
                  <dd className="text-right">{END_REASON[trip.endReason] ?? trip.endReason.replace(/_/g, ' ')}</dd>
                </>
              )}
            </dl>
            {running && data.plan && <TripTimeline plan={data.plan} live={live} now={now} compact />}
          </CardContent>
        </Card>
      </div>

      <TableCard
        columns={['Student', 'Stop', 'Status', 'Picked up', 'Dropped off', ...(running ? [{ label: 'Update', className: 'w-44' }] : [])]}
        isEmpty={statuses.length === 0}
        empty={{ icon: '🧒', title: 'No students on this trip' }}
      >
        {statuses.map((s) => (
          <TableRow key={s.id}>
            <TableCell>
              <div className="flex items-center gap-3">
                <UserAvatar name={s.student?.fullName ?? 'Student'} src={s.student?.photo} emoji="🧒" />
                <div>
                  <p className="font-semibold">{s.student?.fullName ?? 'Deleted student'}</p>
                  <p className="text-xs text-muted-foreground">{s.student?.grade || '—'}</p>
                </div>
              </div>
            </TableCell>
            <TableCell>{s.stop?.name ?? '—'}</TableCell>
            <TableCell>
              <StudentStatusBadge status={actionOf(s)} />
            </TableCell>
            <TableCell className="tabular-nums">{s.pickupTime ? formatTime(s.pickupTime) : '—'}</TableCell>
            <TableCell className="tabular-nums">{s.dropoffTime ? formatTime(s.dropoffTime) : '—'}</TableCell>
            {running && (
              <TableCell>
                <SimpleSelect
                  value={actionOf(s)}
                  onValueChange={(v) => v && v !== actionOf(s) && setStatus.mutate({ studentId: s.studentId, status: v as StudentAction })}
                  options={STATUS_OPTIONS}
                  className="h-8"
                  disabled={setStatus.isPending}
                />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableCard>

      <ConfirmDialog
        open={confirm === 'end'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="End this trip now?"
        description="GPS tracking stops and parents are told the trip is complete. Use this only if the driver cannot end the trip."
        confirmLabel="End trip"
        destructive
        onConfirm={() => end.mutateAsync()}
      />
      <ConfirmDialog
        open={confirm === 'cancel'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Cancel this scheduled trip?"
        description="The driver will not be able to start it."
        confirmLabel="Cancel trip"
        destructive
        onConfirm={() => cancel.mutateAsync()}
      />
    </Page>
  );
}

function TripMap({ trip, plan, trace, live }: { trip: TripDetail['trip']; plan: Plan | null; trace: GpsSample[]; live: LiveUpdate | null }) {
  const [index, setIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const color = TRACE_COLOR[trip.mode];
  const positions = useMemo(() => trace.map((p) => [p.lat, p.lng] as [number, number]), [trace]);
  const replayable = !live && trace.length > 1;
  const current = index != null ? trace[Math.min(index, trace.length - 1)] : null;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setIndex((i) => {
        const next = (i ?? 0) + 1;
        if (next >= trace.length - 1) {
          setPlaying(false);
          return trace.length - 1;
        }
        return next;
      });
    }, 60);
    return () => window.clearInterval(timer);
  }, [playing, trace.length]);

  const fitPoints = positions.length > 1 ? positions : (plan?.path ?? []);
  const reached = useMemo(() => new Set(trip.visitedWaypoints ?? []), [trip.visitedWaypoints]);
  const replayIcon = useMemo(() => busIcon({ state: 'idle', flip: false, label: current ? formatTime(current.timestamp) : undefined, demo: trip.mode === 'demo' }), [current, trip.mode]);

  return (
    <Card className="overflow-hidden">
      <div className="relative h-[420px]">
        <BaseMap zoom={13}>
          <FitBounds points={fitPoints} fitKey={`${trip.id}:${fitPoints.length > 0}`} />
          {plan && <RoutePath plan={plan} color={trip.route?.color} dimmed={positions.length > 1} />}
          {plan && <WaypointMarkers plan={plan} reachedKeys={reached} color={trip.route?.color} />}
          {positions.length > 1 && (
            <>
              <Polyline positions={positions} pathOptions={{ color: '#ffffff', weight: 7, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
              <Polyline positions={positions} pathOptions={{ color, weight: 3.5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
            </>
          )}
          {live && (
            <AnimatedBusMarker
              position={live.location}
              heading={live.location.heading}
              state="moving"
              label={trip.bus?.registrationNumber}
              demo={live.mode === 'demo'}
            />
          )}
          {!live && current && <Marker position={[current.lat, current.lng]} icon={replayIcon} />}
        </BaseMap>
        <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap gap-2">
          <span className="flex items-center gap-2 rounded-full bg-card/95 px-3 py-1.5 text-xs font-semibold shadow-soft">
            <span className="h-1 w-5 rounded-full" style={{ background: color }} /> {trip.mode === 'demo' ? 'Simulated trace' : 'Recorded GPS trace'}
          </span>
          {plan && (
            <span className="flex items-center gap-2 rounded-full bg-card/95 px-3 py-1.5 text-xs font-semibold shadow-soft">
              <span className="h-1 w-5 rounded-full opacity-60" style={{ background: trip.route?.color ?? '#3B82F6' }} /> Planned route
            </span>
          )}
        </div>
      </div>
      {replayable ? (
        <div className="flex items-center gap-3 border-t px-4 py-3">
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => {
              if (!playing && (index == null || index >= trace.length - 1)) setIndex(0);
              setPlaying((p) => !p);
            }}
            aria-label={playing ? 'Pause replay' : 'Replay the trip'}
          >
            {playing ? <Pause /> : <Play />}
          </Button>
          <input
            type="range"
            min={0}
            max={trace.length - 1}
            value={index ?? trace.length - 1}
            onChange={(e) => {
              setPlaying(false);
              setIndex(Number(e.target.value));
            }}
            className="flex-1 accent-sky"
            aria-label="Replay position"
          />
          <span className="w-28 text-right text-xs text-muted-foreground tabular-nums">
            {current ? `${formatTime(current.timestamp)} · ${Math.round(current.speed ?? 0)} km/h` : 'Replay'}
          </span>
        </div>
      ) : (
        !live &&
        trace.length <= 1 && (
          <p className="border-t px-4 py-3 text-sm text-muted-foreground">{trip.status === 'scheduled' ? 'GPS is recorded once the trip starts.' : 'No GPS points were recorded for this trip.'}</p>
        )
      )}
    </Card>
  );
}

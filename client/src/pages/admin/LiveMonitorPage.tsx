import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type L from 'leaflet';
import { ExternalLink, FlaskConical, Maximize2, Phone, Square } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { ErrorState } from '@/components/common/EmptyState';
import { BusStatusBadge, ModeBadge } from '@/components/common/StatusBadges';
import { UserAvatar } from '@/components/common/UserAvatar';
import { AnimatedBusMarker } from '@/components/map/AnimatedBusMarker';
import { BaseMap, FitBounds, MapRef } from '@/components/map/BaseMap';
import { MapButton } from '@/components/map/MapOverlay';
import { RoutePath, WaypointMarkers } from '@/components/map/RouteLayers';
import { TripTimeline } from '@/components/trip/TripTimeline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { ProgressBar, Skeleton } from '@/components/ui/misc';
import { SimpleSelect } from '@/components/ui/select';
import { useConfig } from '@/contexts/ConfigContext';
import { useSocket } from '@/contexts/SocketContext';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/api';
import { DIRECTION_LABEL } from '@/lib/labels';
import type { Bus, BusStatus, Direction, LiveUpdate, NamedPoint, Plan, Stop, Trip, TripCounts } from '@/lib/types';
import { cn, formatDistance, formatDuration, timeAgo } from '@/lib/utils';

export interface LiveBusEntry {
  bus: Bus;
  route: { id: string; name: string; code: string; color: string; stops: Stop[]; startingPoint?: NamedPoint | null; destination: NamedPoint } | null;
  plan: Plan | null;
  activeTrip: (Trip & { counts: TripCounts; snapshot: LiveUpdate | null }) | null;
}

const LIVE_KEY = ['admin', 'live'] as const;

export default function LiveMonitorPage() {
  const config = useConfig();
  const { socket } = useSocket();
  const queryClient = useQueryClient();
  const location = useLocation();
  const now = useNow(1000);
  const query = useQuery({ queryKey: LIVE_KEY, queryFn: () => api.get<{ buses: LiveBusEntry[] }>('/admin/live'), refetchInterval: 30000 });
  const [liveByBus, setLiveByBus] = useState<Record<string, LiveUpdate>>({});
  const [statusByBus, setStatusByBus] = useState<Record<string, BusStatus>>({});
  const [selectedId, setSelectedId] = useState<string | null>((location.state as { busId?: string } | null)?.busId ?? null);
  const [filter, setFilter] = useState<'all' | 'active'>('all');
  const [map, setMap] = useState<L.Map | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const [endTripId, setEndTripId] = useState<string | null>(null);

  const entries = query.data?.buses ?? [];

  // Seed live state from snapshots
  useEffect(() => {
    if (!query.data) return;
    setLiveByBus((cur) => {
      const next = { ...cur };
      for (const e of query.data.buses) {
        const snap = e.activeTrip?.snapshot;
        if (!e.activeTrip) delete next[e.bus.id];
        else if (snap && (!next[e.bus.id] || next[e.bus.id].tripId !== snap.tripId || next[e.bus.id].location.timestamp < snap.location.timestamp)) next[e.bus.id] = snap;
      }
      return next;
    });
  }, [query.data]);

  // Admins receive every bus event in real time
  useEffect(() => {
    if (!socket) return;
    const refetch = () => queryClient.invalidateQueries({ queryKey: LIVE_KEY });
    const onLocation = (p: LiveUpdate) => {
      setLiveByBus((cur) => ({ ...cur, [p.busId]: p }));
      setStatusByBus((cur) => ({ ...cur, [p.busId]: p.busStatus }));
    };
    const onStatus = (p: { busId: string; status: BusStatus }) => setStatusByBus((cur) => ({ ...cur, [p.busId]: p.status }));
    socket.on('bus:location', onLocation);
    socket.on('bus:status', onStatus);
    socket.on('trip:update', refetch);
    socket.on('student:status', refetch);
    return () => {
      socket.off('bus:location', onLocation);
      socket.off('bus:status', onStatus);
      socket.off('trip:update', refetch);
      socket.off('student:status', refetch);
    };
  }, [socket, queryClient]);

  const visible = entries.filter((e) => filter === 'all' || e.activeTrip);
  const selected = entries.find((e) => e.bus.id === selectedId) ?? null;
  const allPoints = useMemo(() => entries.flatMap((e) => e.plan?.path ?? []), [entries]);
  const activeCount = entries.filter((e) => e.activeTrip).length;

  const focus = (e: LiveBusEntry) => {
    setSelectedId(e.bus.id);
    const pos = liveByBus[e.bus.id]?.location ?? e.bus.currentLocation;
    if (map && e.activeTrip && pos) map.setView([pos.lat, pos.lng], Math.max(map.getZoom(), 15), { animate: true });
    else if (map && e.plan?.path.length) map.fitBounds(e.plan.path, { padding: [40, 40], maxZoom: 16 });
  };

  const endTrip = useMutation({
    mutationFn: (id: string) => api.post(`/trips/${id}/end`),
    onSuccess: () => {
      toast.success('Trip ended');
      queryClient.invalidateQueries({ queryKey: LIVE_KEY });
    },
  });

  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} className="min-h-[60vh]" />;

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-4rem)] lg:flex-row">
      <div className="relative h-[55dvh] shrink-0 lg:h-auto lg:flex-1">
        <BaseMap zoom={13}>
          {entries.map((e) =>
            e.plan ? (
              <RoutePath
                key={`path-${e.bus.id}`}
                plan={e.plan}
                along={e.activeTrip ? liveByBus[e.bus.id]?.progress.distanceAlong : undefined}
                color={e.route?.color}
                dimmed={Boolean(selected && selected.bus.id !== e.bus.id)}
              />
            ) : null,
          )}
          {selected?.plan && (
            <WaypointMarkers
              plan={selected.plan}
              color={selected.route?.color}
              reachedKeys={new Set(liveByBus[selected.bus.id]?.progress.waypoints.filter((w) => w.reached).map((w) => w.key) ?? [])}
            />
          )}
          {entries.map((e) => {
            if (!e.activeTrip) return null;
            const live = liveByBus[e.bus.id];
            const pos = live?.location ?? e.activeTrip.lastLocation ?? e.bus.currentLocation;
            if (!pos) return null;
            const status = statusByBus[e.bus.id] ?? live?.busStatus ?? e.bus.status;
            const stale = live ? now - new Date(live.location.timestamp).getTime() > config.gps.staleAfterSec * 1000 : true;
            const state = status === 'offline' || stale ? 'offline' : (live?.location.speed ?? 0) > 2 && status !== 'stopped' ? 'moving' : 'idle';
            return (
              <AnimatedBusMarker
                key={`bus-${e.bus.id}-${e.activeTrip.id}`}
                position={pos}
                heading={pos.heading}
                state={state}
                label={e.bus.registrationNumber}
                demo={e.activeTrip.mode === 'demo'}
                onClick={() => setSelectedId(e.bus.id)}
              />
            );
          })}
          <FitBounds points={allPoints} fitKey={query.data ? 'loaded' : 'loading'} />
          <MapRef onReady={setMap} />
        </BaseMap>
        <div className="pointer-events-none absolute top-3 left-3 z-[500] flex flex-wrap gap-2">
          <span className="rounded-xl bg-card/95 px-3 py-1.5 text-sm font-semibold shadow-soft backdrop-blur">
            {activeCount} bus{activeCount === 1 ? '' : 'es'} on the road
          </span>
        </div>
        <div className="pointer-events-none absolute right-3 bottom-28 z-[500]">
          <MapButton
            label="Show all routes"
            onClick={() => {
              setSelectedId(null);
              if (map && allPoints.length) map.fitBounds(allPoints, { padding: [40, 40] });
            }}
          >
            <Maximize2 /> <span className="hidden sm:inline">All routes</span>
          </MapButton>
        </div>
      </div>

      <aside className="thin-scroll w-full space-y-4 p-4 lg:w-[420px] lg:overflow-y-auto lg:border-l lg:p-5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-extrabold">Live monitoring</h1>
          {config.demoMode && (
            <Button variant="outline" size="sm" onClick={() => setDemoOpen(true)} className="border-violet-300 text-violet-700 dark:border-violet-500/40 dark:text-violet-300">
              <FlaskConical /> Demo trip
            </Button>
          )}
        </div>
        <div className="flex gap-1 rounded-xl bg-muted p-1 text-sm font-semibold">
          {(['all', 'active'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cn('flex-1 rounded-lg py-1.5 transition', filter === f ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
              {f === 'all' ? `All buses (${entries.length})` : `On a trip (${activeCount})`}
            </button>
          ))}
        </div>

        {query.isLoading && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24" />)}

        <div className="space-y-2">
          {visible.map((e) => {
            const live = liveByBus[e.bus.id];
            const status = e.activeTrip ? statusByBus[e.bus.id] ?? live?.busStatus ?? e.bus.status : e.bus.status;
            const lastTs = live?.location.timestamp ?? e.bus.lastGpsUpdate;
            const isSel = selectedId === e.bus.id;
            return (
              <button
                key={e.bus.id}
                onClick={() => focus(e)}
                className={cn('w-full rounded-2xl border p-3 text-left transition', isSel ? 'border-sky bg-sky/5 ring-1 ring-sky' : 'bg-card hover:bg-accent/50')}
              >
                <div className="flex items-center gap-2">
                  <span className="grid size-9 place-items-center rounded-xl text-lg" style={{ background: `${e.bus.color}33` }}>
                    🚌
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{e.bus.registrationNumber}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {e.route ? (
                        <>
                          <span className="mr-1 inline-block size-2 rounded-full" style={{ background: e.route.color }} />
                          {e.route.name}
                        </>
                      ) : (
                        'No route'
                      )}
                      {e.bus.driver ? ` · ${e.bus.driver.fullName}` : ' · No driver'}
                    </p>
                  </div>
                  <BusStatusBadge status={status} />
                </div>
                {e.activeTrip && (
                  <div className="mt-2.5 space-y-1.5">
                    <ProgressBar value={live?.progress.percent ?? 0} />
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <ModeBadge mode={e.activeTrip.mode} />
                      <span>{DIRECTION_LABEL[e.activeTrip.direction]}</span>
                      <span>· {e.activeTrip.counts.pickedUp}/{e.activeTrip.counts.total} on board</span>
                      {live?.progress.nextWaypointName && <span>· next {live.progress.nextWaypointName}</span>}
                      <span className="ml-auto">{lastTs ? timeAgo(lastTs, now) : 'no GPS yet'}</span>
                    </div>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {selected && <SelectedBus entry={selected} live={liveByBus[selected.bus.id] ?? null} now={now} onEnd={(id) => setEndTripId(id)} />}
      </aside>

      {config.demoMode && <DemoTripDialog open={demoOpen} onOpenChange={setDemoOpen} entries={entries} />}
      <ConfirmDialog
        open={Boolean(endTripId)}
        onOpenChange={(o) => !o && setEndTripId(null)}
        title="End this trip now?"
        description="GPS tracking stops and parents are told the trip is complete. Use this only if the driver cannot end the trip."
        confirmLabel="End trip"
        destructive
        onConfirm={() => endTrip.mutateAsync(endTripId!)}
      />
    </div>
  );
}

function SelectedBus({ entry, live, now, onEnd }: { entry: LiveBusEntry; live: LiveUpdate | null; now: number; onEnd: (tripId: string) => void }) {
  const trip = entry.activeTrip;
  const elapsed = trip?.startTime ? (now - new Date(trip.startTime).getTime()) / 1000 : null;
  return (
    <div className="space-y-4 rounded-2xl border bg-card p-4">
      <div className="flex items-center gap-3">
        {entry.bus.driver ? (
          <>
            <UserAvatar name={entry.bus.driver.fullName} src={entry.bus.driver.profileImage} className="size-10" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{entry.bus.driver.fullName}</p>
              <p className="text-xs text-muted-foreground">Driver · {entry.bus.registrationNumber}</p>
            </div>
            {entry.bus.driver.phone && (
              <Button asChild variant="outline" size="icon-sm" aria-label="Call the driver">
                <a href={`tel:${entry.bus.driver.phone.replace(/\s+/g, '')}`}>
                  <Phone />
                </a>
              </Button>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No driver assigned to this bus.</p>
        )}
      </div>
      {trip ? (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-muted/60 p-2">
              <p className="text-[11px] text-muted-foreground">Speed</p>
              <p className="font-bold">{Math.round(live?.location.speed ?? 0)} km/h</p>
            </div>
            <div className="rounded-xl bg-muted/60 p-2">
              <p className="text-[11px] text-muted-foreground">Next</p>
              <p className="font-bold">{formatDistance(live?.progress.distanceToNext)}</p>
            </div>
            <div className="rounded-xl bg-muted/60 p-2">
              <p className="text-[11px] text-muted-foreground">Elapsed</p>
              <p className="font-bold">{formatDuration(elapsed)}</p>
            </div>
          </div>
          {(live?.progress.delayMinutes ?? 0) >= 3 && <Badge variant="warning">Running ~{live!.progress.delayMinutes} min late</Badge>}
          {entry.plan && <TripTimeline plan={entry.plan} live={live} now={now} compact />}
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm" className="flex-1">
              <Link to={`/admin/trips/${trip.id}`}>
                <ExternalLink /> Trip details
              </Link>
            </Button>
            <Button variant="destructive" size="sm" className="flex-1" onClick={() => onEnd(trip.id)}>
              <Square /> End trip
            </Button>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">This bus is not on a trip right now.</p>
      )}
    </div>
  );
}

function DemoTripDialog({ open, onOpenChange, entries }: { open: boolean; onOpenChange: (o: boolean) => void; entries: LiveBusEntry[] }) {
  const queryClient = useQueryClient();
  const candidates = entries.filter((e) => e.route && e.bus.driver && !e.activeTrip && e.bus.status !== 'maintenance');
  const [routeId, setRouteId] = useState('');
  const [direction, setDirection] = useState<Direction>(new Date().getHours() < 12 ? 'morning' : 'afternoon');
  const [multiplier, setMultiplier] = useState('2');
  const start = useMutation({
    mutationFn: () => api.post('/trips/demo', { routeId, direction, multiplier: Number(multiplier) }),
    onSuccess: () => {
      toast.success('Demo trip started — it is clearly labelled DEMO for everyone.');
      onOpenChange(false);
      setRouteId('');
      queryClient.invalidateQueries({ queryKey: LIVE_KEY });
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Start a demo trip</DialogTitle>
          <DialogDescription>
            Simulated GPS moves the bus along its route so you can showcase tracking and notifications. Demo trips are labelled “DEMO” for parents,
            drivers and administrators, and are never available in production.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Route">
            <SimpleSelect
              value={routeId}
              onValueChange={setRouteId}
              placeholder={candidates.length ? 'Choose a route' : 'No route is available'}
              options={candidates.map((e) => ({ value: e.route!.id, label: `${e.route!.name} · ${e.bus.registrationNumber}` }))}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Direction">
              <SimpleSelect
                value={direction}
                onValueChange={(v) => setDirection(v as Direction)}
                options={[
                  { value: 'morning', label: 'Morning (to school)' },
                  { value: 'afternoon', label: 'Afternoon (home)' },
                ]}
              />
            </Field>
            <Field label="Simulation speed">
              <SimpleSelect
                value={multiplier}
                onValueChange={setMultiplier}
                options={[
                  { value: '1', label: '1× real time' },
                  { value: '2', label: '2× faster' },
                  { value: '4', label: '4× faster' },
                ]}
              />
            </Field>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => start.mutate()} disabled={!routeId} loading={start.isPending} className="bg-violet-600 hover:bg-violet-600/90">
            <FlaskConical /> Start demo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import L from 'leaflet';
import { Marker, Polyline, Tooltip } from 'react-leaflet';
import { ArrowDown, ArrowLeft, ArrowUp, Clock, Crosshair, Maximize2, Plus, Save, School, Sparkles, Trash2, TriangleAlert, Warehouse } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/EmptyState';
import { MultiSelect } from '@/components/common/MultiSelect';
import { BaseMap, DEFAULT_CENTER, FitBounds, MapClick, MapRef } from '@/components/map/BaseMap';
import { emojiIcon, stopIcon } from '@/components/map/icons';
import { MapButton } from '@/components/map/MapOverlay';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Checkbox, Skeleton, Switch } from '@/components/ui/misc';
import { SimpleSelect } from '@/components/ui/select';
import { api } from '@/lib/api';
import { haversine } from '@/lib/geo';
import { useBuses, useRoutes, useStudents } from '@/lib/queries';
import type { NamedPoint, Plan, Route } from '@/lib/types';
import { cn, formatDistance, hmToMinutes, minutesToHm, newId } from '@/lib/utils';

interface RouteDetail {
  route: Route;
  students: { id: string; fullName: string; photo: string; grade: string; pickupStopId: string | null; dropoffStopId: string | null }[];
  plans: { morning: Plan; afternoon: Plan };
}
type Point = { name: string; address: string; lat: number; lng: number };
interface DraftStop extends Point {
  id: string;
  pickupTime: string;
  dropoffTime: string;
  studentIds: string[];
}
interface Draft {
  name: string;
  code: string;
  color: string;
  isActive: boolean;
  startingPoint: Point | null;
  destination: Point | null;
  stops: DraftStop[];
  assignedBusId: string;
  morningDeparture: string;
  schoolArrivalTime: string;
  afternoonDeparture: string;
  /** Stops rebuilt from the confirmed children's home points */
  flexible: boolean;
}
type MapMode = 'stop' | 'depot' | 'school' | null;

const COLORS = ['#3B82F6', '#10B981', '#F97316', '#8B5CF6', '#EF4444', '#0EA5E9', '#EAB308', '#EC4899'];
/** Same planning assumptions as the server: 25 km/h average, 45 s per stop. */
const SPEED_MS = 25 / 3.6;
const DWELL_SEC = 45;
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
const toPoint = (p: NamedPoint): Point => ({ name: p.name ?? '', address: p.address ?? '', lat: p.lat, lng: p.lng });

function draftFromRoute({ route: r, students }: RouteDetail): Draft {
  const byStop = new Map<string, string[]>();
  for (const s of students) if (s.pickupStopId) byStop.set(s.pickupStopId, [...(byStop.get(s.pickupStopId) ?? []), s.id]);
  return {
    name: r.name,
    code: r.code ?? '',
    color: r.color,
    isActive: r.isActive,
    startingPoint: toPoint(r.startingPoint),
    destination: toPoint(r.destination),
    stops: [...r.stops]
      .sort((a, b) => a.order - b.order)
      .map((s) => ({ id: s.id, name: s.name, address: s.address ?? '', lat: s.lat, lng: s.lng, pickupTime: s.pickupTime ?? '', dropoffTime: s.dropoffTime ?? '', studentIds: byStop.get(s.id) ?? [] })),
    assignedBusId: r.assignedBusId ?? '',
    morningDeparture: r.morningDeparture,
    schoolArrivalTime: r.schoolArrivalTime,
    afternoonDeparture: r.afternoonDeparture,
    flexible: r.flexible ?? false,
  };
}

/** A new route starts from the depot and school of an existing route (usually the same school). */
function newDraft(routes: Route[]): Draft {
  const template = routes[0];
  return {
    name: '',
    code: '',
    color: COLORS.find((c) => !routes.some((r) => r.color.toLowerCase() === c.toLowerCase())) ?? COLORS[0],
    isActive: true,
    startingPoint: template ? toPoint(template.startingPoint) : null,
    destination: template ? toPoint(template.destination) : null,
    stops: [],
    assignedBusId: '',
    morningDeparture: '07:00',
    schoolArrivalTime: '07:45',
    afternoonDeparture: '16:00',
    flexible: true,
  };
}

function validate(d: Draft): string | null {
  if (d.name.trim().length < 2) return 'Give the route a name.';
  if (!d.startingPoint) return 'Place the bus depot (starting point) on the map.';
  if (!d.destination) return 'Place the school on the map.';
  if (!d.morningDeparture || !d.schoolArrivalTime || !d.afternoonDeparture) return 'Fill in the three schedule times.';
  if ((hmToMinutes(d.schoolArrivalTime) ?? 0) <= (hmToMinutes(d.morningDeparture) ?? 0)) return 'The school arrival must be after the morning departure.';
  const unnamed = d.stops.findIndex((s) => !s.name.trim());
  if (unnamed >= 0) return `Stop ${unnamed + 1} needs a name.`;
  return null;
}

export default function RouteEditorPage() {
  const { id = 'new' } = useParams();
  // Remount per route so a draft never leaks between routes.
  return <RouteEditor key={id} id={id} />;
}

function RouteEditor({ id }: { id: string }) {
  const isNew = id === 'new';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const routes = useRoutes();
  const buses = useBuses();
  const students = useStudents('');
  const detail = useQuery({ queryKey: ['routes', id], queryFn: () => api.get<RouteDetail>(`/routes/${id}`), enabled: !isNew });

  const [draft, setDraft] = useState<Draft | null>(null);
  const [initial, setInitial] = useState('');
  const [mode, setMode] = useState<MapMode>(null);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [notifyParents, setNotifyParents] = useState(true);
  const [map, setMap] = useState<L.Map | null>(null);
  const allowLeave = useRef(false);

  // Initialise the draft once.
  useEffect(() => {
    if (draft) return;
    let next: Draft | null = null;
    if (isNew && (routes.data || routes.error)) next = newDraft(routes.data?.items ?? []);
    if (!isNew && detail.data) next = draftFromRoute(detail.data);
    if (next) {
      setDraft(next);
      setInitial(JSON.stringify(next));
      if (isNew && !next.startingPoint) setMode('depot');
    }
  }, [draft, isNew, routes.data, routes.error, detail.data]);

  const dirty = draft !== null && JSON.stringify(draft) !== initial;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMode(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  useEffect(() => {
    if (selectedStopId) document.getElementById(`stop-${selectedStopId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedStopId]);

  const update = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });
  const updateStop = (stopId: string, patch: Partial<DraftStop>) =>
    setDraft((d) => d && { ...d, stops: d.stops.map((s) => (s.id === stopId ? { ...s, ...patch } : s)) });
  const moveStop = (index: number, delta: number) =>
    setDraft((d) => {
      if (!d) return d;
      const j = index + delta;
      if (j < 0 || j >= d.stops.length) return d;
      const stops = [...d.stops];
      [stops[index], stops[j]] = [stops[j], stops[index]];
      return { ...d, stops };
    });
  const removeStop = (stopId: string) => {
    if (!draft) return;
    const index = draft.stops.findIndex((s) => s.id === stopId);
    const removed = draft.stops[index];
    if (!removed) return;
    setDraft((d) => d && { ...d, stops: d.stops.filter((s) => s.id !== stopId) });
    setSelectedStopId(null);
    toast(`Removed “${removed.name}”`, {
      description: removed.studentIds.length ? `${removed.studentIds.length} student(s) no longer have a stop.` : undefined,
      action: {
        label: 'Undo',
        onClick: () =>
          setDraft((d) => {
            if (!d || d.stops.some((s) => s.id === removed.id)) return d;
            const stops = [...d.stops];
            stops.splice(Math.min(index, stops.length), 0, removed);
            return { ...d, stops };
          }),
      },
    });
  };

  const onMapClick = (lat: number, lng: number) => {
    const at = { lat: round6(lat), lng: round6(lng) };
    if (mode === 'stop') {
      const stopId = newId();
      setDraft(
        (d) =>
          d && {
            ...d,
            stops: [...d.stops, { id: stopId, name: `Stop ${d.stops.length + 1}`, address: '', ...at, pickupTime: '', dropoffTime: '', studentIds: [] }],
          },
      );
      setSelectedStopId(stopId);
    } else if (mode === 'depot') {
      setDraft((d) => d && { ...d, startingPoint: { name: d.startingPoint?.name || 'Bus depot', address: d.startingPoint?.address ?? '', ...at } });
      setMode(draft?.destination ? null : 'school');
    } else if (mode === 'school') {
      setDraft((d) => d && { ...d, destination: { name: d.destination?.name || 'School', address: d.destination?.address ?? '', ...at } });
      setMode(null);
    }
  };

  const optimize = useMutation({
    mutationFn: (stops: DraftStop[]) =>
      api.post<{ order: number[]; before: number; after: number }>('/routes/optimize', {
        startingPoint: { lat: draft!.startingPoint!.lat, lng: draft!.startingPoint!.lng },
        destination: { lat: draft!.destination!.lat, lng: draft!.destination!.lng },
        stops: stops.map((s) => ({ lat: s.lat, lng: s.lng })),
      }),
    onSuccess: ({ order, before, after }, stops) => {
      const ids = order.map((i) => stops[i].id);
      setDraft((d) => {
        if (!d) return d;
        const byId = new Map(d.stops.map((s) => [s.id, s]));
        if (ids.length !== d.stops.length || ids.some((x) => !byId.has(x))) return d;
        return { ...d, stops: ids.map((x) => byId.get(x)!) };
      });
      if (after < before - 10) toast.success(`Stops reordered: ${formatDistance(before)} → ${formatDistance(after)}`, { description: 'Use “Auto-fill times” to update the schedule.' });
      else toast.info('The stops are already in the shortest order.');
    },
  });

  const autoFillTimes = () => {
    if (!draft?.startingPoint || !draft.destination) return;
    const dep = hmToMinutes(draft.morningDeparture);
    const back = hmToMinutes(draft.afternoonDeparture);
    if (dep === null || back === null) return toast.error('Set the morning and afternoon departure times first.');
    let t = dep * 60;
    let prev: Point = draft.startingPoint;
    const pickups = draft.stops.map((s) => {
      t += haversine(prev, s) / SPEED_MS;
      prev = s;
      const hm = minutesToHm(t / 60);
      t += DWELL_SEC;
      return hm;
    });
    t += haversine(prev, draft.destination) / SPEED_MS;
    const arrival = minutesToHm(Math.ceil(t / 60));
    let u = back * 60;
    prev = draft.destination;
    const dropoffs = new Map<string, string>();
    for (const s of [...draft.stops].reverse()) {
      u += haversine(prev, s) / SPEED_MS;
      prev = s;
      dropoffs.set(s.id, minutesToHm(u / 60));
      u += DWELL_SEC;
    }
    setDraft((d) => d && { ...d, schoolArrivalTime: arrival, stops: d.stops.map((s, i) => ({ ...s, pickupTime: pickups[i] ?? s.pickupTime, dropoffTime: dropoffs.get(s.id) ?? s.dropoffTime })) });
    toast.success('Stop times filled in', { description: `From the ${draft.morningDeparture} and ${draft.afternoonDeparture} departures at 25 km/h with 45 s per stop. School arrival ${arrival}.` });
  };

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body = {
        name: d.name.trim(),
        code: d.code.trim(),
        color: d.color,
        startingPoint: d.startingPoint,
        destination: d.destination,
        stops: d.stops.map(({ studentIds: _ids, ...s }) => ({ ...s, name: s.name.trim(), address: s.address.trim() })),
        assignedBusId: d.assignedBusId || null,
        morningDeparture: d.morningDeparture,
        schoolArrivalTime: d.schoolArrivalTime,
        afternoonDeparture: d.afternoonDeparture,
        flexible: d.flexible,
        ...(d.flexible ? {} : { stopAssignments: Object.fromEntries(d.stops.map((s) => [s.id, s.studentIds])) }),
        ...(isNew ? {} : { isActive: d.isActive, notifyParents }),
      };
      return isNew ? api.post<{ route: Route }>('/routes', body) : api.patch<{ route: Route }>(`/routes/${id}`, body);
    },
    onSuccess: ({ route }) => {
      toast.success(isNew ? `${route.name} created` : `${route.name} saved`);
      for (const key of ['routes', 'students', 'buses', 'users', 'admin']) queryClient.invalidateQueries({ queryKey: [key] });
      allowLeave.current = true;
      navigate('/admin/routes');
    },
  });

  const submit = () => {
    if (!draft) return;
    const problem = validate(draft);
    if (problem) return toast.error(problem);
    save.mutate(draft);
  };

  // ── Derived values ──────────────────────────────────────────────────
  const metrics = useMemo(() => {
    if (!draft?.startingPoint || !draft.destination) return null;
    const pts: Point[] = [draft.startingPoint, ...draft.stops, draft.destination];
    let dist = 0;
    for (let i = 1; i < pts.length; i++) dist += haversine(pts[i - 1], pts[i]);
    return { dist, min: Math.max(1, Math.round((dist / SPEED_MS + draft.stops.length * DWELL_SEC) / 60)) };
  }, [draft]);
  const assignedIds = useMemo(() => new Set(draft?.stops.flatMap((s) => s.studentIds) ?? []), [draft]);
  const unplaced = (detail.data?.students ?? []).filter((s) => !assignedIds.has(s.id));
  const allStudents = students.data?.items ?? [];
  const bus = buses.data?.items.find((b) => b.id === draft?.assignedBusId);
  const linePoints = useMemo<[number, number][]>(
    () =>
      draft
        ? [draft.startingPoint, ...draft.stops, draft.destination].filter((p): p is Point => Boolean(p)).map((p) => [p.lat, p.lng])
        : [],
    [draft],
  );
  const depotIcon = useMemo(() => stopIcon('D', { color: '#142D4E' }), []);
  const schoolIcon = useMemo(() => emojiIcon('🏫', { size: 30 }), []);

  const fit = () => {
    if (!map || !linePoints.length) return;
    if (linePoints.length === 1) map.setView(linePoints[0], 16);
    else map.fitBounds(L.latLngBounds(linePoints), { padding: [48, 48], maxZoom: 16 });
  };
  const selectStop = (stopId: string | null) => {
    setSelectedStopId(stopId);
    const s = draft?.stops.find((x) => x.id === stopId);
    if (s && map && !map.getBounds().pad(-0.1).contains([s.lat, s.lng])) map.panTo([s.lat, s.lng]);
  };

  const loadError = isNew ? null : detail.error;
  if (loadError) {
    return (
      <div className="p-6">
        <ErrorState error={loadError} onRetry={() => detail.refetch()} />
      </div>
    );
  }
  if (!draft) {
    return (
      <div className="flex flex-col gap-4 p-6 lg:h-[calc(100dvh-4rem)] lg:flex-row">
        <Skeleton className="h-96 lg:h-auto lg:w-[460px]" />
        <Skeleton className="h-96 lg:h-auto lg:flex-1" />
      </div>
    );
  }

  const modeHint =
    mode === 'stop'
      ? 'Click the map to add a stop. Press Esc or “Done” when finished.'
      : mode === 'depot'
        ? 'Click the map where the bus starts its morning trip (the depot).'
        : mode === 'school'
          ? 'Click the map to place the school.'
          : null;

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-4rem)] lg:flex-row">
      {/* ── Map ── */}
      <div className={cn('relative h-[50dvh] shrink-0 lg:order-last lg:h-auto lg:flex-1', mode && 'map-picking')}>
        <BaseMap center={linePoints[0] ?? DEFAULT_CENTER} zoom={14}>
          <MapRef onReady={setMap} />
          <MapClick onClick={onMapClick} />
          <FitBounds points={linePoints} fitKey={`init:${id}`} />
          {linePoints.length > 1 && (
            <>
              <Polyline positions={linePoints} pathOptions={{ color: '#ffffff', weight: 8, opacity: 0.85, lineCap: 'round', lineJoin: 'round' }} interactive={false} />
              <Polyline positions={linePoints} pathOptions={{ color: draft.color, weight: 4, dashArray: '8 8', lineCap: 'round', lineJoin: 'round' }} interactive={false} />
            </>
          )}
          {draft.startingPoint && (
            <Marker
              position={[draft.startingPoint.lat, draft.startingPoint.lng]}
              icon={depotIcon}
              draggable
              eventHandlers={{
                dragend: (e) => {
                  const { lat, lng } = (e.target as L.Marker).getLatLng();
                  setDraft((d) => d && d.startingPoint && { ...d, startingPoint: { ...d.startingPoint, lat: round6(lat), lng: round6(lng) } });
                },
              }}
            >
              <Tooltip direction="top" className="stop-tooltip">
                {draft.startingPoint.name || 'Bus depot'}
              </Tooltip>
            </Marker>
          )}
          {draft.destination && (
            <Marker
              position={[draft.destination.lat, draft.destination.lng]}
              icon={schoolIcon}
              draggable
              zIndexOffset={500}
              eventHandlers={{
                dragend: (e) => {
                  const { lat, lng } = (e.target as L.Marker).getLatLng();
                  setDraft((d) => d && d.destination && { ...d, destination: { ...d.destination, lat: round6(lat), lng: round6(lng) } });
                },
              }}
            >
              <Tooltip direction="top" className="stop-tooltip">
                {draft.destination.name || 'School'}
              </Tooltip>
            </Marker>
          )}
          {draft.stops.map((s, i) => {
            const selected = s.id === selectedStopId;
            return (
              <Marker
                key={s.id}
                position={[s.lat, s.lng]}
                icon={stopIcon(i + 1, { color: draft.color, selected })}
                draggable={!draft.flexible}
                zIndexOffset={selected ? 1000 : 0}
                eventHandlers={{
                  click: () => selectStop(s.id),
                  dragend: (e) => {
                    const { lat, lng } = (e.target as L.Marker).getLatLng();
                    updateStop(s.id, { lat: round6(lat), lng: round6(lng) });
                  },
                }}
              >
                <Tooltip key={String(selected)} direction="top" className="stop-tooltip" permanent={selected}>
                  {i + 1}. {s.name}
                </Tooltip>
              </Marker>
            );
          })}
        </BaseMap>

        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap gap-2">
          {!draft.flexible && (
            <MapButton label={mode === 'stop' ? 'Done adding stops' : 'Add stops on the map'} onClick={() => setMode(mode === 'stop' ? null : 'stop')} active={mode === 'stop'}>
              <Plus /> {mode === 'stop' ? 'Done' : 'Add stops'}
            </MapButton>
          )}
          <MapButton label="Place the bus depot" onClick={() => setMode(mode === 'depot' ? null : 'depot')} active={mode === 'depot'}>
            <Warehouse /> Depot
          </MapButton>
          <MapButton label="Place the school" onClick={() => setMode(mode === 'school' ? null : 'school')} active={mode === 'school'}>
            <School /> School
          </MapButton>
          <MapButton label="Show the whole route" onClick={fit} className="ml-auto">
            <Maximize2 />
          </MapButton>
        </div>
        {modeHint && (
          <div className="pointer-events-none absolute inset-x-0 bottom-6 z-10 flex justify-center px-4">
            <p className="flex items-center gap-2 rounded-full bg-navy px-4 py-2 text-center text-sm font-semibold text-white shadow-lift">
              <Crosshair className="size-4 shrink-0" /> {modeHint}
            </p>
          </div>
        )}
      </div>

      {/* ── Form ── */}
      <aside className="flex min-h-0 flex-col border-t bg-card lg:w-[440px] lg:border-t-0 lg:border-r xl:w-[480px]">
        <div className="thin-scroll flex-1 space-y-6 overflow-y-auto p-5">
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="icon-sm" aria-label="Back to routes">
              <Link to="/admin/routes">
                <ArrowLeft />
              </Link>
            </Button>
            <h1 className="min-w-0 flex-1 truncate text-xl font-extrabold">{isNew ? 'New route' : `Edit ${detail.data?.route.name ?? 'route'}`}</h1>
            {dirty && <Badge variant="warning">Unsaved</Badge>}
          </div>

          <Section title="Details">
            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <Field label="Route name *" htmlFor="r-name">
                <Input id="r-name" value={draft.name} onChange={(e) => update({ name: e.target.value })} placeholder="North loop" maxLength={120} />
              </Field>
              <Field label="Code" htmlFor="r-code">
                <Input id="r-code" value={draft.code} onChange={(e) => update({ code: e.target.value.toUpperCase() })} placeholder="R1" maxLength={12} />
              </Field>
            </div>
            <Field label="Colour on the map">
              <div className="flex flex-wrap gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => update({ color: c })}
                    className="size-7 rounded-full transition"
                    style={{ background: c, boxShadow: draft.color.toLowerCase() === c.toLowerCase() ? `0 0 0 2px var(--card), 0 0 0 4px ${c}` : undefined }}
                    aria-label={`Colour ${c}`}
                    aria-pressed={draft.color.toLowerCase() === c.toLowerCase()}
                  />
                ))}
              </div>
            </Field>
            {!isNew && (
              <label className="flex items-center justify-between gap-4 rounded-xl border p-3">
                <span>
                  <span className="block text-sm font-semibold">Active</span>
                  <span className="block text-xs text-muted-foreground">Inactive routes get no scheduled trips.</span>
                </span>
                <Switch checked={draft.isActive} onCheckedChange={(v) => update({ isActive: v })} />
              </label>
            )}
          </Section>

          <Section
            title="Schedule"
            action={
              <Button variant="outline" size="sm" onClick={autoFillTimes} disabled={!draft.startingPoint || !draft.destination || draft.stops.length === 0}>
                <Clock /> Auto-fill times
              </Button>
            }
          >
            <div className="grid grid-cols-3 items-end gap-3">
              <Field label="Morning start" htmlFor="r-dep">
                <Input id="r-dep" type="time" value={draft.morningDeparture} onChange={(e) => update({ morningDeparture: e.target.value })} />
              </Field>
              <Field label="School arrival" htmlFor="r-arr">
                <Input id="r-arr" type="time" value={draft.schoolArrivalTime} onChange={(e) => update({ schoolArrivalTime: e.target.value })} />
              </Field>
              <Field label="Afternoon start" htmlFor="r-aft">
                <Input id="r-aft" type="time" value={draft.afternoonDeparture} onChange={(e) => update({ afternoonDeparture: e.target.value })} />
              </Field>
            </div>
            {metrics && (
              <p className="text-xs text-muted-foreground">
                Straight-line estimate: about <span className="font-semibold text-foreground">{formatDistance(metrics.dist)}</span> and{' '}
                <span className="font-semibold text-foreground">{metrics.min} min</span> from the depot to school.
              </p>
            )}
          </Section>

          <Section title="Bus">
            <SimpleSelect
              value={draft.assignedBusId}
              onValueChange={(v) => update({ assignedBusId: v })}
              noneLabel="No bus"
              placeholder="No bus"
              options={(buses.data?.items ?? []).map((b) => ({
                value: b.id,
                label: `${b.registrationNumber}${b.name ? ` · ${b.name}` : ''}${b.route && b.route.id !== id ? ` (now on ${b.route.name})` : ''}`,
              }))}
            />
            {bus?.route && bus.route.id !== id && <p className="text-xs text-amber-700 dark:text-amber-300">Saving moves this bus from {bus.route.name}, which will have no bus.</p>}
            {bus && !bus.driver && <p className="text-xs text-amber-700 dark:text-amber-300">This bus has no driver yet. Assign one from the Buses page.</p>}
            {bus && assignedIds.size > bus.capacity && (
              <p className="text-xs font-semibold text-destructive">
                {assignedIds.size} students for {bus.capacity} seats.
              </p>
            )}
          </Section>

          <Section title="Depot and school">
            <PointRow
              icon={<Warehouse />}
              label="Bus depot (start)"
              point={draft.startingPoint}
              placing={mode === 'depot'}
              onPlace={() => setMode(mode === 'depot' ? null : 'depot')}
              onName={(name) => setDraft((d) => d && d.startingPoint && { ...d, startingPoint: { ...d.startingPoint, name } })}
            />
            <PointRow
              icon={<School />}
              label="School"
              point={draft.destination}
              placing={mode === 'school'}
              onPlace={() => setMode(mode === 'school' ? null : 'school')}
              onName={(name) => setDraft((d) => d && d.destination && { ...d, destination: { ...d.destination, name } })}
            />
          </Section>

          <label className="flex items-center justify-between gap-4 rounded-xl border p-3">
            <span>
              <span className="block text-sm font-semibold">Flexible route</span>
              <span className="block text-xs text-muted-foreground">
                Stops follow the pick-up points parents give when they ask for the bus. They are rebuilt each time a child is confirmed or
                cancelled and at the start of each month, in the shortest order.
              </span>
            </span>
            <Switch
              checked={draft.flexible}
              onCheckedChange={(v) => {
                update({ flexible: v });
                if (v && mode === 'stop') setMode(null);
              }}
            />
          </label>

          <Section
            title={`Stops (${draft.stops.length})`}
            action={
              draft.flexible ? null : (
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => optimize.mutate(draft.stops)}
                  loading={optimize.isPending}
                  disabled={draft.stops.length < 2 || !draft.startingPoint || !draft.destination}
                >
                  <Sparkles /> Optimise order
                </Button>
                <Button variant={mode === 'stop' ? 'sky' : 'outline'} size="sm" onClick={() => setMode(mode === 'stop' ? null : 'stop')}>
                  <Plus /> {mode === 'stop' ? 'Done' : 'Add'}
                </Button>
              </div>
              )
            }
          >
            {draft.flexible && (
              <p className="rounded-xl border border-sky/30 bg-sky/5 p-3 text-sm">
                {draft.stops.length
                  ? 'These stops are the pick-up points of this month’s confirmed children. They are updated automatically.'
                  : 'No stop yet: stops appear when children with a pick-up point are confirmed on this route.'}
              </p>
            )}
            {draft.flexible ? null : draft.stops.length === 0 ? (
              <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                Click <span className="font-semibold text-foreground">Add</span>, then click the map where the bus should stop. Drag markers to adjust.
              </p>
            ) : (
              <ol className="space-y-2">
                {draft.stops.map((s, i) => {
                  const selected = s.id === selectedStopId;
                  const elsewhere = new Set(draft.stops.filter((x) => x.id !== s.id).flatMap((x) => x.studentIds));
                  return (
                    <li key={s.id} id={`stop-${s.id}`} className={cn('rounded-xl border transition-colors', selected ? 'border-sky ring-2 ring-sky/20' : 'hover:bg-accent/40')}>
                      <div className="flex items-center gap-1 p-2">
                        <button type="button" onClick={() => selectStop(selected ? null : s.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-left">
                          <span className="grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold text-white" style={{ background: draft.color }}>
                            {i + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">{s.name || 'Unnamed stop'}</span>
                            <span className="block text-xs text-muted-foreground">
                              <span className="tabular-nums">{s.pickupTime || '--:--'}</span> / <span className="tabular-nums">{s.dropoffTime || '--:--'}</span> ·{' '}
                              {s.studentIds.length} student{s.studentIds.length === 1 ? '' : 's'}
                            </span>
                          </span>
                        </button>
                        <Button variant="ghost" size="icon-sm" onClick={() => moveStop(i, -1)} disabled={i === 0} aria-label={`Move ${s.name} up`}>
                          <ArrowUp />
                        </Button>
                        <Button variant="ghost" size="icon-sm" onClick={() => moveStop(i, 1)} disabled={i === draft.stops.length - 1} aria-label={`Move ${s.name} down`}>
                          <ArrowDown />
                        </Button>
                      </div>
                      {selected && (
                        <div className="grid gap-3 border-t p-3">
                          <Field label="Stop name" htmlFor={`s-name-${s.id}`}>
                            <Input id={`s-name-${s.id}`} value={s.name} onChange={(e) => updateStop(s.id, { name: e.target.value })} maxLength={120} autoFocus />
                          </Field>
                          <Field label="Address or landmark" htmlFor={`s-addr-${s.id}`}>
                            <Input id={`s-addr-${s.id}`} value={s.address} onChange={(e) => updateStop(s.id, { address: e.target.value })} placeholder="Optional" maxLength={240} />
                          </Field>
                          <div className="grid grid-cols-2 gap-3">
                            <Field label="Pick-up (morning)" htmlFor={`s-pu-${s.id}`}>
                              <Input id={`s-pu-${s.id}`} type="time" value={s.pickupTime} onChange={(e) => updateStop(s.id, { pickupTime: e.target.value })} />
                            </Field>
                            <Field label="Drop-off (afternoon)" htmlFor={`s-do-${s.id}`}>
                              <Input id={`s-do-${s.id}`} type="time" value={s.dropoffTime} onChange={(e) => updateStop(s.id, { dropoffTime: e.target.value })} />
                            </Field>
                          </div>
                          <Field label="Students picked up here">
                            <MultiSelect
                              options={allStudents
                                .filter((st) => !elsewhere.has(st.id) && (st.isActive || s.studentIds.includes(st.id)))
                                .map((st) => ({
                                  value: st.id,
                                  label: st.fullName,
                                  hint: st.route && st.route.id !== id ? `Now on ${st.route.name}` : st.grade || undefined,
                                }))}
                              value={s.studentIds}
                              onChange={(v) => updateStop(s.id, { studentIds: v })}
                              placeholder="Choose students"
                            />
                          </Field>
                          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span className="tabular-nums">
                              {s.lat.toFixed(5)}, {s.lng.toFixed(5)}
                            </span>
                            <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => removeStop(s.id)}>
                              <Trash2 /> Remove stop
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </Section>

          {unplaced.length > 0 && (
            <div className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <p>
                <span className="font-semibold">{unplaced.length} student(s) of this route have no stop</span> and will leave the route when you save:{' '}
                {unplaced
                  .slice(0, 6)
                  .map((s) => s.fullName)
                  .join(', ')}
                {unplaced.length > 6 ? '…' : '.'}
              </p>
            </div>
          )}
        </div>

        <div className="sticky bottom-0 space-y-3 border-t bg-card p-4">
          {!isNew && (
            <label className="flex items-start gap-3 text-sm">
              <Checkbox checked={notifyParents} onCheckedChange={(v) => setNotifyParents(v === true)} className="mt-0.5" />
              <span>
                <span className="font-semibold">Notify parents of this change</span>
                <span className="block text-xs text-muted-foreground">Parents on this route and the driver receive a “Route update” notification.</span>
              </span>
            </label>
          )}
          <div className="flex gap-2">
            <Button asChild variant="outline" className="flex-1">
              <Link to="/admin/routes">Cancel</Link>
            </Button>
            <Button className="flex-1" onClick={submit} loading={save.isPending} disabled={!isNew && !dirty}>
              <Save /> {isNew ? 'Create route' : 'Save changes'}
            </Button>
          </div>
        </div>
      </aside>

      <AlertDialog open={blocker.state === 'blocked'} onOpenChange={(o) => !o && blocker.reset?.()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
            <AlertDialogDescription>The changes to this route have not been saved.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <Button variant="destructive" onClick={() => blocker.proceed?.()}>
              Discard changes
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-sm font-bold tracking-wide text-muted-foreground uppercase">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function PointRow({
  icon,
  label,
  point,
  placing,
  onPlace,
  onName,
}: {
  icon: ReactNode;
  label: string;
  point: Point | null;
  placing: boolean;
  onPlace: () => void;
  onName: (name: string) => void;
}) {
  return (
    <div className="flex items-end gap-2">
      <Field label={label} className="flex-1">
        <div className="relative">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground [&_svg]:size-4">{icon}</span>
          <Input
            value={point?.name ?? ''}
            onChange={(e) => onName(e.target.value)}
            disabled={!point}
            placeholder={point ? 'Name' : 'Not placed yet'}
            className="pl-9"
            maxLength={120}
          />
        </div>
      </Field>
      <Button variant={placing ? 'sky' : point ? 'outline' : 'sun'} onClick={onPlace}>
        <Crosshair /> {placing ? 'Click map…' : point ? 'Move' : 'Place'}
      </Button>
    </div>
  );
}

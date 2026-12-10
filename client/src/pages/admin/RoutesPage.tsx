import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Clock, MapPinned, Pencil, Plus, Route as RouteIcon, Ruler, Users } from 'lucide-react';
import { toast } from 'sonner';
import { RowActions } from '@/components/admin/TableCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { useRoutes } from '@/lib/queries';
import type { Route } from '@/lib/types';
import { formatDistance } from '@/lib/utils';

export default function RoutesPage() {
  const queryClient = useQueryClient();
  const query = useRoutes();
  const [deleting, setDeleting] = useState<Route | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/routes/${id}`),
    onSuccess: () => {
      toast.success('Route deleted');
      for (const key of ['routes', 'students', 'buses']) queryClient.invalidateQueries({ queryKey: [key] });
    },
  });
  const items = query.data?.items ?? [];

  return (
    <Page>
      <PageHeader
        title="Routes"
        description="Stops, schedules and the bus that serves each route."
        actions={
          <Button asChild>
            <Link to="/admin/routes/new">
              <Plus /> New route
            </Link>
          </Button>
        }
      />
      {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {query.isLoading && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-80" />
          ))}
        </div>
      )}
      {query.data && items.length === 0 && (
        <Card>
          <EmptyState
            icon={<RouteIcon className="size-7" />}
            title="No routes yet"
            description="Draw a route on the map, add its stops and assign a bus."
            action={
              <Button asChild>
                <Link to="/admin/routes/new">
                  <Plus /> New route
                </Link>
              </Button>
            }
          />
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((r) => (
          <Card key={r.id} className="flex flex-col overflow-hidden">
            <Link to={`/admin/routes/${r.id}`} className="block bg-muted/50" aria-label={`Edit ${r.name}`}>
              <RouteSketch route={r} />
            </Link>
            <div className="flex flex-1 flex-col gap-4 p-5">
              <div className="flex items-start gap-3">
                <span className="mt-1.5 size-3 shrink-0 rounded-full" style={{ background: r.color }} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-lg leading-tight font-extrabold">{r.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {r.code ? `${r.code} · ` : ''}
                    {r.stops.length} stop{r.stops.length === 1 ? '' : 's'}{r.flexible ? ' · flexible' : ''} → {r.destination.name || 'School'}
                  </p>
                </div>
                <RowActions onDelete={() => setDeleting(r)} />
              </div>
              <div className="flex flex-wrap gap-2">
                {r.isActive ? <Badge variant="success">Active</Badge> : <Badge variant="muted">Inactive</Badge>}
                {!r.assignedBus && <Badge variant="warning">No bus</Badge>}
                {r.assignedBus && !r.assignedBus.driver && <Badge variant="warning">Bus has no driver</Badge>}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <Fact icon={<MapPinned />} label="Stops" value={r.stops.length} />
                <Fact icon={<Users />} label="Students" value={r.studentCount ?? 0} />
                <Fact icon={<Ruler />} label="Distance" value={formatDistance(r.distance)} />
                <Fact icon={<Clock />} label="Duration" value={`${r.estimatedDuration} min`} />
              </dl>
              <div className="rounded-xl bg-muted/60 p-3 text-sm">
                <p>
                  <span className="text-muted-foreground">Morning</span> <span className="font-semibold tabular-nums">{r.morningDeparture}</span> →{' '}
                  <span className="font-semibold tabular-nums">{r.schoolArrivalTime}</span> 🏫
                </p>
                <p className="mt-1">
                  <span className="text-muted-foreground">Afternoon</span> 🏫 <span className="font-semibold tabular-nums">{r.afternoonDeparture}</span>
                </p>
              </div>
              <div className="mt-auto flex items-center justify-between gap-3 border-t pt-4 text-sm">
                {r.assignedBus ? (
                  <span className="min-w-0 truncate">
                    🚌 <span className="font-semibold">{r.assignedBus.registrationNumber}</span>
                    {r.assignedBus.driver && <span className="text-muted-foreground"> · {r.assignedBus.driver.fullName}</span>}
                  </span>
                ) : (
                  <span className="text-muted-foreground">No bus assigned</span>
                )}
                <Button asChild variant="outline" size="sm">
                  <Link to={`/admin/routes/${r.id}`}>
                    <Pencil /> Edit
                  </Link>
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description={`Its ${deleting?.stops.length ?? 0} stops are deleted and ${deleting?.studentCount ?? 0} students lose their route. Past trips keep their history.`}
        confirmLabel="Delete route"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
      />
    </Page>
  );
}

function Fact({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="ml-auto font-semibold">{value}</dd>
    </div>
  );
}

/** Lightweight SVG outline of a route (no map tiles), for list cards. */
function RouteSketch({ route }: { route: Route }) {
  const W = 320;
  const H = 120;
  const PAD = 14;
  const shape = useMemo(() => {
    const stops = [...route.stops].sort((a, b) => a.order - b.order);
    const points: [number, number][] = [...stops, route.destination].map((p) => [p.lat, p.lng]);
    const line = route.geometry && route.geometry.length > 1 ? route.geometry : points;
    const all = [...line, ...points];
    const midLat = all.reduce((s, p) => s + p[0], 0) / all.length;
    const k = Math.cos((midLat * Math.PI) / 180);
    const xs = all.map((p) => p[1] * k);
    const ys = all.map((p) => p[0]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = Math.min((W - 2 * PAD) / Math.max(maxX - minX, 1e-6), (H - 2 * PAD) / Math.max(maxY - minY, 1e-6));
    const ox = (W - (maxX - minX) * scale) / 2;
    const oy = (H - (maxY - minY) * scale) / 2;
    const project = ([lat, lng]: [number, number]) => [ox + (lng * k - minX) * scale, H - (oy + (lat - minY) * scale)] as const;
    return {
      path: line.map((p) => project(p).map((v) => v.toFixed(1)).join(',')).join(' '),
      depot: project(points[0]),
      school: project(points[points.length - 1]),
      stops: points.slice(1, -1).map(project),
    };
  }, [route]);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full" role="img" aria-label={`Outline of ${route.name}`}>
      <polyline points={shape.path} fill="none" stroke="var(--card)" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
      <polyline points={shape.path} fill="none" stroke={route.color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
      {shape.stops.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={4} fill="var(--card)" stroke={route.color} strokeWidth={2} />
      ))}
      <rect x={shape.depot[0] - 5} y={shape.depot[1] - 5} width={10} height={10} rx={2} fill="#142D4E" stroke="var(--card)" strokeWidth={2} />
      <circle cx={shape.school[0]} cy={shape.school[1]} r={6} fill="#FFC83D" stroke="var(--card)" strokeWidth={2} />
    </svg>
  );
}

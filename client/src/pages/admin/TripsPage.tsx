import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ClipboardList, RotateCcw } from 'lucide-react';
import { Pagination, TableCard, TableCell, TableRow } from '@/components/admin/TableCard';
import { PageHeader } from '@/components/common/PageHeader';
import { ModeBadge, TripStatusBadge } from '@/components/common/StatusBadges';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { useSocket } from '@/contexts/SocketContext';
import { api, qs } from '@/lib/api';
import { DIRECTION_LABEL } from '@/lib/labels';
import { useRoutes } from '@/lib/queries';
import type { Paged, Trip } from '@/lib/types';
import { formatDate, formatDistance, formatDuration, formatTime } from '@/lib/utils';

const LIMIT = 25;
const RANGES = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All dates' },
];
const DEFAULT_RANGE = '7d';

const dayKey = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function dateParams(range: string, date: string) {
  if (date) return { date };
  switch (range) {
    case 'today':
      return { date: dayKey(0) };
    case 'yesterday':
      return { date: dayKey(1) };
    case '30d':
      return { from: dayKey(29), to: dayKey(0) };
    case 'all':
      return {};
    default:
      return { from: dayKey(6), to: dayKey(0) };
  }
}

export default function TripsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { socket } = useSocket();
  const [params, setParams] = useSearchParams();
  const routes = useRoutes();

  const range = params.get('range') ?? DEFAULT_RANGE;
  const date = params.get('date') ?? '';
  const status = params.get('status') ?? '';
  const direction = params.get('direction') ?? '';
  const mode = params.get('mode') ?? '';
  const routeId = params.get('routeId') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);

  const query = qs({ ...dateParams(range, date), status, direction, mode, routeId, page, limit: LIMIT });
  const trips = useQuery({
    queryKey: ['trips', query],
    queryFn: () => api.get<Paged<Trip>>(`/trips${query}`),
    placeholderData: (prev) => prev,
  });

  // Starts, ends and attendance changes refresh the list.
  useEffect(() => {
    if (!socket) return;
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['trips'] });
    socket.on('trip:update', refresh);
    return () => {
      socket.off('trip:update', refresh);
    };
  }, [socket, queryClient]);

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'range') next.delete('date');
    if (key === 'date' && value) next.set('range', 'custom');
    if (key === 'date' && !value) next.delete('range');
    next.delete('page');
    setParams(next, { replace: true });
  };
  const filtered = Boolean(date || status || direction || mode || routeId || (range !== DEFAULT_RANGE && range !== 'custom'));
  const items = trips.data?.items ?? [];

  return (
    <Page>
      <PageHeader title="Trips" description="Every trip with its timing, attendance and GPS source." />
      <TableCard
        toolbar={
          <>
            <SimpleSelect
              value={date ? 'custom' : range}
              onValueChange={(v) => setFilter('range', v)}
              options={[...RANGES, ...(date ? [{ value: 'custom', label: 'Chosen date' }] : [])]}
              className="sm:w-40"
            />
            <Input type="date" value={date} onChange={(e) => setFilter('date', e.target.value)} className="sm:w-40" aria-label="Pick a date" />
            <SimpleSelect
              value={status}
              onValueChange={(v) => setFilter('status', v)}
              noneLabel="All statuses"
              placeholder="All statuses"
              className="sm:w-40"
              options={[
                { value: 'scheduled', label: 'Scheduled' },
                { value: 'in_progress', label: 'In progress' },
                { value: 'completed', label: 'Completed' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
            <SimpleSelect
              value={direction}
              onValueChange={(v) => setFilter('direction', v)}
              noneLabel="Both directions"
              placeholder="Both directions"
              className="sm:w-40"
              options={[
                { value: 'morning', label: 'Morning' },
                { value: 'afternoon', label: 'Afternoon' },
              ]}
            />
            <SimpleSelect
              value={mode}
              onValueChange={(v) => setFilter('mode', v)}
              noneLabel="Live and demo"
              placeholder="Live and demo"
              className="sm:w-40"
              options={[
                { value: 'live', label: 'Live GPS only' },
                { value: 'demo', label: 'Demo only' },
              ]}
            />
            <SimpleSelect
              value={routeId}
              onValueChange={(v) => setFilter('routeId', v)}
              noneLabel="All routes"
              placeholder="All routes"
              className="sm:w-44"
              options={(routes.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))}
            />
            {filtered && (
              <Button variant="ghost" size="sm" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                <RotateCcw /> Reset
              </Button>
            )}
          </>
        }
        columns={['Date', 'Route', 'Bus & driver', 'Students', 'Status', { label: 'Distance', className: 'text-right' }, { label: '', className: 'w-10' }]}
        loading={trips.isLoading}
        error={trips.error}
        onRetry={() => trips.refetch()}
        isEmpty={items.length === 0}
        dimmed={trips.isFetching && !trips.isLoading}
        empty={{ icon: <ClipboardList className="size-7" />, title: 'No trips match these filters', description: 'Try another date range or reset the filters.' }}
        footer={trips.data && <Pagination page={page} limit={LIMIT} total={trips.data.total} onPage={(p) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('page', String(p)); return n; })} />}
      >
        {items.map((t) => {
          const duration = t.startTime && t.endTime ? (new Date(t.endTime).getTime() - new Date(t.startTime).getTime()) / 1000 : null;
          return (
            <TableRow key={t.id} className="cursor-pointer" onClick={() => navigate(`/admin/trips/${t.id}`)}>
              <TableCell className="whitespace-nowrap">
                <p className="font-semibold">{formatDate(t.scheduledDate, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {t.startTime ? formatTime(t.startTime) : t.scheduledStart}
                  {t.endTime ? ` – ${formatTime(t.endTime)}` : ''}
                </p>
              </TableCell>
              <TableCell>
                <p className="flex items-center gap-1.5 font-semibold">
                  {t.route && <span className="size-2 shrink-0 rounded-full" style={{ background: t.route.color }} />}
                  {t.route?.name ?? 'Deleted route'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {DIRECTION_LABEL[t.direction]}
                  {t.kind === 'extra' ? ' · extra trip' : ''}
                </p>
              </TableCell>
              <TableCell>
                <p className="whitespace-nowrap">{t.bus ? `🚌 ${t.bus.registrationNumber}` : '—'}</p>
                <p className="text-xs text-muted-foreground">{t.driver?.fullName ?? 'No driver'}</p>
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {t.counts && t.counts.total > 0 ? (
                  <>
                    <p className="tabular-nums">
                      <span className="font-semibold">{t.counts.pickedUp}</span> / {t.counts.total} boarded
                    </p>
                    {t.counts.absent > 0 && <p className="text-xs text-destructive tabular-nums">{t.counts.absent} absent</p>}
                  </>
                ) : (
                  <span className="text-muted-foreground">{t.studentCount || '—'}</span>
                )}
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1.5">
                  <TripStatusBadge status={t.status} />
                  {t.status !== 'scheduled' && t.status !== 'cancelled' && <ModeBadge mode={t.mode} />}
                  {t.delayMinutes > 0 && <Badge variant="warning">+{t.delayMinutes} min</Badge>}
                </div>
              </TableCell>
              <TableCell className="text-right whitespace-nowrap tabular-nums">
                <p>{t.distanceTravelled ? formatDistance(t.distanceTravelled) : '—'}</p>
                {duration != null && <p className="text-xs text-muted-foreground">{formatDuration(duration)}</p>}
              </TableCell>
              <TableCell>
                <Link to={`/admin/trips/${t.id}`} onClick={(e) => e.stopPropagation()} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-accent" aria-label="Open trip">
                  <ChevronRight className="size-4" />
                </Link>
              </TableCell>
            </TableRow>
          );
        })}
      </TableCard>
    </Page>
  );
}

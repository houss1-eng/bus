import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bus, CalendarCheck, Navigation, UserCircle, UserRound, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ComposedChart, Area, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartCard, ChartTooltip } from '@/components/charts/ChartCard';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { BusStatusBadge, ModeBadge } from '@/components/common/StatusBadges';
import { Page } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ProgressBar, Skeleton, Tooltip as UiTooltip } from '@/components/ui/misc';
import { useUser } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/api';
import { BUS_STATUS, DIRECTION_LABEL } from '@/lib/labels';
import type { AuditEntry, BusStatus } from '@/lib/types';
import { firstName, formatDate, timeAgo } from '@/lib/utils';
import type { LiveBusEntry } from './LiveMonitorPage';

interface Stats {
  counts: {
    parents: number;
    students: number;
    drivers: number;
    buses: number;
    activeBuses: number;
    onRoute: number;
    completedToday: number;
    pendingToday: number;
    completedTotal: number;
  };
  charts: {
    tripsByDay: { date: string; morning: number; afternoon: number }[];
    attendanceByDay: { date: string; boarded: number; absent: number }[];
    busStatus: { status: BusStatus; count: number }[];
    studentsPerRoute: { route: string; name: string; color: string | null; count: number }[];
  };
  recentActivity: AuditEntry[];
}

const VIZ_1 = 'var(--viz-1)';
const VIZ_2 = 'var(--viz-2)';
const axisTick = { fill: 'var(--muted-foreground)', fontSize: 12 };
const dayLabel = (d: string) => formatDate(d, { weekday: 'short', day: 'numeric' });

/** Column segment with a 4px rounded data-end (only on the top of the stack). */
function StackSegment(props: { x?: number; y?: number; width?: number; height?: number; fill?: string; isTop: boolean }) {
  const { x = 0, y = 0, width = 0, height = 0, fill, isTop } = props;
  if (height <= 0 || width <= 0) return null;
  const r = isTop ? Math.min(4, height, width / 2) : 0;
  const d = `M${x},${y + height} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + height} Z`;
  return <path d={d} fill={fill} stroke="var(--card)" strokeWidth={2} />;
}

export default function DashboardPage() {
  const user = useUser();
  const config = useConfig();
  const now = useNow(30000);
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api.get<Stats>('/admin/stats'), refetchInterval: 30000 });
  const live = useQuery({ queryKey: ['admin', 'live'], queryFn: () => api.get<{ buses: LiveBusEntry[] }>('/admin/live'), refetchInterval: 10000 });

  if (stats.error) return <ErrorState error={stats.error} onRetry={() => stats.refetch()} className="min-h-[60vh]" />;
  const c = stats.data?.counts;
  const charts = stats.data?.charts;

  const attendance = (charts?.attendanceByDay ?? []).map((d) => {
    const total = d.boarded + d.absent;
    return { ...d, rate: total ? Math.round((d.boarded / total) * 100) : null };
  });
  const lastRateIndex = attendance.reduce((acc, d, i) => (d.rate != null ? i : acc), -1);
  const unassigned = charts?.studentsPerRoute.find((r) => r.route === 'Unassigned')?.count ?? 0;
  const maxPerRoute = Math.max(1, ...(charts?.studentsPerRoute.map((r) => r.count) ?? [1]));
  const fleetTotal = c?.buses ?? 0;
  const statusOrder: BusStatus[] = ['on_route', 'stopped', 'available', 'completed', 'offline', 'maintenance'];
  const fleet = statusOrder.map((s) => ({ status: s, count: charts?.busStatus.find((b) => b.status === s)?.count ?? 0 })).filter((f) => f.count > 0);
  const activeTrips = (live.data?.buses ?? []).filter((b) => b.activeTrip);

  return (
    <Page>
      <PageHeader
        title={`Hello, ${firstName(user.fullName)} 👋`}
        description={`Here's what is happening at ${config.schoolName} today.`}
        actions={
          <Button asChild variant="sun">
            <Link to="/admin/live">
              <Navigation /> Open live map
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Students" value={c?.students} icon={<UserRound />} context={unassigned ? `${unassigned} without a route` : 'All assigned to a route'} loading={!c} />
        <StatCard label="Parents" value={c?.parents} icon={<Users />} iconClassName="bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" loading={!c} />
        <StatCard label="Drivers" value={c?.drivers} icon={<UserCircle />} iconClassName="bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300" loading={!c} />
        <StatCard label="Buses in service" value={c?.activeBuses} context={c ? `of ${c.buses} buses` : undefined} icon={<Bus />} iconClassName="bg-sun/30 text-amber-800 dark:text-sun" loading={!c} />
        <StatCard label="On the road now" value={c?.onRoute} context="trips in progress" icon={<Navigation />} iconClassName="bg-sky/15 text-sky" loading={!c} />
        <StatCard
          label="Trips completed today"
          value={c?.completedToday}
          context={c ? `${c.pendingToday} still scheduled` : undefined}
          icon={<CalendarCheck />}
          iconClassName="bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300"
          loading={!c}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <ChartCard
          title="Completed trips"
          subtitle="Last 7 days, by direction"
          legend={[
            { label: 'Morning', color: VIZ_1 },
            { label: 'Afternoon', color: VIZ_2 },
          ]}
          table={charts && { columns: ['Day', 'Morning', 'Afternoon', 'Total'], rows: charts.tripsByDay.map((d) => [dayLabel(d.date), d.morning, d.afternoon, d.morning + d.afternoon]) }}
          dimmed={stats.isFetching && !stats.isLoading}
        >
          {charts ? (
            <ResponsiveContainer width="100%" height={248}>
              <BarChart data={charts.tripsByDay} margin={{ top: 8, right: 8, bottom: 0, left: -18 }} barCategoryGap="30%">
                <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
                <XAxis dataKey="date" tickFormatter={dayLabel} tick={axisTick} axisLine={{ stroke: 'var(--viz-axis)' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: 'var(--muted)', opacity: 0.6 }}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <ChartTooltip
                        title={dayLabel(String(label))}
                        rows={[
                          { label: 'morning', value: String(payload[0]?.payload.morning ?? 0), color: VIZ_1 },
                          { label: 'afternoon', value: String(payload[0]?.payload.afternoon ?? 0), color: VIZ_2 },
                        ]}
                      />
                    ) : null
                  }
                />
                <Bar
                  dataKey="morning"
                  stackId="t"
                  fill={VIZ_1}
                  maxBarSize={24}
                  shape={(p: any) => <StackSegment {...p} isTop={!p.payload.afternoon} />}
                  isAnimationActive={false}
                />
                <Bar dataKey="afternoon" stackId="t" fill={VIZ_2} maxBarSize={24} shape={(p: any) => <StackSegment {...p} isTop />} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Skeleton className="h-[248px]" />
          )}
        </ChartCard>

        <ChartCard
          title="Attendance rate"
          subtitle="Share of expected students who boarded, last 7 days"
          table={charts && { columns: ['Day', 'Boarded', 'Absent', 'Rate'], rows: attendance.map((d) => [dayLabel(d.date), d.boarded, d.absent, d.rate == null ? '—' : `${d.rate}%`]) }}
          dimmed={stats.isFetching && !stats.isLoading}
        >
          {charts ? (
            <ResponsiveContainer width="100%" height={248}>
              <ComposedChart data={attendance} margin={{ top: 16, right: 36, bottom: 0, left: -18 }}>
                <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
                <XAxis dataKey="date" tickFormatter={dayLabel} tick={axisTick} axisLine={{ stroke: 'var(--viz-axis)' }} tickLine={false} />
                <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} tick={axisTick} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ stroke: 'var(--viz-axis)', strokeWidth: 1 }}
                  content={({ active, payload, label }) => {
                    const d = payload?.[0]?.payload as (typeof attendance)[number] | undefined;
                    return active && d ? (
                      <ChartTooltip
                        title={dayLabel(String(label))}
                        rows={
                          d.rate == null
                            ? [{ label: 'no completed trips', value: '—' }]
                            : [
                                { label: 'attendance', value: `${d.rate}%`, color: VIZ_1 },
                                { label: 'boarded', value: String(d.boarded) },
                                { label: 'absent', value: String(d.absent) },
                              ]
                        }
                      />
                    ) : null;
                  }}
                />
                <Area type="monotone" dataKey="rate" fill={VIZ_1} fillOpacity={0.1} stroke="none" connectNulls={false} isAnimationActive={false} />
                <Line
                  type="monotone"
                  dataKey="rate"
                  stroke={VIZ_1}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  connectNulls={false}
                  dot={{ r: 4, fill: VIZ_1, stroke: 'var(--card)', strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: VIZ_1, stroke: 'var(--card)', strokeWidth: 2 }}
                  isAnimationActive={false}
                  label={(p: any) =>
                    p.index === lastRateIndex && p.value != null ? (
                      <text x={p.x + 8} y={p.y + 4} fontSize={12} fontWeight={700} fill="var(--foreground)">
                        {p.value}%
                      </text>
                    ) : null
                  }
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <Skeleton className="h-[248px]" />
          )}
        </ChartCard>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <ChartCard
          title="Students per route"
          subtitle="Active students"
          table={charts && { columns: ['Route', 'Students'], rows: charts.studentsPerRoute.map((r) => [r.name, r.count]) }}
        >
          {charts ? (
            charts.studentsPerRoute.length ? (
              <ul className="space-y-3">
                {charts.studentsPerRoute.map((r) => (
                  <li key={r.name}>
                    <UiTooltip content={`${r.name}: ${r.count} student${r.count === 1 ? '' : 's'}`}>
                      <div className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/40" tabIndex={0}>
                        <span className="flex min-w-0 items-center gap-2 text-sm">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.color ?? 'var(--muted-foreground)' }} />
                          <span className="truncate">{r.name}</span>
                        </span>
                        <span className="h-4">
                          <span className="block h-full rounded-r-[4px]" style={{ width: `${(r.count / maxPerRoute) * 100}%`, background: VIZ_1, minWidth: 4 }} />
                        </span>
                        <span className="w-6 text-right text-sm font-semibold tabular-nums">{r.count}</span>
                      </div>
                    </UiTooltip>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState compact icon="🧒" title="No students yet" />
            )
          ) : (
            <Skeleton className="h-40" />
          )}
        </ChartCard>

        <ChartCard title="Fleet status" subtitle={`${fleetTotal} bus${fleetTotal === 1 ? '' : 'es'}`} table={charts && { columns: ['Status', 'Buses'], rows: fleet.map((f) => [BUS_STATUS[f.status].label, f.count]) }}>
          {charts ? (
            <ul className="space-y-3">
              {fleet.map((f) => (
                <li key={f.status} className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-3">
                  <BusStatusBadge status={f.status} />
                  <span className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--viz-track)' }}>
                    <span className="block h-full rounded-full" style={{ width: `${(f.count / Math.max(1, fleetTotal)) * 100}%`, background: VIZ_1 }} />
                  </span>
                  <span className="w-6 text-right text-sm font-semibold tabular-nums">{f.count}</span>
                </li>
              ))}
              {fleet.length === 0 && <EmptyState compact icon="🚌" title="No buses yet" />}
            </ul>
          ) : (
            <Skeleton className="h-40" />
          )}
        </ChartCard>

        <Card className="lg:col-span-2 xl:col-span-1">
          <CardHeader className="flex-row items-center justify-between pb-3">
            <CardTitle>On the road now</CardTitle>
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/live">
                Live map <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {live.isLoading && <Skeleton className="h-24" />}
            {live.data && activeTrips.length === 0 && <EmptyState compact icon="🅿️" title="No trips in progress" description="Trips appear here as soon as a driver starts." />}
            {activeTrips.map(({ bus, route, activeTrip }) => (
              <Link key={bus.id} to="/admin/live" state={{ busId: bus.id }} className="block rounded-xl border p-3 transition hover:bg-accent/50">
                <div className="flex items-center gap-2">
                  <span className="text-lg">🚌</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold whitespace-nowrap">{bus.registrationNumber}</span>
                    <span className="block truncate text-xs text-muted-foreground">{route?.name}</span>
                  </span>
                  {activeTrip && <ModeBadge mode={activeTrip.mode} />}
                </div>
                {activeTrip && (
                  <>
                    <ProgressBar value={activeTrip.snapshot?.progress.percent ?? 0} className="mt-2" />
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {DIRECTION_LABEL[activeTrip.direction]} · {activeTrip.counts?.pickedUp ?? 0}/{activeTrip.counts?.total ?? 0} picked up
                      {activeTrip.snapshot?.progress.nextWaypointName ? ` · next: ${activeTrip.snapshot.progress.nextWaypointName}` : ''}
                    </p>
                  </>
                )}
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader className="flex-row items-center justify-between pb-3">
          <CardTitle>Recent activity</CardTitle>
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/audit">
              Audit log <ArrowRight />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {!stats.data && <Skeleton className="h-32" />}
          <ul className="divide-y">
            {stats.data?.recentActivity.map((a) => (
              <li key={a.id} className="flex items-start gap-3 py-2.5 text-sm">
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-sky" />
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{a.actorName || 'System'}</span> <span className="text-muted-foreground">· {a.summary}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(a.createdAt, now)}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </Page>
  );
}

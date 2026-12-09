import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck2, CircleSlash, ClipboardList } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { ModeBadge } from '@/components/common/StatusBadges';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { DIRECTION_LABEL } from '@/lib/labels';
import type { ChildHistoryItem, ParentOverview } from '@/lib/types';
import { cn, firstName, formatDate, formatTime } from '@/lib/utils';
import { PARENT_OVERVIEW_KEY } from './ParentHomePage';

interface HistoryResponse {
  student: { id: string; fullName: string; photo: string };
  items: ChildHistoryItem[];
  stats: { trips: number; boarded: number; absent: number };
}

export default function ParentHistoryPage() {
  const overview = useQuery({ queryKey: PARENT_OVERVIEW_KEY, queryFn: () => api.get<ParentOverview>('/parent/overview') });
  const children = overview.data?.children ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const childId = selected ?? children[0]?.student.id ?? null;

  const history = useQuery({
    queryKey: ['parent', 'history', childId],
    queryFn: () => api.get<HistoryResponse>(`/parent/children/${childId}/history?limit=120`),
    enabled: Boolean(childId),
  });

  const byDate = useMemo(() => {
    const groups = new Map<string, ChildHistoryItem[]>();
    for (const item of history.data?.items ?? []) {
      if (item.tripStatus === 'scheduled') continue;
      groups.set(item.date, [...(groups.get(item.date) ?? []), item]);
    }
    return [...groups.entries()];
  }, [history.data]);

  if (overview.error) return <ErrorState error={overview.error} onRetry={() => overview.refetch()} />;

  return (
    <Page className="max-w-4xl">
      <PageHeader title="Trip history" description="Pick-up and drop-off times for every school trip." />

      {children.length > 1 && (
        <div className="mb-5 flex gap-2 overflow-x-auto">
          {children.map((c) => (
            <button
              key={c.student.id}
              onClick={() => setSelected(c.student.id)}
              className={cn(
                'flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold transition',
                c.student.id === childId ? 'border-sky bg-sky/10' : 'bg-card text-muted-foreground hover:bg-accent',
              )}
            >
              <UserAvatar name={c.student.fullName} src={c.student.photo} emoji="🧒" className="size-7" />
              {firstName(c.student.fullName)}
            </button>
          ))}
        </div>
      )}

      {!overview.isLoading && children.length === 0 && <EmptyState icon="🧒" title="No children linked yet" description="Contact the school to link your child to your account." />}

      {childId && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <StatCard label="Completed trips" value={history.data?.stats.trips} icon={<ClipboardList />} loading={history.isLoading} />
            <StatCard
              label="Times on board"
              value={history.data?.stats.boarded}
              icon={<CalendarCheck2 />}
              iconClassName="bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300"
              loading={history.isLoading}
            />
            <StatCard
              label="Absences"
              value={history.data?.stats.absent}
              icon={<CircleSlash />}
              iconClassName="bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300"
              loading={history.isLoading}
            />
          </div>

          {history.isLoading && (
            <div className="space-y-3">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          )}
          {history.error && <ErrorState error={history.error} onRetry={() => history.refetch()} />}
          {history.data && byDate.length === 0 && <EmptyState icon="🗓️" title="No trips yet" description="Trips will appear here once your child has travelled by bus." />}

          <div className="space-y-5">
            {byDate.map(([date, items]) => (
              <section key={date}>
                <h2 className="mb-2 text-sm font-bold text-muted-foreground">{formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
                <Card className="divide-y">
                  {items.map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4">
                      <div className="flex min-w-44 items-center gap-3">
                        <span className="grid size-10 place-items-center rounded-xl bg-muted text-lg">{item.direction === 'morning' ? '🌅' : '🌇'}</span>
                        <div>
                          <p className="font-semibold">{DIRECTION_LABEL[item.direction]} trip</p>
                          <p className="text-xs text-muted-foreground">
                            {item.bus?.registrationNumber ?? 'Bus'} · {item.route?.name ?? '—'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-1 flex-wrap items-center gap-2 text-sm">
                        {item.pickupStatus === 'absent' ? (
                          <Badge variant="danger">🔴 Absent</Badge>
                        ) : (
                          <>
                            <Badge variant={item.pickupTime ? 'info' : 'muted'}>🔵 Boarded {item.pickupTime ? formatTime(item.pickupTime) : '—'}</Badge>
                            <Badge variant={item.dropoffTime ? 'purple' : 'muted'}>🟣 Dropped off {item.dropoffTime ? formatTime(item.dropoffTime) : '—'}</Badge>
                          </>
                        )}
                        {item.tripStatus === 'cancelled' && <Badge variant="muted">Trip cancelled</Badge>}
                        {item.tripStatus === 'in_progress' && <Badge variant="info">In progress</Badge>}
                      </div>
                      {item.mode === 'demo' && <ModeBadge mode="demo" />}
                    </div>
                  ))}
                </Card>
              </section>
            ))}
          </div>
        </>
      )}
    </Page>
  );
}

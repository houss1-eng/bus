import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { ModeBadge, TripStatusBadge } from '@/components/common/StatusBadges';
import { Page } from '@/components/layout/AppShell';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { DIRECTION_LABEL } from '@/lib/labels';
import type { Trip } from '@/lib/types';
import { formatDate, formatDistance, formatDuration, formatTime } from '@/lib/utils';

export default function DriverHistoryPage() {
  const query = useQuery({
    queryKey: ['driver', 'trips'],
    queryFn: () => api.get<{ items: Trip[] }>('/driver/trips?limit=60'),
  });
  const items = query.data?.items ?? [];
  const completed = items.filter((t) => t.status === 'completed');
  const totalKm = completed.reduce((sum, t) => sum + (t.distanceTravelled ?? 0), 0);

  return (
    <Page className="max-w-3xl">
      <PageHeader
        title="Trip history"
        description={query.data ? `${completed.length} completed trips · ${formatDistance(totalKm)} driven` : 'Your recent trips.'}
      />
      {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {query.isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      )}
      {query.data && items.length === 0 && (
        <Card>
          <EmptyState icon="🗓️" title="No trips yet" description="Your completed trips will be listed here." />
        </Card>
      )}
      {items.length > 0 && (
        <Card className="divide-y">
          {items.map((t) => {
            const duration = t.startTime && t.endTime ? (new Date(t.endTime).getTime() - new Date(t.startTime).getTime()) / 1000 : null;
            return (
              <div key={t.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="grid size-11 place-items-center rounded-xl bg-muted text-xl">{t.direction === 'morning' ? '🌅' : '🌇'}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {DIRECTION_LABEL[t.direction]} · {t.route?.name ?? 'Route'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(t.scheduledDate, { weekday: 'short', day: 'numeric', month: 'short' })} · {formatTime(t.startTime)}–{formatTime(t.endTime)}
                    {duration ? ` · ${formatDuration(duration)}` : ''} · {formatDistance(t.distanceTravelled)} · {t.studentCount} students
                  </p>
                </div>
                {t.mode === 'demo' && <ModeBadge mode="demo" />}
                <TripStatusBadge status={t.status} />
              </div>
            );
          })}
        </Card>
      )}
    </Page>
  );
}

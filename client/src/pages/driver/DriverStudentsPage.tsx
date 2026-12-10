import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { useNotifications } from '@/contexts/NotificationsContext';
import { api, qs } from '@/lib/api';
import type { DriverSubscriptionList } from '@/lib/types';
import { cn, monthLabel } from '@/lib/utils';

/** The children with a confirmed bus subscription for the month, stop by stop. */
export default function DriverStudentsPage() {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['driver', 'subscriptions', month],
    queryFn: () => api.get<DriverSubscriptionList>(`/driver/subscriptions${qs({ month })}`),
  });

  // A new confirmation arrives as a notification: refresh the list when one comes in.
  const { unreadCount } = useNotifications();
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: ['driver', 'subscriptions'] });
  }, [unreadCount, queryClient]);

  const data = query.data;
  const stops = (data?.route?.stops ?? [])
    .map((stop, i) => ({ stop, index: i + 1, children: (data?.items ?? []).filter((it) => it.student.pickupStopId === stop.id) }))
    .filter((g) => g.children.length > 0);
  // A child whose stop was removed from the route is still listed.
  const stopIds = new Set((data?.route?.stops ?? []).map((s) => s.id));
  const withoutStop = (data?.items ?? []).filter((it) => !it.student.pickupStopId || !stopIds.has(it.student.pickupStopId));
  if (withoutStop.length) {
    // On a flexible route, next month's children get their stop when that month's route is planned.
    const name = data?.route?.flexible ? 'Stop planned at the start of the month' : 'Stop to be confirmed';
    stops.push({ stop: { id: 'none', name, address: '', order: 999, pickupTime: '', dropoffTime: '' }, index: 0, children: withoutStop });
  }
  const total = data?.items.length ?? 0;

  return (
    <Page className="max-w-3xl">
      <PageHeader
        title="My students"
        description={data?.route ? `${data.route.name} · ${total} student${total === 1 ? '' : 's'} confirmed` : 'Children confirmed by the school for your bus.'}
      />

      {data && (
        <div className="mb-5 flex gap-2">
          {data.months.map((m) => (
            <button
              key={m}
              onClick={() => setMonth(m)}
              className={cn(
                'rounded-2xl border px-4 py-2.5 text-sm font-semibold transition',
                m === data.month ? 'border-sky bg-sky/10 text-foreground' : 'bg-card text-muted-foreground hover:bg-accent',
              )}
            >
              {monthLabel(m)}
            </button>
          ))}
        </div>
      )}

      {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {query.isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      )}
      {data && !data.route && (
        <Card>
          <EmptyState icon="🚌" title="No route assigned" description="The school has not assigned a route to your bus yet." />
        </Card>
      )}
      {data?.route && total === 0 && (
        <Card>
          <EmptyState icon="🧒" title="No confirmed students yet" description={`Children appear here as soon as the school confirms their subscription for ${monthLabel(data.month)}.`} />
        </Card>
      )}

      <div className="space-y-4">
        {stops.map(({ stop, index, children }) => (
          <Card key={stop.id} className="overflow-hidden">
            <div className="flex items-center gap-3 border-b bg-muted/40 px-4 py-3">
              <span className="grid size-8 place-items-center rounded-full text-sm font-bold text-white" style={{ background: data?.route?.color }}>
                {index || '?'}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{stop.name}</p>
                {stop.address && <p className="truncate text-xs text-muted-foreground">{stop.address}</p>}
              </div>
              {stop.pickupTime && <span className="text-sm font-semibold text-muted-foreground tabular-nums">{stop.pickupTime}</span>}
            </div>
            <div className="divide-y">
              {children.map(({ id, student, phone }) => (
                <div key={id} className="flex items-center gap-3 px-4 py-3">
                  <UserAvatar name={student.fullName} src={student.photo} emoji="🧒" className="size-11" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold">{student.fullName}</p>
                    {student.grade && <p className="text-sm text-muted-foreground">{student.grade}</p>}
                  </div>
                  {phone && (
                    <Button asChild variant="outline" size="icon" aria-label={`Call the parents of ${student.fullName}`}>
                      <a href={`tel:${phone.replace(/[^+\d]/g, '')}`}>
                        <Phone />
                      </a>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </Page>
  );
}

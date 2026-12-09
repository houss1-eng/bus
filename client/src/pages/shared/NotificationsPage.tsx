import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff, CheckCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { Page } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton, Tabs, TabsList, TabsTrigger } from '@/components/ui/misc';
import { UNREAD_KEY, useNotifications } from '@/contexts/NotificationsContext';
import { useNow } from '@/hooks/useNow';
import { api, qs } from '@/lib/api';
import { notificationMeta } from '@/lib/labels';
import type { AppNotification, NotificationCategory, Paged } from '@/lib/types';
import { cn, formatDateTime, timeAgo } from '@/lib/utils';

type Filter = 'all' | 'unread' | NotificationCategory;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'trip', label: 'Trips' },
  { value: 'pickup', label: 'Pick-ups' },
  { value: 'alert', label: 'Alerts' },
  { value: 'announcement', label: 'News' },
];
const PAGE_SIZE = 20;

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const { unreadCount } = useNotifications();
  const now = useNow(30000);
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [confirmClear, setConfirmClear] = useState(false);

  const params = { limit, unread: filter === 'unread' ? 'true' : undefined, category: filter !== 'all' && filter !== 'unread' ? filter : undefined };
  const list = useQuery({
    queryKey: ['notifications', 'list', 'page', params],
    queryFn: () => api.get<Paged<AppNotification> & { unreadCount: number }>(`/notifications${qs(params)}`),
    placeholderData: (prev) => prev,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications', 'list'] });
    queryClient.invalidateQueries({ queryKey: UNREAD_KEY });
  };
  const markRead = useMutation({ mutationFn: (id: string) => api.patch(`/notifications/${id}/read`), onSuccess: invalidate });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/notifications/${id}`),
    onSuccess: () => {
      invalidate();
      toast.success('Notification deleted');
    },
  });
  const readAll = useMutation({
    mutationFn: () => api.post<{ updated: number }>('/notifications/read-all'),
    onSuccess: (r) => {
      invalidate();
      toast.success(r.updated ? `${r.updated} notification${r.updated === 1 ? '' : 's'} marked as read` : 'Everything is already read');
    },
  });
  const clearRead = useMutation({
    mutationFn: () => api.del<{ deleted: number }>('/notifications?onlyRead=true'),
    onSuccess: (r) => {
      invalidate();
      toast.success(`${r.deleted} read notification${r.deleted === 1 ? '' : 's'} deleted`);
    },
  });

  const items = list.data?.items ?? [];

  return (
    <Page className="max-w-3xl">
      <PageHeader
        title="Notifications"
        description={unreadCount ? `You have ${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}.` : 'You are all caught up.'}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => readAll.mutate()} disabled={!unreadCount} loading={readAll.isPending}>
              <CheckCheck /> Mark all read
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
              <Trash2 /> Clear read
            </Button>
          </>
        }
      />

      <Tabs value={filter} onValueChange={(v) => { setFilter(v as Filter); setLimit(PAGE_SIZE); }} className="mb-4">
        <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit">
          {FILTERS.map((f) => (
            <TabsTrigger key={f.value} value={f.value} className="flex-none">
              {f.label}
              {f.value === 'unread' && unreadCount > 0 && <span className="rounded-full bg-sky px-1.5 text-[10px] text-white">{unreadCount}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      )}
      {list.data && items.length === 0 && (
        <Card>
          <EmptyState icon={<BellOff className="size-7" />} title="No notifications" description={filter === 'all' ? 'Notifications about trips and your account will appear here.' : 'Nothing matches this filter.'} />
        </Card>
      )}

      {items.length > 0 && (
        <Card className={cn('divide-y overflow-hidden transition-opacity', list.isFetching && !list.isLoading && 'opacity-70')}>
          {items.map((n) => {
            const meta = notificationMeta(n.type);
            return (
              <div key={n.id} className={cn('group flex gap-3 p-4', !n.isRead && 'bg-sky/[0.04]')}>
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl text-lg', meta.tint)}>{meta.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className={cn('leading-snug', n.isRead ? 'font-medium' : 'font-bold')}>{n.title}</p>
                    <span className="shrink-0 text-xs text-muted-foreground" title={formatDateTime(n.createdAt)}>
                      {timeAgo(n.createdAt, now)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{n.message}</p>
                  <div className="mt-2 flex items-center gap-1">
                    <span className="mr-auto text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{meta.label}</span>
                    {!n.isRead && (
                      <Button variant="ghost" size="sm" onClick={() => markRead.mutate(n.id)}>
                        <CheckCheck /> Mark read
                      </Button>
                    )}
                    <Button variant="ghost" size="icon-sm" onClick={() => remove.mutate(n.id)} aria-label="Delete notification">
                      <Trash2 className="text-muted-foreground" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {list.data && list.data.total > items.length && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={() => setLimit((l) => l + PAGE_SIZE)} loading={list.isFetching}>
            Load more ({list.data.total - items.length} more)
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Delete read notifications?"
        description="All notifications you have already read will be permanently deleted. Unread ones are kept."
        confirmLabel="Delete read"
        destructive
        onConfirm={() => clearRead.mutateAsync()}
      />
    </Page>
  );
}

import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger, Skeleton } from '@/components/ui/misc';
import { UNREAD_KEY, useNotifications } from '@/contexts/NotificationsContext';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/api';
import { notificationMeta } from '@/lib/labels';
import type { AppNotification, Paged } from '@/lib/types';
import { cn, timeAgo } from '@/lib/utils';

export function NotificationBell() {
  const { unreadCount } = useNotifications();
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const now = useNow(30000);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications', 'list', 'recent'],
    queryFn: () => api.get<Paged<AppNotification>>('/notifications?limit=6'),
    enabled: open,
  });

  const readAll = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => {
      queryClient.setQueryData(UNREAD_KEY, { unreadCount: 0 });
      queryClient.invalidateQueries({ queryKey: ['notifications', 'list'] });
    },
  });
  const readOne = (n: AppNotification) => {
    if (n.isRead) return;
    api.patch(`/notifications/${n.id}/read`).then(() => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}>
          <Bell className="size-5" />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 grid min-w-4.5 place-items-center rounded-full bg-destructive px-1 text-[10px] leading-4.5 font-bold text-white ring-2 ring-card">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,24rem)] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="font-bold">Notifications</p>
          <Button variant="ghost" size="sm" onClick={() => readAll.mutate()} disabled={!unreadCount || readAll.isPending}>
            <CheckCheck /> Mark all read
          </Button>
        </div>
        <div className="thin-scroll max-h-[22rem] overflow-y-auto">
          {isLoading &&
            Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="flex gap-3 px-4 py-3">
                <Skeleton className="size-9 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
            ))}
          {data && data.items.length === 0 && <p className="px-4 py-10 text-center text-sm text-muted-foreground">You're all caught up 🎉</p>}
          {data?.items.map((n) => {
            const meta = notificationMeta(n.type);
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => readOne(n)}
                className={cn('flex w-full gap-3 px-4 py-3 text-left transition hover:bg-accent/60', !n.isRead && 'bg-sky/5')}
              >
                <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl text-base', meta.tint)}>{meta.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-start justify-between gap-2">
                    <span className={cn('text-sm leading-snug', n.isRead ? 'font-medium' : 'font-bold')}>{n.title}</span>
                    {!n.isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-sky" />}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{n.message}</span>
                  <span className="mt-1 block text-[11px] text-muted-foreground">{timeAgo(n.createdAt, now)}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="border-t p-2">
          <Button asChild variant="ghost" className="w-full" onClick={() => setOpen(false)}>
            <Link to="/notifications">View all notifications</Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

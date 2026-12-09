import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { notificationMeta } from '@/lib/labels';
import { showBrowserNotification } from '@/lib/push';
import type { AppNotification } from '@/lib/types';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';

interface NotificationsContextValue {
  unreadCount: number;
}

const NotificationsContext = createContext<NotificationsContextValue>({ unreadCount: 0 });

export const UNREAD_KEY = ['notifications', 'unread'] as const;

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { socket } = useSocket();
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: UNREAD_KEY,
    queryFn: () => api.get<{ unreadCount: number }>('/notifications/unread-count'),
    enabled: Boolean(user),
    refetchInterval: 60000,
  });

  useEffect(() => {
    if (!socket) return;
    const onNew = (n: AppNotification) => {
      queryClient.setQueryData<{ unreadCount: number }>(UNREAD_KEY, (old) => ({ unreadCount: (old?.unreadCount ?? 0) + 1 }));
      queryClient.invalidateQueries({ queryKey: ['notifications', 'list'] });
      const meta = notificationMeta(n.type);
      toast(n.title, { description: n.message, icon: <span className="text-base">{meta.icon}</span>, duration: 7000 });
      showBrowserNotification(n.title, n.message);
    };
    socket.on('notification:new', onNew);
    return () => {
      socket.off('notification:new', onNew);
    };
  }, [socket, queryClient]);

  return <NotificationsContext.Provider value={{ unreadCount: data?.unreadCount ?? 0 }}>{children}</NotificationsContext.Provider>;
}

export const useNotifications = () => useContext(NotificationsContext);

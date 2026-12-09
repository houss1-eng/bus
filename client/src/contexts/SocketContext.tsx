import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_BASE, api, tokenStore } from '@/lib/api';
import { useAuth } from './AuthContext';

interface SocketContextValue {
  socket: Socket | null;
  connected: boolean;
}

const SocketContext = createContext<SocketContextValue>({ socket: null, connected: false });

/** One authenticated Socket.IO connection per signed-in session. */
export function SocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!userId) return;
    const s = io(API_BASE || undefined, {
      // A function, so reconnections always use the current token.
      auth: (cb) => cb({ token: tokenStore.get() }),
      transports: ['websocket', 'polling'],
      // Networks that block WebSockets fall back to HTTP long-polling instead of staying offline.
      tryAllTransports: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onError = (err: Error) => {
      setConnected(false);
      // The token may have been revoked (password changed, account disabled): let the API decide.
      if (err.message === 'unauthorized') api.get('/auth/me').catch(() => {});
    };
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('connect_error', onError);
    setSocket(s);
    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('connect_error', onError);
      s.close();
      setSocket(null);
      setConnected(false);
    };
  }, [userId]);

  return <SocketContext.Provider value={{ socket, connected }}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);

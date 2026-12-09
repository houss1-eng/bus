import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError, api, tokenStore } from '@/lib/api';
import { currentFcmToken, forgetFcmToken } from '@/lib/push';
import type { User } from '@/lib/types';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  user: User | null;
  status: AuthStatus;
  /** True while the server cannot be reached during start-up. */
  offline: boolean;
  login: (email: string, password: string, remember: boolean) => Promise<User>;
  logout: (opts?: { allDevices?: boolean }) => Promise<void>;
  setUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUserState] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>(() => (tokenStore.get() ? 'loading' : 'anonymous'));
  const [offline, setOffline] = useState(false);

  // Restore the session from the stored token (retrying while the server is unreachable).
  useEffect(() => {
    if (!tokenStore.get()) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const { user } = await api.get<{ user: User }>('/auth/me');
        if (cancelled) return;
        setUserState(user);
        setStatus('authenticated');
        setOffline(false);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 0) {
          setOffline(true);
          timer = setTimeout(load, 3000);
          return;
        }
        tokenStore.clear();
        setStatus('anonymous');
      }
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Any 401 from the API (expired token, password changed elsewhere, deactivated account…)
  useEffect(() => {
    const onExpired = () => {
      setUserState(null);
      setStatus('anonymous');
      queryClient.clear();
      toast.error('Your session has ended. Please sign in again.', { id: 'session-expired' });
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [queryClient]);

  const login = useCallback(
    async (email: string, password: string, remember: boolean) => {
      const res = await api.post<{ token: string; user: User }>('/auth/login', { email, password, remember });
      queryClient.clear();
      tokenStore.set(res.token, remember);
      setUserState(res.user);
      setStatus('authenticated');
      return res.user;
    },
    [queryClient],
  );

  const logout = useCallback(
    async ({ allDevices = false }: { allDevices?: boolean } = {}) => {
      try {
        await api.post('/auth/logout', { fcmToken: currentFcmToken() ?? undefined, allDevices });
      } catch {
        // Signing out locally always works, even if the server is unreachable.
      }
      forgetFcmToken();
      tokenStore.clear();
      queryClient.clear();
      setUserState(null);
      setStatus('anonymous');
    },
    [queryClient],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, offline, login, logout, setUser: setUserState }),
    [user, status, offline, login, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** The signed-in user (only use below a protected route). */
export function useUser() {
  const { user } = useAuth();
  if (!user) throw new Error('No signed-in user');
  return user;
}

import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { LogoMark } from '@/components/common/Logo';
import { useAuth } from '@/contexts/AuthContext';
import type { Role } from '@/lib/types';
import { homeFor } from './nav';

export function SplashScreen({ message = 'Loading…' }: { message?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background">
      <div className="flex flex-col items-center gap-4">
        <LogoMark className="size-14 animate-[float_3s_ease-in-out_infinite]" />
        <p className="text-sm font-medium text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}

/** Only signed-in users (optionally of given roles) may enter; others go to sign-in. */
export function RequireAuth({ roles, children }: { roles?: Role[]; children?: ReactNode }) {
  const { status, user, offline } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <SplashScreen message={offline ? 'Connecting to the server…' : 'Loading your account…'} />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return children ?? <Outlet />;
}

/** Sign-in pages: already signed-in users go to their home. */
export function GuestOnly({ children }: { children?: ReactNode }) {
  const { status, user } = useAuth();
  if (status === 'loading') return <SplashScreen />;
  if (user) return <Navigate to={homeFor(user.role)} replace />;
  return children ?? <Outlet />;
}

export function HomeRedirect() {
  const { status, user } = useAuth();
  if (status === 'loading') return <SplashScreen />;
  return <Navigate to={user ? homeFor(user.role) : '/login'} replace />;
}

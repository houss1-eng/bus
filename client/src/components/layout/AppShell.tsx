import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { Menu, Moon, Sun } from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { Dialog, SheetContent, DialogTitle } from '@/components/ui/dialog';
import { Skeleton, Tooltip } from '@/components/ui/misc';
import { useUser } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { useNotifications } from '@/contexts/NotificationsContext';
import { useSocket } from '@/contexts/SocketContext';
import { useTheme } from '@/contexts/ThemeContext';
import { ROLE_LABEL } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { NAV, type NavItem } from './nav';
import { NotificationBell } from './NotificationBell';
import { UserMenu } from './UserMenu';

function SidebarNav({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const { unreadCount } = useNotifications();
  return (
    <nav className="flex flex-col gap-1">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
              isActive ? 'bg-sidebar-active text-white shadow-sm' : 'text-sidebar-foreground hover:bg-white/5 hover:text-white',
            )
          }
        >
          {({ isActive }) => (
            <>
              <item.icon className={cn('size-[18px] shrink-0', isActive ? 'text-sun' : 'opacity-80 group-hover:opacity-100')} />
              <span className="flex-1">{item.label}</span>
              {item.to === '/notifications' && unreadCount > 0 && (
                <span className="rounded-full bg-sun px-1.5 text-[11px] font-bold text-navy">{unreadCount}</span>
              )}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const user = useUser();
  const config = useConfig();
  return (
    <div className="flex h-full flex-col gap-6 bg-sidebar px-4 py-5">
      <Logo inverted className="px-2" />
      <div className="flex-1 overflow-y-auto">
        <p className="mb-2 px-3 text-[11px] font-bold tracking-wider text-sidebar-foreground/60 uppercase">{ROLE_LABEL[user.role]} space</p>
        <SidebarNav items={NAV[user.role]} onNavigate={onNavigate} />
      </div>
      <div className="rounded-2xl bg-white/5 p-3">
        <div className="flex items-center gap-3">
          <UserAvatar name={user.fullName} src={user.profileImage} className="size-9" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{user.fullName}</p>
            <p className="truncate text-xs text-sidebar-foreground">{config.schoolName}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ConnectionDot() {
  const { connected } = useSocket();
  return (
    <Tooltip content={connected ? 'Real-time connection active' : 'Reconnecting to real-time updates…'}>
      <span
        className={cn(
          'hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold sm:inline-flex',
          connected ? 'bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
        )}
      >
        <span className={cn('size-1.5 rounded-full', connected ? 'animate-pulse bg-green-500' : 'bg-amber-500')} />
        {connected ? 'Live' : 'Reconnecting'}
      </span>
    </Tooltip>
  );
}

function BottomNav({ items }: { items: NavItem[] }) {
  const { unreadCount } = useNotifications();
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur lg:hidden">
      <div className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${items.filter((i) => i.mobile).length}, minmax(0, 1fr))` }}>
        {items
          .filter((i) => i.mobile)
          .map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn('relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition', isActive ? 'text-sky' : 'text-muted-foreground')
              }
            >
              <item.icon className="size-5" />
              {item.short ?? item.label.split(' ')[0]}
              {item.to === '/notifications' && unreadCount > 0 && (
                <span className="absolute top-1.5 left-1/2 ml-1.5 rounded-full bg-destructive px-1.5 text-[10px] font-bold text-white">{unreadCount}</span>
              )}
            </NavLink>
          ))}
      </div>
    </nav>
  );
}

export function AppShell() {
  const user = useUser();
  const { resolved, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const hasBottomNav = user.role !== 'admin';

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="flex min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <SidebarContent />
      </aside>

      <Dialog open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-72 border-none bg-sidebar p-0 [&>button]:text-white">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <SidebarContent onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Dialog>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b bg-card/85 px-3 backdrop-blur sm:px-5">
          {!hasBottomNav && (
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
              <Menu className="size-5" />
            </Button>
          )}
          <div className="lg:hidden">
            <Logo compact={!hasBottomNav} />
          </div>
          <div className="flex-1" />
          <ConnectionDot />
          <Button variant="ghost" size="icon" onClick={toggle} aria-label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
            {resolved === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
          </Button>
          <NotificationBell />
          <UserMenu />
        </header>
        <main className={cn('flex flex-1 flex-col', hasBottomNav && 'pb-20 lg:pb-0')}>
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      {hasBottomNav && <BottomNav items={NAV[user.role]} />}
    </div>
  );
}

/** Shown while a page's code is loading. */
function PageFallback() {
  return (
    <Page className="space-y-4">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
    </Page>
  );
}

/** Standard padded page container. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto w-full max-w-7xl animate-fade-in px-4 py-6 sm:px-6 lg:px-8 lg:py-8', className)}>{children}</div>;
}

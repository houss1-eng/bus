import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, isRouteErrorResponse, RouterProvider, useRouteError } from 'react-router';
import { AppShell } from '@/components/layout/AppShell';
import { GuestOnly, HomeRedirect, RequireAuth, SplashScreen } from '@/components/layout/guards';
import { Button } from '@/components/ui/button';

// Auth
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));
const ForgotPasswordPage = lazy(() => import('@/pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/pages/auth/ResetPasswordPage'));
// Admin
const DashboardPage = lazy(() => import('@/pages/admin/DashboardPage'));
const LiveMonitorPage = lazy(() => import('@/pages/admin/LiveMonitorPage'));
const TripsPage = lazy(() => import('@/pages/admin/TripsPage'));
const TripDetailPage = lazy(() => import('@/pages/admin/TripDetailPage'));
const RoutesPage = lazy(() => import('@/pages/admin/RoutesPage'));
const RouteEditorPage = lazy(() => import('@/pages/admin/RouteEditorPage'));
const BusesPage = lazy(() => import('@/pages/admin/BusesPage'));
const StudentsPage = lazy(() => import('@/pages/admin/StudentsPage'));
const ParentsPage = lazy(() => import('@/pages/admin/ParentsPage'));
const DriversPage = lazy(() => import('@/pages/admin/DriversPage'));
const AdminNotificationsPage = lazy(() => import('@/pages/admin/AdminNotificationsPage'));
const AuditLogPage = lazy(() => import('@/pages/admin/AuditLogPage'));
const SubscriptionsPage = lazy(() => import('@/pages/admin/SubscriptionsPage'));
// Driver
const DriverHomePage = lazy(() => import('@/pages/driver/DriverHomePage'));
const DriverHistoryPage = lazy(() => import('@/pages/driver/DriverHistoryPage'));
const DriverStudentsPage = lazy(() => import('@/pages/driver/DriverStudentsPage'));
// Parent
const ParentHomePage = lazy(() => import('@/pages/parent/ParentHomePage'));
const ParentHistoryPage = lazy(() => import('@/pages/parent/ParentHistoryPage'));
const ParentSubscriptionPage = lazy(() => import('@/pages/parent/ParentSubscriptionPage'));
// Shared
const NotificationsPage = lazy(() => import('@/pages/shared/NotificationsPage'));
const ProfilePage = lazy(() => import('@/pages/shared/ProfilePage'));
const NotFoundPage = lazy(() => import('@/pages/shared/NotFoundPage'));

/** Suspense for pages rendered outside the app shell (sign-in, 404). */
const standalone = (node: ReactNode) => <Suspense fallback={<SplashScreen />}>{node}</Suspense>;

const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <HomeRedirect /> },
      {
        element: <GuestOnly />,
        children: [
          { path: '/login', element: standalone(<LoginPage />) },
          { path: '/forgot-password', element: standalone(<ForgotPasswordPage />) },
          { path: '/reset-password/:token', element: standalone(<ResetPasswordPage />) },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              {
                element: <RequireAuth roles={['admin']} />,
                children: [
                  { path: '/admin', element: <DashboardPage /> },
                  { path: '/admin/live', element: <LiveMonitorPage /> },
                  { path: '/admin/trips', element: <TripsPage /> },
                  { path: '/admin/trips/:id', element: <TripDetailPage /> },
                  { path: '/admin/routes', element: <RoutesPage /> },
                  { path: '/admin/routes/:id', element: <RouteEditorPage /> },
                  { path: '/admin/buses', element: <BusesPage /> },
                  { path: '/admin/students', element: <StudentsPage /> },
                  { path: '/admin/subscriptions', element: <SubscriptionsPage /> },
                  { path: '/admin/parents', element: <ParentsPage /> },
                  { path: '/admin/drivers', element: <DriversPage /> },
                  { path: '/admin/notifications', element: <AdminNotificationsPage /> },
                  { path: '/admin/audit', element: <AuditLogPage /> },
                ],
              },
              {
                element: <RequireAuth roles={['driver']} />,
                children: [
                  { path: '/driver', element: <DriverHomePage /> },
                  { path: '/driver/history', element: <DriverHistoryPage /> },
                  { path: '/driver/students', element: <DriverStudentsPage /> },
                ],
              },
              {
                element: <RequireAuth roles={['parent']} />,
                children: [
                  { path: '/parent', element: <ParentHomePage /> },
                  { path: '/parent/history', element: <ParentHistoryPage /> },
                  { path: '/parent/subscription', element: <ParentSubscriptionPage /> },
                ],
              },
              { path: '/notifications', element: <NotificationsPage /> },
              { path: '/profile', element: <ProfilePage /> },
            ],
          },
        ],
      },
      { path: '*', element: standalone(<NotFoundPage />) },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}

/** Last-resort error screen (render errors, or a page chunk that no longer exists after a deploy). */
function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : 'Unknown error';
  const staleChunk = /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(message);
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-6 text-center">
      <div className="max-w-md space-y-4">
        <p className="text-6xl">🛠️</p>
        <h1 className="text-2xl font-extrabold tracking-tight">{staleChunk ? 'A new version is available' : 'Something went wrong'}</h1>
        <p className="text-muted-foreground">
          {staleChunk ? 'The app was updated while it was open. Reload to continue.' : 'This screen hit an unexpected problem. Reloading usually fixes it.'}
        </p>
        {!staleChunk && <p className="rounded-xl bg-muted px-3 py-2 font-mono text-xs break-words text-muted-foreground">{message}</p>}
        <div className="flex justify-center gap-2">
          <Button onClick={() => window.location.reload()}>Reload</Button>
          <Button variant="outline" onClick={() => window.location.assign('/')}>
            Go home
          </Button>
        </div>
      </div>
    </div>
  );
}

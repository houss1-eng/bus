import '@fontsource-variable/plus-jakarta-sans';
import 'leaflet/dist/leaflet.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { TooltipProvider } from '@/components/ui/misc';
import { AuthProvider } from '@/contexts/AuthContext';
import { ConfigProvider } from '@/contexts/ConfigContext';
import { NotificationsProvider } from '@/contexts/NotificationsContext';
import { SocketProvider } from '@/contexts/SocketContext';
import { ThemeProvider, useTheme } from '@/contexts/ThemeContext';
import { ApiError } from '@/lib/api';
import App from './App';

const NO_RETRY = new Set([400, 401, 403, 404, 409, 422]);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (failures, error) => !(error instanceof ApiError && NO_RETRY.has(error.status)) && failures < 1,
    },
    mutations: { retry: false },
  },
  // Mutations report failures as a toast unless they show the error themselves (meta.silent).
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.meta?.silent) return;
      toast.error(error instanceof ApiError ? error.message : 'Something went wrong. Please try again.');
    },
  }),
});

function ThemedToaster() {
  const { resolved } = useTheme();
  return <Toaster theme={resolved} richColors closeButton position="top-right" toastOptions={{ duration: 5000 }} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ConfigProvider>
            <SocketProvider>
              <NotificationsProvider>
                <TooltipProvider delayDuration={250}>
                  <App />
                  <ThemedToaster />
                </TooltipProvider>
              </NotificationsProvider>
            </SocketProvider>
          </ConfigProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);

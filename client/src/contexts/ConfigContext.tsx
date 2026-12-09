import { createContext, useContext, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { AppConfig } from '@/lib/types';

const DEFAULT_CONFIG: AppConfig = {
  appName: 'SchoolBus Connect',
  schoolName: 'School',
  timezone: 'Africa/Tunis',
  demoMode: false,
  gps: { staleAfterSec: 45, approachMinutes: 5 },
  map: {
    tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  realtime: { transports: ['websocket', 'polling'] },
  push: { enabled: false, webConfig: null, vapidKey: null },
  email: false,
};

const ConfigContext = createContext<AppConfig>(DEFAULT_CONFIG);

export function ConfigProvider({ children }: { children: ReactNode }) {
  const { data } = useQuery({
    queryKey: ['config'],
    queryFn: () => api.get<AppConfig>('/config'),
    staleTime: Infinity,
    retry: (count) => count < 30,
    retryDelay: 2000,
  });
  return (
    <ConfigLoadedContext.Provider value={Boolean(data)}>
      <ConfigContext.Provider value={data ?? DEFAULT_CONFIG}>{children}</ConfigContext.Provider>
    </ConfigLoadedContext.Provider>
  );
}

const ConfigLoadedContext = createContext(false);

export const useConfig = () => useContext(ConfigContext);
/** True once the server's configuration has arrived (until then useConfig returns defaults). */
export const useConfigLoaded = () => useContext(ConfigLoadedContext);

import { api } from './api';
import type { AppConfig } from './types';

/**
 * Firebase Cloud Messaging (web push). Loaded lazily and only when the server
 * provides a Firebase web config + VAPID key, so the app works without Firebase.
 */
const FCM_TOKEN_KEY = 'sbc.fcmToken';

export const pushSupported = () =>
  typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext;

export const currentFcmToken = () => localStorage.getItem(FCM_TOKEN_KEY);

export async function enablePush(config: AppConfig): Promise<'granted' | 'denied' | 'unsupported' | 'unavailable'> {
  if (!pushSupported()) return 'unsupported';
  if (!config.push.enabled || !config.push.webConfig || !config.push.vapidKey) return 'unavailable';
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';

  const params = new URLSearchParams({ config: JSON.stringify(config.push.webConfig) });
  const registration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${params}`);
  const [{ initializeApp, getApps }, { getMessaging, getToken, isSupported }] = await Promise.all([
    import('firebase/app'),
    import('firebase/messaging'),
  ]);
  if (!(await isSupported())) return 'unsupported';
  const app = getApps()[0] ?? initializeApp(config.push.webConfig);
  const token = await getToken(getMessaging(app), { vapidKey: config.push.vapidKey, serviceWorkerRegistration: registration });
  if (!token) return 'denied';
  await api.post('/auth/fcm-token', { token });
  localStorage.setItem(FCM_TOKEN_KEY, token);
  return 'granted';
}

export function forgetFcmToken() {
  localStorage.removeItem(FCM_TOKEN_KEY);
}

/** Simple browser notification while the tab is open but hidden (no Firebase needed). */
export function showBrowserNotification(title: string, body: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  try {
    new Notification(title, { body, icon: '/bus-icon.svg', tag: `${title}:${body}`.slice(0, 64) });
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
  }
}

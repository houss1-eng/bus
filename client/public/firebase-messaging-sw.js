/* global importScripts, firebase */
// Firebase Cloud Messaging service worker – shows push notifications while the app is closed.
// The Firebase web config is passed by the app in the registration URL (?config=...).
importScripts('https://www.gstatic.com/firebasejs/11.10.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging-compat.js');

const params = new URL(self.location.href).searchParams;
let config = null;
try {
  config = JSON.parse(params.get('config') || 'null');
} catch {
  config = null;
}

if (config) {
  firebase.initializeApp(config);
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    const title = payload.notification?.title || payload.data?.title || 'SchoolBus Connect';
    const body = payload.notification?.body || payload.data?.message || '';
    self.registration.showNotification(title, {
      body,
      icon: '/bus-icon.svg',
      badge: '/bus-icon.svg',
      data: { url: payload.data?.url || '/' },
    });
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

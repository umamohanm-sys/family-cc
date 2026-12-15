/* Push notifications for Functional Family. Loaded into the generated service worker. */
/* eslint-disable no-restricted-globals */

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Functional Family';
  const conversation = data.conversation || 'family';

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const watching = windows.some((c) => c.focused && c.visibilityState === 'visible');
      // Safari expects every push to show a notification; other browsers allow
      // skipping it while the app is open and in front.
      const ua = self.navigator.userAgent;
      const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|Android|CriOS|FxiOS/.test(ua);
      if (watching && !isSafari) return;
      await self.registration.showNotification(title, {
        body: data.body || '',
        tag: data.tag || `chat-${conversation}`,
        renotify: true,
        icon: '/icons/icon-192.png',
        data: { conversation },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const conversation = (event.notification.data && event.notification.data.conversation) || 'family';
  const url = `/?chat=${encodeURIComponent(conversation)}`;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const client = windows.find((c) => new URL(c.url).origin === self.location.origin);
      if (client) {
        await client.focus();
        client.postMessage({ type: 'open-chat', conversation });
        return;
      }
      await self.clients.openWindow(url);
    })()
  );
});

// Notifications on this device (Web Push): shows an alert the daemon sent, and a tap opens the
// agent it is about. Nothing else: it doesn't cache or intercept the page's requests.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let m = {};
  try {
    m = e.data?.json() ?? {};
  } catch {
    m = { body: e.data?.text() ?? '' };
  }
  e.waitUntil(
    self.registration.showNotification(m.title || 'AI Agent Manager', {
      body: m.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      // One per agent: a newer alert about it replaces the last instead of piling up.
      tag: m.tag || undefined,
      renotify: Boolean(m.tag),
      data: { url: m.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.registration.scope).href;
  e.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const page = open.find((c) => new URL(c.url).origin === self.location.origin);
      if (page) {
        // The page goes to the agent itself (no reload), then comes to the front.
        page.postMessage({ agentmgr: 'open', url });
        return page.focus();
      }
      return self.clients.openWindow(url);
    })(),
  );
});

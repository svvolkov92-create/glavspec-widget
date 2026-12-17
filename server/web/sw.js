// Makes the web version installable on a phone's home screen; the data are not cached here (the page keeps its own copy).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

// 4.90: push notifications from the Сервер Пульта (server/pult-push.js). When Пульт is open in front, its own
// counters and sounds already tell — nothing is shown; otherwise one notification per conversation (a newer one of
// the same conversation replaces it).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some(w => w.visibilityState === 'visible' && w.focused)) return;
    await self.registration.showNotification(d.title || 'Пульт', {
      body: d.body || '', tag: d.tag || 'pult', renotify: true, icon: 'icon-192.png', badge: 'icon-192.png', data: { target: d.target || '' },
    });
  })());
});
// A tap opens Пульт on that conversation or task: the open window if there is one, otherwise a new one.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = String(e.notification.data?.target || '');
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find(x => x.visibilityState === 'visible') || wins[0];
    if (w) { await w.focus().catch(() => {}); w.postMessage({ pultOpen: target }); return; }
    await self.clients.openWindow('./' + (target ? '#open=' + encodeURIComponent(target) : ''));
  })());
});

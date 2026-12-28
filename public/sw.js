// Abre al instante y sin conexión: guarda la app y los horarios; el directo nunca se guarda.
const C = 'tximista-10', SHELL = ['./', 'app.css', 'core.js', 'cars.js', 'map.js', 'app.js', 'sans.woff2', 'icon.svg', 'manifest.webmanifest', 'data/net.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x !== 'horarios').map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match(e.request), net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; } return net;
  }));
});
// Notificaciones con la app cerrada
self.addEventListener('push', e => { const d = e.data?.json() || {}; e.waitUntil(self.registration.showNotification(d.title || 'Tximista', { body: d.body, tag: d.tag, icon: 'icon-192.png', data: d.url, vibrate: [200, 100, 200] })); });
self.addEventListener('notificationclick', e => { e.notification.close(); const u = new URL('./' + (e.notification.data || ''), self.registration.scope).href; e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => (l[0] ? l[0].navigate(u).then(c => c?.focus()) : self.clients.openWindow(u)))); });

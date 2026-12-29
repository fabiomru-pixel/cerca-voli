// La rete ha la precedenza: gli aggiornamenti arrivano subito, la copia serve solo offline.
const CACHE = 'app-v4';
const FILES = ['/', '/app.css', '/app.js', '/logic.js', '/kiwi.js', '/lastminute.js', '/edreams.js', '/compagnie.js', '/airports.js', '/manifest.webmanifest', '/icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('app-') && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then((x) => x.put(e.request, c))); } return r; })
    .catch(async () => (await caches.match(e.request)) || (e.request.mode === 'navigate' ? caches.match('/') : Response.error())));
});
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let n = { title: 'Cerca Voli', text: 'Notifiche attive. Ti avviso qui quando un prezzo scende.' };
    try {
      const dev = await (await (await caches.open('segreto')).match('/_dev')).text();
      const r = await fetch('/api/watches', { headers: { 'x-device': dev } });
      const a = (await r.json()).alerts?.[0];
      if (a && Date.now() - a.t < 2 * 864e5) n = a;
    } catch { n = { title: 'Cerca Voli', text: 'Novità sui tuoi avvisi: apri l’app.' }; }
    await self.registration.showNotification(n.title, { body: n.text, icon: '/icons/icon-192.png', tag: 'prezzi', renotify: true });
  })());
});
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.openWindow('/#avvisi')); });

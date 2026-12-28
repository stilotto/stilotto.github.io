// Network first so a push shows up right away; the cache only serves when offline.
const C = 'daily-plate-2', FILES = ['./', 'app.js', 'food-art.js', 'style.css', 'foods.json', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || (u.origin !== location.origin && !/^fonts\./.test(u.host))) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; })
    .catch(() => caches.open(C).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || Response.error())));
});

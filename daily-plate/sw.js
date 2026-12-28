// Network first so a push shows up right away; the cache only serves when offline.
// On every release bump V here and the ?v= numbers in index.html, so a page never pairs with an older stylesheet or script.
const V = 6, C = 'daily-plate-' + V, FILES = ['./', 'app.js', 'scan.js', 'food-art.js', 'style.css', 'foods.json', 'chains.json', 'brands.json', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('daily-plate-') && k !== C).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), own = u.origin === location.origin;
  if (e.request.method !== 'GET' || (!own && !/^fonts\./.test(u.host))) return;
  const id = own ? u.origin + u.pathname : u.href;       // one copy per file, whatever its ?v=
  e.respondWith(fetch(e.request, own ? { cache: 'no-cache' } : {}).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(id, k))); } return r; })
    .catch(() => caches.open(C).then(c => c.match(id)).then(r => r || Response.error())));
});

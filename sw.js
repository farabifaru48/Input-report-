/* Network first: online = latest files, offline = saved copy */
const CACHE = 'dsf-app-network-first-v1';
const FILES = ['./', './index.html', './app.js', './style-search.js', './styles.css', './manifest.json', './logo.jpg'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) =>
    Promise.all(FILES.map((f) => cache.add(new Request(f, { cache: 'reload' })).catch(() => {})))
  ));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(req.url, { cache: 'no-cache' });
      if (fresh.ok) await cache.put(req, fresh.clone()).catch(() => {});
      return fresh;
    } catch (err) {
      const saved = await cache.match(req, { ignoreSearch: true });
      if (saved) return saved;
      throw err;
    }
  })());
});

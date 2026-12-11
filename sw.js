// Меняй VERSION при изменении состава PRECACHE — старые кэши удалятся при активации.
const VERSION = 2;
const CACHE = 'training-v' + VERSION;
const PRECACHE = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'data/exercises.json',
  'data/complexes.json',
  'data/macrocycles/index.json',
];

// Файлы макроциклов берём из индекса, чтобы план открывался без сети с первого запуска.
async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(PRECACHE);
  const index = await (await cache.match('data/macrocycles/index.json')).json();
  await cache.addAll(index.map((m) => 'data/macrocycles/' + m.file));
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('training-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Stale-while-revalidate: отдаём из кэша сразу, в фоне обновляем.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const network = caches.open(CACHE).then((cache) => fetch(e.request)
    .then((res) => (res.ok ? cache.put(e.request, res.clone()).then(() => res) : res)));
  e.waitUntil(network.catch(() => {}));
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true, cacheName: CACHE })
      .then((cached) => cached || network),
  );
});

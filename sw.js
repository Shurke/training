// Меняй VERSION при изменении состава PRECACHE — старые кэши удалятся при активации.
const VERSION = 5;
const CACHE = 'training-v' + VERSION;
const PRECACHE = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'strength.js',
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
  const fresh = (u) => new Request(u, { cache: 'reload' }); // мимо HTTP-кэша, иначе новая версия может закэшировать старые файлы
  await cache.addAll(PRECACHE.map(fresh));
  const index = await (await cache.match('data/macrocycles/index.json')).json();
  await cache.addAll(index.map((m) => fresh('data/macrocycles/' + m.file)));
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

// Файл изменился, если поменялись ETag, Last-Modified или размер.
const stamp = (r) => r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length');
let notified = false;
async function notifyUpdate() {
  if (notified) return;
  notified = true;
  for (const c of await self.clients.matchAll()) c.postMessage({ type: 'updated' });
}

// Stale-while-revalidate: отдаём из кэша сразу, в фоне обновляем и сообщаем странице, если что-то поменялось.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const network = caches.open(CACHE).then(async (cache) => {
    const res = await fetch(e.request.url, { cache: 'no-cache' }); // условный запрос: 304, если ничего не менялось
    if (!res.ok) return res;
    const old = await cache.match(e.request, { ignoreSearch: true });
    await cache.put(e.request, res.clone());
    if (old && stamp(old) !== stamp(res) && !url.pathname.includes('/icons/')) notifyUpdate();
    return res;
  });
  e.waitUntil(network.catch(() => {}));
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true, cacheName: CACHE })
      .then((cached) => cached || network),
  );
});

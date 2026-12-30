// Sparar hela spelet i mobilen. VERSION skrivs av `npm run bygg`, ändra den inte för hand.
const VERSION = 'bf36371c55';
const CACHE = 'sudoku-' + VERSION;
// Startsidan sparas som './' och inte 'index.html': vissa webbhotell omdirigerar index.html, och
// Safari vägrar visa ett omdirigerat svar offline.
const FILES = [
  './', 'style.css', 'app.js', 'engine.js', 'puzzles.js', 'manifest.webmanifest',
  'ikoner/180.png', 'ikoner/192.png', 'ikoner/512.png', 'ikoner/512-mask.png',
];

const store = async files => {
  const cache = await caches.open(CACHE);
  await cache.addAll(files.map(f => new Request(f, { cache: 'reload' })));
};
const missing = async () => {
  const cache = await caches.open(CACHE);
  const hits = await Promise.all(FILES.map(f => cache.match(f)));
  return FILES.filter((_, k) => !hits[k]);
};

self.addEventListener('install', e => { e.waitUntil(store(FILES).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    // Bara våra egna gamla versioner: andra appar på samma adress har egna cachar.
    for (const k of await caches.keys()) if (k.startsWith('sudoku-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
// Appen frågar om allt verkligen ligger sparat. Saknas något hämtas det igen innan svaret blir ja.
self.addEventListener('message', e => {
  if (e.data !== 'status') return;
  e.waitUntil((async () => {
    let gone = await missing();
    if (gone.length) { try { await store(gone); } catch {} gone = await missing(); }
    e.ports[0].postMessage({ ready: gone.length === 0, version: VERSION });
  })());
});

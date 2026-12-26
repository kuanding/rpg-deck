/* RPG Deck service worker: cache-first app shell for offline use.
   Bump CACHE when shipping changes so users get the new version. */
const CACHE = 'rpg-deck-v3-54-0';
const ASSETS = [
  './',
  'index.html',
  'css/styles.css',
  'js/app.js',
  'js/theme-init.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'locales/en.json',
  'locales/zh-TW.json',
  'locales/zh-CN.json',
  'locales/ja.json',
  'locales/ko.json',
  'locales/th.json',
  'nautilus/index.html',
  'nautilus/app.js',
  'nautilus/styles.css',
  'nautilus/translations.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(
      // GitHub Pages lets browsers reuse files for 10 minutes. Without
      // 'reload' a new version could be installed from those old files.
      ASSETS.map((url) => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // Never intercept cross-origin requests (e.g. online card translation).
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(event.request.url, { cache: 'no-cache' }).then((res) => {
        if (res.ok && new URL(event.request.url).origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return res;
      }).catch(() => cached);
      // Cache-first for instant/offline loads; refresh in the background.
      return cached || network;
    })
  );
});

// Service worker: caches the app shell so it runs fully offline.
// Bump CACHE whenever any file below changes, so phones pick up the update.
const CACHE = 'keuangan-v1.6.1';
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/config.js',
  './js/theme.js',
  './js/db.js',
  './js/repo.js',
  './js/ui.js',
  './js/plan.js',
  './js/reports.js',
  './js/charts.js',
  './js/goals.js',
  './js/lock.js',
  './js/views/common.js',
  './js/views/home.js',
  './js/views/transactions.js',
  './js/views/accounts.js',
  './js/views/categories.js',
  './js/views/more.js',
  './js/views/txform.js',
  './js/views/budgets.js',
  './js/views/recurring.js',
  './js/views/reports.js',
  './js/views/goals.js',
  './js/views/security.js',
  './js/views/tags.js',
  './js/views/calendar.js',
  './js/tags.js',
  './js/credit.js',
  './js/views/credit.js',
  './js/vendor/sql-wasm-browser.js',
  './js/vendor/sql-wasm-browser.wasm',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('keuangan-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The page asks the new version to take over when the user taps "Reload".
self.addEventListener('message', (e) => {
  if (e.data === 'skip-waiting') self.skipWaiting();
});

// Cache-first for our own files; never touches anything else.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Local development: always fetch fresh files, fall back to the cache when offline.
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(e.request).catch(() =>
        e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()
      );
    })
  );
});

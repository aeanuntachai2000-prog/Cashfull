/* Cashfull service worker: offline app shell. Bump VERSION on every release.
   Install fetches with cache:'reload' so a new version never fills its cache with files the browser cached earlier. */
const VERSION = 'cashfull-v1.11.0';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/engine.js', 'js/store.js', 'js/xlsx.js', 'js/io.js', 'js/inbox.js', 'js/sheets.js', 'js/sync.js', 'js/app.js', 'js/space.js', 'js/orbit.js', 'template.xlsx',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // fonts: cache as they come
  if (url.hostname.endsWith('googleapis.com') || url.hostname.endsWith('gstatic.com')) {
    e.respondWith(caches.open(VERSION).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { c.put(e.request, r.clone()); return r; }).catch(() => hit))));
    return;
  }
  if (url.origin !== location.origin) return;
  // app shell: cache first, fall back to network, then to index for navigations
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).catch(() => (e.request.mode === 'navigate' ? caches.match('index.html') : undefined))));
});

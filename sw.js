// Service worker minimal — cache-first sur le coeur du jeu
const CACHE = 'startup-empire-v1';
const CORE = [
  '/startup-empire/',
  '/startup-empire/index.html',
  '/startup-empire/game.js',
  '/startup-empire/style.css',
  '/startup-empire/manifest.json',
  '/startup-empire/assets/cover.jpg',
  '/startup-empire/assets/icon-192.png',
  '/startup-empire/assets/icon-512.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok && e.request.url.startsWith(self.location.origin)) {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
      }
      return res;
    }))
  );
});

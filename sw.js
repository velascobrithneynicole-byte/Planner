// Minimal Service Worker to enable "Install App" on mobile & desktop
const CACHE_NAME = 'life-planner-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Network-first strategy so Firebase sync & updates always stay fresh
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
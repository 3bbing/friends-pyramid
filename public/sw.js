const CACHE = 'friends-pyramid-v2-1';
const ASSETS = ['/', '/app.js', '/style.css', '/manifest.webmanifest', '/privacy.html', '/icons/icon.svg',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(
  keys.filter(k => k.startsWith('friends-pyramid-') && k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  // Only public shell resources. Room data and write requests always go to the server.
  if (request.method !== 'GET' || url.origin !== self.location.origin || !ASSETS.includes(url.pathname) || url.search) return;
  event.respondWith(fetch(request).catch(async () => (await caches.match(url.pathname)) || Response.error()));
});

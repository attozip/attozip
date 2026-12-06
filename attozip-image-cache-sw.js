/* Attozip Cloudinary image cache.
 *
 * Cache-first for Cloudinary image requests:
 * - First visit: fetch once from Cloudinary and store in Cache Storage.
 * - Normal refresh/navigation: serve the stored response locally.
 * - Browser hard reload: Chrome bypasses this worker for that reload.
 *
 * Only public image responses from res.cloudinary.com are cached.
 */
const CACHE_NAME = 'attozip-cloudinary-images-v1';
const CLOUDINARY_ORIGIN = 'https://res.cloudinary.com';

self.addEventListener('install', event => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(
      cacheNames
        .filter(name => name.startsWith('attozip-cloudinary-images-') && name !== CACHE_NAME)
        .map(name => caches.delete(name))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.destination !== 'image') return;

  const url = new URL(request.url);
  if (url.origin !== CLOUDINARY_ORIGIN || !url.pathname.includes('/image/upload/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Cache-first is intentional: normal refreshes must not contact
    // Cloudinary again for URLs that have already been stored locally.
    const cached = await cache.match(request);
    if (cached) return cached;

    const response = await fetch(request);
    if (response && (response.ok || response.type === 'opaque')) {
      try {
        await cache.put(request, response.clone());
      } catch (error) {
        // A storage quota/eviction error must never break image display.
        console.warn('Attozip could not store a Cloudinary image locally:', error);
      }
    }
    return response;
  })().catch(async error => {
    const cache = await caches.open(CACHE_NAME);
    const fallback = await cache.match(request);
    if (fallback) return fallback;
    throw error;
  }));
});

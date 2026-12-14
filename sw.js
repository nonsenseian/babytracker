// BabyTracker Offline Service Worker (Hardened Same-Origin Static-Only Cache)
const CACHE_NAME = 'babytracker-v4.4-offline';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.svg',
  './icon-512.svg'
];
const STATIC_ASSET_REGEX = /\.(?:html|js|mjs|css|svg|png|ico|json|woff2?)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE).catch((err) => {
        console.warn('[BabyTracker SW] Pre-caching asset failed (non-fatal):', err);
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Purge all older caches (reclaims any stale/bloated CacheStorage without touching localStorage logs)
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  let url;
  try {
    url = new URL(event.request.url);
  } catch {
    return;
  }

  // Strictly ignore all cross-origin requests (e.g., ntfy.sh SSE streams, Google Fonts)
  if (url.origin !== self.location.origin) return;

  // Never intercept Server-Sent Events or streaming requests
  const acceptHeader = event.request.headers.get('accept') || '';
  if (acceptHeader.includes('text/event-stream')) return;

  const isNavigation = event.request.mode === 'navigate';
  const isStaticAsset = STATIC_ASSET_REGEX.test(url.pathname) || url.pathname.endsWith('/');
  if (!isNavigation && !isStaticAsset) return;

  // Normalize navigation cache key (strip ?room=... query params to avoid duplicate cached pages)
  const cacheKey = isNavigation ? './index.html' : url.pathname;

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        const contentType = networkResponse.headers.get('content-type') || '';
        const isSafeToCache =
          networkResponse &&
          networkResponse.status === 200 &&
          networkResponse.type === 'basic' &&
          !contentType.includes('text/event-stream');

        if (isSafeToCache) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(cacheKey, responseToCache).catch(() => { });
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(cacheKey).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          if (isNavigation) {
            return caches.match('./index.html');
          }
        });
      })
  );
});

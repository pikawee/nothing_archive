const HTML_CACHE = 'na-runtime-html-v1';
const ASSET_CACHE = 'na-runtime-assets-v1';
const MAX_HTML_ENTRIES = 60;
const MAX_ASSET_ENTRIES = 120;

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}

async function networkFirst(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
      void trimCache(cacheName, maxEntries);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return Response.error();
  }
}

async function staleWhileRevalidate(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then((response) => {
      if (response.ok) {
        void cache.put(request, response.clone()).then(() => trimCache(cacheName, maxEntries));
      }
      return response;
    })
    .catch(() => cached);
  return cached || networkPromise;
}

export default function swCustom(params) {
  const activeCaches = new Set([HTML_CACHE, ASSET_CACHE]);

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('na-runtime-') && !activeCaches.has(key))
            .map((key) => caches.delete(key))
        )
      )
    );
  });

  if (!params || !params.offlineMode) return;

  self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname === '/sw.js' || url.pathname === '/manifest.json') return;

    if (request.mode === 'navigate') {
      event.respondWith(networkFirst(request, HTML_CACHE, MAX_HTML_ENTRIES));
      return;
    }

    if (
      url.pathname.startsWith('/assets/js/') ||
      url.pathname.startsWith('/assets/css/') ||
      url.pathname.startsWith('/fonts/') ||
      url.pathname.startsWith('/img/')
    ) {
      event.respondWith(staleWhileRevalidate(request, ASSET_CACHE, MAX_ASSET_ENTRIES));
    }
  });
}

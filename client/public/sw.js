const CACHE_NAME = 'moonlit-anime-shell-v21-cinema-pwa';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache
          .addAll([
            '/',
            '/manifest.webmanifest',
            '/favicon.svg',
            '/icon-192.png',
            '/icon-512.png',
            '/logo-horizontal-white.svg',
            '/logo-symbol-white.svg',
          ])
          .catch(() => {})
      )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (url.origin !== self.location.origin) return;

  // Cache-first for immutable hashed Vite /assets/* chunks, strictly rejecting HTML fallbacks
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            const ct = res.headers.get('content-type') || '';
            if (res && res.status === 200 && !ct.includes('text/html')) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {});
            }
            return res;
          })
      )
    );
    return;
  }

  // Network-first with cache fallback for HTML shell and static assets
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(request).then((r) => {
          if (r) return r;
          if (request.mode === 'navigate') return caches.match('/');
          return new Response('', { status: 503, statusText: 'Offline' });
        })
      )
  );
});

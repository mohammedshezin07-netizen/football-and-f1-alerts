const SW_VERSION = 'v2.1.0';
const CACHE_NAME = `apex_pitch_${SW_VERSION}_shell`;
const STATIC_ASSETS_CACHE = `apex_pitch_${SW_VERSION}_assets`;
const ACTIVE_CACHES = new Set([CACHE_NAME, STATIC_ASSETS_CACHE]);

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
];

// Install: pre-cache lightweight app shell & activate immediately
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS).catch(() => {}))
  );
});

// Activate: purge ALL caches from previous versions and claim open clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!ACTIVE_CACHES.has(key)) {
              return caches.delete(key);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// Handle manual OTA update & cache-clear commands from the app
self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
  }
});

// Fetch routing:
// 1. NEVER intercept non-GET or cross-origin requests (ESPN, OpenF1, Jolpica, Wikipedia, proxies).
// 2. NEVER cache sw.js or manifest.json (always fetch fresh).
// 3. Cache-First for hashed Vite build assets (/assets/*).
// 4. Network-First (no-store) for navigation / index.html, falling back to cache only when offline.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Strictly ignore all cross-origin requests (APIs, CDNs, proxies)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never serve stale sw.js or manifest.json from SW cache
  if (url.pathname === '/sw.js' || url.pathname === '/manifest.json') {
    return;
  }

  // Cache-First for content-hashed Vite assets (/assets/*)
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(STATIC_ASSETS_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              cache.put(request, response.clone()).catch(() => {});
            }
            return response;
          });
        })
      )
    );
    return;
  }

  // Network-First for HTML navigations & app shell
  if (
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html'
  ) {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' }))
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put('/index.html', copy).catch(() => {});
            });
          }
          return networkResponse;
        })
        .catch(() =>
          caches.match(request).then((cached) => {
            if (cached) return cached;
            return caches.match('/index.html').then((fallback) => {
              return fallback || new Response('Offline', { status: 503, statusText: 'Offline' });
            });
          })
        )
    );
    return;
  }

  // Default Network-First for remaining lightweight same-origin static files
  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, copy).catch(() => {});
          });
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(request).then((cached) => {
          return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
        })
      )
  );
});

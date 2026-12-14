const CACHE_NAME = 'pore-shell-v3';
const FONT_CACHE_NAME = 'pore-fonts-v1';
const PRECACHE_URLS = [
  /* build-assets */
  '/',
  '/index.html',
  '/theme-init.js',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)),
  );
});

self.addEventListener('activate', (event) => {
  const keep = new Set([CACHE_NAME, FONT_CACHE_NAME]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith('pore-shell-') && !keep.has(key)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Cache Google Fonts stylesheets & font files for offline typography
  if (url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(FONT_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && (res.ok || res.type === 'opaque')) {
            void cache.put(req, res.clone());
          }
          return res;
        } catch {
          return Response.error();
        }
      }),
    );
    return;
  }

  if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            void caches.open(FONT_CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          return cached ?? Response.error();
        }),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/__pore_') ||
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/@react-refresh') ||
    url.pathname.startsWith('/src/')
  ) {
    return;
  }

  // Keep navigations and chunks on the same build until all old tabs close.
  if (req.mode === 'navigate' || PRECACHE_URLS.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE_NAME).then(async cache =>
      (await cache.match(req.mode === 'navigate' ? '/index.html' : url.pathname)) ?? fetch(req)
    ));
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        const cc = (res.headers.get('cache-control') || '').toLowerCase();
        if (res && res.ok && res.type === 'basic' && !cc.includes('no-store')) {
          const copy = res.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (req.mode === 'navigate') {
          const fallback = await caches.match('/index.html');
          if (fallback) return fallback;
        }
        return Response.error();
      }),
  );
});

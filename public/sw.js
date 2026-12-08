const COVER_CACHE = 'ebookbd-media-v1';
const FONT_CACHE = 'ebookbd-fonts-v1';
const MAX_MEDIA_ITEMS = 160;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== COVER_CACHE && k !== FONT_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      await Promise.all(keys.slice(0, keys.length - maxItems).map((k) => cache.delete(k)));
    }
  } catch {
    // ignore trim errors
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept API routes, auth endpoints, REST/RPC Supabase calls, or dev assets
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/rest/') ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/functions/') ||
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/src/')
  ) {
    return;
  }

  // Google Fonts: Cache-First with background refresh
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(FONT_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => hit);
        return hit || networkPromise;
      })
    );
    return;
  }

  // Book covers & avatars from Supabase public storage: Stale-While-Revalidate
  const isStorageImage =
    url.pathname.includes('/storage/v1/object/public/') &&
    (req.destination === 'image' || /\.(webp|png|jpe?g|avif)$/i.test(url.pathname));

  if (isStorageImage) {
    event.respondWith(
      caches.open(COVER_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        const fetchPromise = fetch(req)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(req, res.clone());
              trimCache(COVER_CACHE, MAX_MEDIA_ITEMS);
            }
            return res;
          })
          .catch(() => hit);
        return hit || fetchPromise;
      })
    );
  }
});

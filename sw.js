// Dryft service worker.
//  1. App shell (index.html + the hashed JS/CSS from the build) is precached, so the app opens with no signal.
//  2. Same-origin pages: network first but only waits 3 s (flood-time networks are slow), then falls back to cache.
//  3. CARTO base-map tiles the person actually looked at are kept (capped), so familiar areas still draw offline.
//     tile.openstreetmap.org is deliberately NOT cached: OSM's tile policy forbids offline use of its servers.
//  Never cached: weather, routing, radar, geocoding and Supabase calls. The app handles its own data
//  and labels it honestly, so nothing stale is shown as live.
const SHELL = 'dryft-shell-v3';
const TILES = 'dryft-tiles-v1';
const TILE_HOSTS = ['basemaps.cartocdn.com'];
const TILE_MAX = 2500; // roughly 40–60 MB, fine for a phone

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL).then(async c => {
    await c.addAll(['/', '/favicon.svg', '/manifest.webmanifest']);
    // The first page load happened before this worker existed, so fetch the build's hashed assets ourselves.
    const html = await (await c.match('/')).text();
    await c.addAll([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]));
  }));
});

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), ms))]);

async function tile(req) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  try {
    // re-request in CORS mode: an <img> request is "opaque", and opaque responses are costly to store
    const res = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
    if (res.ok) {
      cache.put(req.url, res.clone());
      cache.keys().then(ks => { if (ks.length > TILE_MAX + 100) ks.slice(0, 100).forEach(k => cache.delete(k)); }); // drop oldest
    }
    return res;
  } catch {
    return fetch(req).catch(() => Response.error()); // host without CORS headers: just pass through, don't store
  }
}

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (TILE_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h))) return e.respondWith(tile(r));
  if (u.origin !== location.origin) return;

  if (u.pathname.startsWith('/assets/')) { // hashed filenames never change: cache first
    return e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => {
      if (res.ok) { const x = res.clone(); caches.open(SHELL).then(c => c.put(r, x)); }
      return res;
    })));
  }
  e.respondWith(timeout(fetch(r), 3000).then(res => {
    if (res.ok) { const x = res.clone(); caches.open(SHELL).then(c => c.put(r, x)); }
    return res;
  }).catch(() => caches.match(r).then(m => m || caches.match('/'))));
});

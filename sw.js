// Keeps the launcher working offline and picks up new versions automatically.
const CACHE = 'launcher-v1';
const HOME = new URL('./', self.location).href;
const CORE = [HOME, 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});


// Get the newest launcher page from the internet and save it for offline use.
async function refreshHome() {
  const cache = await caches.open(CACHE);
  const r = await fetch(HOME, { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  await cache.put(HOME, r.clone());
  return r;
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const isHome = req.mode === 'navigate' || url.href === HOME || url.href === HOME + 'index.html';
  if (isHome) {
    // Online: use the newest version. Slow or offline: open the saved copy right away.
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(HOME);
      const net = refreshHome();
      if (!saved) return net.catch(() => new Response('<h1>You are offline</h1><p>Open this app once while online so it can save itself.</p>', { headers: { 'Content-Type': 'text/html' } }));
      const timeout = new Promise(res => setTimeout(() => res(null), 4000));
      const fresh = await Promise.race([net.catch(() => null), timeout]);
      if (fresh) return fresh;
      e.waitUntil(net.catch(() => {}));
      return saved;
    })());
    return;
  }
  // Small files (icons, app info): use the saved copy, and refresh it in the background.
  const update = fetch(req, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(req, copy))); }
    return r;
  });
  e.respondWith(caches.match(req).then(hit => {
    if (hit) { e.waitUntil(update.catch(() => {})); return hit; }
    return update;
  }));
});

// An open window asks: is there a newer version than the one I'm showing?
self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'check') return;
  e.waitUntil(refreshHome().then(r => r.text()).then(html => {
    const m = html.match(/<meta name="launcher-build" content="([^"]*)"/);
    if (m && m[1] !== e.data.build && e.source) e.source.postMessage({ type: 'update-ready' });
  }).catch(() => {}));
});

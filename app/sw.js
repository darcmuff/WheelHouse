// OpTrack service worker. Bump CACHE on every release.
const CACHE='optrack-v520';
// Caches from earlier app names, deleted on update. Only the service-worker cache: your data and settings are untouched.
const LEGACY = ['wheelhouse-'];
const SHELL = './index.html'; // the app itself (served at /app/); '/' is now the landing page
// Logo SVGs carry ?v=N (bump with the pages that reference them when their colour changes) so a new page never pairs with an old cached logo.
// import-vision.js (screenshot import) and import-parsers.js are not in STATIC: the SW must not fetch it at install. It is loaded with dynamic import() on file pick and then stored by the network-first code fetch handler below (runtime cache only).
const STATIC = [SHELL, './landing.html', './start.html', './manifest.json', './brand.js', './wc-brand.js', './demo.js', './popular.js', './delta.js', './spreads-math.js', './ledger.js', './entitlement.js', './analytics.js', './x-pixel.js', './app.css', './app.js', './sw-update.js', './legal.html', './nunito-900.woff2', './urbanist-var.woff2', './favicon.ico', './apple-touch-icon.png', './icon-192.png', './icon-512.png', './icon-maskable-192.png', './icon-maskable-512.png', './logo-mark.svg?v=372', './logo-horizontal.svg?v=372', './brand/index.json', './brand/overrides.json', './brand/top250-options.json'];

self.addEventListener('message', e => {
  var d = e.data || {};
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
  if (d.type === 'VERSION' && e.ports && e.ports[0]) e.ports[0].postMessage({ cache: CACHE });
});

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => (k.startsWith('optrack-') || LEGACY.some(p => k.startsWith(p))) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Never touch: other origins (Firebase, Firestore, Google auth, CDNs, quote APIs), Netlify functions, /api, /__/ (Firebase auth helper).
function bypass(req, url) {
  if (req.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.startsWith('/.netlify/') || url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/')) return true;
  if (url.pathname.endsWith('/sw.js')) return true;
  // v517: static SEO guides, sitemap and robots are plain files; never let the navigation fallback serve the app shell for them.
  if (SEO_STATIC.test(url.pathname)) return true;
  return false;
}

const SEO_STATIC = /^\/(?:options-wheel-tracker|rolled-options-tracker|robinhood-options-tracker|pmcc-tracker)(?:\.html|\/|\/index\.html)?$|^\/(?:sitemap\.xml|robots\.txt)$|^\/guides\//;

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (bypass(req, url)) return;
  const isPage = req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html');
  if (isPage) {
    // Network first so updates always arrive; fall back to cached shell offline.
    // Only the app itself is stored as the shell (the landing and legal pages must not replace it).
    const shell = /^\/(app\/?|app\/index\.html|index\.html)$/.test(url.pathname);
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
      if (res && res.ok && shell) { const c = res.clone(); caches.open(CACHE).then(x => x.put(SHELL, c)); }
      return res;
    }).catch(() => shell ? caches.match(SHELL) : caches.match(req, { ignoreSearch: true }).then(r => r || caches.match(SHELL))));
    return;
  }
  // Brand data (overrides, index, shards) changes between deploys without a SW bump: network first, cache only for offline.
  if (url.pathname.startsWith('/brand/') && url.pathname.endsWith('.json')) {
    e.respondWith(fetch(req).then(res => {
      if (res && res.ok && res.type === 'basic') { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  // v520: every same-origin app script and stylesheet is network first (revalidated, never a stale HTTP-cache copy).
  // The cached copy is used only when offline or the network fails.
  if (/\.(?:js|css)$/.test(url.pathname)) {
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
      if (res && res.ok && res.type === 'basic') { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  // Cache first for same-origin static assets.
  // Fonts, icons, SVGs and images stay cache first.
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res && res.ok && res.type === 'basic') { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); }
    return res;
  })));
});

if (typeof module !== 'undefined') module.exports = { bypass, CACHE, SEO_STATIC };

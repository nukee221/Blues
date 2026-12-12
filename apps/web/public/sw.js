/* Scorecard service worker: lets a scorer reload /c/<code>, and a player their everyday round /rounds/<id>, with no
 * signal (Terry, Dec 2026: Android showed its offline dinosaur on the round page). Registered twice, scopes /c/ and
 * /rounds/; the cache is shared.
 * Network-first (3 s timeout, then the cache) for /c/<code> page loads and same-origin
 * /_next/static/* assets. Nothing else is cached or intercepted (server actions,
 * API calls and other pages always go to the network). Registered with scope /c/.
 * The first visit happens before this worker controls the page, so the page also sends a
 * 'cache-urls' message (its own /c/<code> URL and the /_next/static files it loaded) and
 * one online visit is enough. Only a real scorecard document is stored (not the "no group has
 * that code" page, errors or redirects); /c/ documents are capped at the 20 most recent, and the
 * page's message also prunes /_next/static files of older builds.
 * Home (/ and /feed, Stephen Dec 2026: opening the app felt slow), registered with scope /: the last saved copy is shown
 * at once and a fresh one fetched behind it; the page then refreshes itself (SavedScreen). If the same page is asked for
 * again within REPEAT_MS (that refresh falling back to a full load), it goes to the network first instead, so it can't
 * loop. /_next/static files never change (their names carry a hash), so they come from the cache when there. */
const CACHE = 'hgt-scorecard-v2';
const NETWORK_TIMEOUT_MS = 3000;
/** The scorecard page renders this attribute only when a group was found; the "no group has that code" page does not. */
const CARD_MARKER = 'data-hgt-card';
/** The everyday card renders this only when the signed-in player's round was found (not the sign-in page). */
const ROUND_MARKER = 'data-hgt-round';
const MAX_DOCS = 20;
/** The home pages render this only for a signed-in player (not the sign-in page). */
const HOME_MARKER = 'data-hgt-home';
const HOME = ['/', '/feed'];
const REPEAT_MS = 15000;
/** The header logo, so an offline page has no broken picture. */
const FLAG = '/brand/flag-icon.webp';
/** /rounds/<uuid> exactly: the round card, not /rounds, its Whole card or export pages. */
const ROUND_PAGE = /^\/rounds\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isHome = (p) => HOME.indexOf(p) !== -1;
const isDoc = (p) => p.startsWith('/c/') || ROUND_PAGE.test(p) || isHome(p);

/** 'page' | 'home' | 'static' | null — what to do with a request (exported for tests via self.hgtRoute). */
function route(url, method, mode, origin) {
  if (method !== 'GET') return null;
  let u;
  try {
    u = new URL(url);
  } catch (e) {
    return null;
  }
  if (u.origin !== origin) return null;
  if (mode === 'navigate' && (u.pathname.startsWith('/c/') || ROUND_PAGE.test(u.pathname))) return 'page';
  if (mode === 'navigate' && isHome(u.pathname) && !u.search) return 'home';
  if (u.pathname.startsWith('/_next/static/') || u.pathname === FLAG) return 'static';
  return null;
}
self.hgtRoute = route;

/** May the page ask this worker to cache `url`? Same origin, a /c/<code> document or a /_next/static file. */
function cacheable(url, origin) {
  let u;
  try {
    u = new URL(url);
  } catch (e) {
    return null;
  }
  if (u.origin !== origin) return null;
  if (u.pathname.startsWith('/_next/static/') || u.pathname === FLAG) return u.href;
  if (u.pathname.startsWith('/c/') && u.pathname.length > 3) return u.origin + u.pathname + u.search;
  if (ROUND_PAGE.test(u.pathname) || (isHome(u.pathname) && !u.search)) return u.origin + u.pathname;
  return null;
}
self.hgtCacheable = cacheable;

const MATCH = { ignoreSearch: false, ignoreVary: true };

const pathOf = (url) => new URL(url).pathname;

/** Only a good, direct answer is worth keeping: OK, not redirected, same origin, and for a /c/ document an actual scorecard. */
async function storable(url, response) {
  if (!response.ok || response.redirected || response.type !== 'basic') return false;
  const p = pathOf(url);
  if (isDoc(p)) {
    const text = await response.clone().text();
    return text.indexOf(p.startsWith('/c/') ? CARD_MARKER : isHome(p) ? HOME_MARKER : ROUND_MARKER) !== -1;
  }
  return true;
}

async function put(cache, request, response) {
  if (!(await storable(typeof request === 'string' ? request : request.url, response))) return;
  await cache.put(request, response.clone());
  await capDocs(cache);
}

/** Keep the MAX_DOCS most recently written page documents (Cache API keys come back oldest first). */
async function capDocs(cache) {
  const docs = (await cache.keys()).filter((r) => isDoc(pathOf(r.url)));
  await Promise.all(docs.slice(0, Math.max(0, docs.length - MAX_DOCS)).map((r) => cache.delete(r)));
}

/** Drop cached /_next/static files that the current build's page did not load (an older build). */
async function pruneStatic(cache, keep) {
  if (!keep.size) return;
  const stale = (await cache.keys()).filter((r) => pathOf(r.url).startsWith('/_next/static/') && !keep.has(r.url));
  await Promise.all(stale.map((r) => cache.delete(r)));
}

/** Network first; when the network is slow (lie-fi) or down, the cached copy. */
async function networkFirst(request, key = request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key, MATCH);
  const network = fetch(request).then(async (response) => {
    await put(cache, key, response);
    return response;
  });
  if (!cached) return network;
  network.catch(() => {}); // a late failure after the timeout is not an error
  return Promise.race([
    network.catch(() => cached),
    new Promise((resolve) => setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS)),
  ]);
}

/** Static files: the cached copy when there (they never change), else the network. */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, MATCH);
  if (cached) return cached;
  const response = await fetch(request);
  await put(cache, request, response).catch(() => {});
  return response;
}

const servedAt = new Map();
/** Home: the saved copy at once while a fresh one is fetched and saved; network first if just served (see top). */
async function savedFirst(event, request) {
  const key = new URL(request.url).origin + pathOf(request.url);
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key, MATCH);
  const recent = Date.now() - (servedAt.get(key) || 0) < REPEAT_MS;
  if (!cached || recent) return networkFirst(request, key);
  servedAt.set(key, Date.now());
  event.waitUntil(fetch(request).then((response) => put(cache, key, response)).catch(() => {}));
  return tagSaved(cached);
}

/** Mark a saved copy so the page knows to fetch fresh info (React leaves an extra tag in <head> alone). */
async function tagSaved(response) {
  const html = (await response.text()).replace('</head>', '<meta name="hgt-saved" content="1"></head>');
  return new Response(html, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/** Fetch and store the given URLs (best effort, one failure does not stop the others). */
async function precache(urls) {
  const cache = await caches.open(CACHE);
  await Promise.all(
    urls.map(async (u) => {
      try {
        const response = await fetch(u, { credentials: 'same-origin' });
        await put(cache, u, response);
      } catch (e) {
        // offline or gone: the next online visit tries again
      }
    }),
  );
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('hgt-scorecard-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => caches.open(CACHE))
      .then((cache) => capDocs(cache))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const r = event.request;
  const what = route(r.url, r.method, r.mode, self.location.origin);
  if (what === 'home') event.respondWith(savedFirst(event, r));
  else if (what === 'static' && pathOf(r.url).startsWith('/_next/static/')) event.respondWith(cacheFirst(r).catch(() => networkFirst(r)));
  else if (what) event.respondWith(networkFirst(r));
});
self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d || d.type !== 'cache-urls' || !Array.isArray(d.urls)) return;
  const urls = [...new Set(d.urls.slice(0, 200).map((u) => cacheable(String(u), self.location.origin)).filter(Boolean))];
  if (!urls.length) return;
  // The page lists the /_next/static files of the build it runs on, so anything else cached is an older build.
  const current = new Set(urls.filter((u) => pathOf(u).startsWith('/_next/static/')));
  event.waitUntil(precache(urls).then(() => caches.open(CACHE)).then((cache) => pruneStatic(cache, current)));
});

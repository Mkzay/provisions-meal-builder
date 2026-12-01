// Provisions service worker.
//
// Pages: network first. A successful page load is kept so the same page opens offline.
//   Offline, a page falls back to its own saved copy, never to a different page
//   (it used to show the landing page for /app).
// Build files (/_next/static, hashed and never changed): saved on first use, then
//   served from the cache, so a saved page has the code it needs offline.
// API calls and anything that isn't a GET: never touched. The app keeps its own
//   offline copy of the kitchen in localStorage and queues changes there.
//
// Saved pages carry no personal data (the app's pages render it in the browser), and
// the app deletes these caches on sign-out anyway.

const VERSION = "v3";
const PAGES = `provisions-pages-${VERSION}`;
const ASSETS = `provisions-assets-${VERSION}`;
const PRECACHE = ["/", "/manifest.json", "/favicon.ico"];
// Pages worth having offline. Sign-in pages need the network anyway.
const OFFLINE_PAGES = ["/", "/app"];

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(PAGES).then((cache) => cache.addAll(PRECACHE)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== PAGES && key !== ASSETS).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isSavedPage(url) {
  return OFFLINE_PAGES.includes(url.pathname);
}

function isBuildAsset(url) {
  return url.pathname.startsWith("/_next/static/");
}

function offlinePage() {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline · Provisions</title><style>body{margin:0;min-height:100svh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#FDFBF7;color:#1C1917;padding:24px;text-align:center}@media (prefers-color-scheme:dark){body{background:#141210;color:#F5F2EB}}a{color:inherit;font-weight:700}</style></head><body><main><h1>You're offline</h1><p>This page needs a connection. Your kitchen is still on this device.</p><p><a href="/app">Open your kitchen</a></p></main></body></html>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Only a real page: not a redirect to sign-in, not an error page.
          if (response.ok && !response.redirected && isSavedPage(url)) {
            const copy = response.clone();
            event.waitUntil(caches.open(PAGES).then((cache) => cache.put(url.pathname, copy)));
          }
          return response;
        })
        .catch(async () => (await caches.match(url.pathname, { cacheName: PAGES })) || offlinePage())
    );
    return;
  }

  if (isBuildAsset(url)) {
    event.respondWith(
      caches.match(request, { cacheName: ASSETS }).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              event.waitUntil(caches.open(ASSETS).then((cache) => cache.put(request, copy)));
            }
            return response;
          })
      )
    );
    return;
  }

  // Icons, manifest and other small public files: cached copy if there is one.
  event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
});

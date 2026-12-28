/*
 * ARTHA service worker.
 *
 * One job: keep the installed application usable offline.
 * - Navigations go network-first (so updates arrive), then cache, then the app shell.
 * - Hashed static assets, workers, icons and the ONNX runtime are cached on first use.
 * - Model weights are deliberately NOT handled here: they are several hundred
 *   megabytes and are managed (and removable) through the Model Lab.
 */

const VERSION = "artha-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const APP_SHELL = "/app/home";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // Cache each shell URL independently so one failure does not empty the rest.
      await Promise.allSettled(
        [APP_SHELL, "/app/home/", "/", "/app/companion"].map((url) =>
          fetch(url).then((response) => {
            if (response && response.ok) return cache.put(url, response);
          })
        )
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key)));
      await self.clients.claim();
      // After activation, make sure the shell is cached; the first fetch may have failed.
      const cache = await caches.open(SHELL_CACHE);
      const shellCached = await cache.match(APP_SHELL);
      if (!shellCached) {
        try {
          const response = await fetch(APP_SHELL);
          if (response && response.ok) await cache.put(APP_SHELL, response);
        } catch {
          // Still offline; retry on the next fetch.
        }
      }
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
  if (event.data === "ping") event.source?.postMessage("pong");
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/workers/") ||
    url.pathname.startsWith("/ort/") ||
    url.pathname === "/manifest.webmanifest" ||
    /\.(?:css|js|woff2?|png|svg|jpg|jpeg|webp|ico|json|wasm|mjs)$/.test(url.pathname)
  );
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(APP_SHELL, response.clone());
    return response;
  } catch (error) {
    const cached = (await cache.match(request)) || (await cache.match(APP_SHELL));
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      networkFirstNavigation(request).catch(
        () =>
          new Response(
            "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>ARTHA</title><body style='background:#080A09;color:#F3F5EF;font-family:system-ui;display:grid;place-items:center;height:100dvh;margin:0'><div style=text-align:center><p style=font-size:20px;margin:0 0 8px>You are offline</p><p style=color:#A2AAA0;margin:0>Open ARTHA again once you are back online.</p></div>",
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
          )
      )
    );
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, ASSET_CACHE).catch(() => fetch(request)));
    return;
  }

  if (url.pathname.startsWith("/model-lab/")) {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          const cache = await caches.open(ASSET_CACHE);
          cache.put(request, response.clone());
          return response;
        } catch {
          const cached = await (await caches.open(ASSET_CACHE)).match(request);
          if (cached) return cached;
          throw new Error("offline");
        }
      })()
    );
  }
});

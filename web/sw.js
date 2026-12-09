/* Service Worker — Couple Distance Widgets (Cloudflare Pages + KV)
 * • Оболочка приложения: network-first с откатом на кэш (работает офлайн).
 * • Фото из /api/photo/*: cache-first по URL с параметром ?v=<photo_updated_at>.
 * • JSON API (/api/state, /api/update) и Open-Meteo не перехватываются здесь —
 *   последние данные хранит само приложение в localStorage.
 */
const CACHE_VERSION = "cdw-cf-v1";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const PHOTO_CACHE = `${CACHE_VERSION}-photos`;

const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.json",
  "./couple-widget.js",
  "./js/app.js",
  "./js/api.js",
  "./js/geo.js",
  "./js/weather.js",
  "./js/image.js",
  "./js/time.js",
  "./js/ui.js",
  "./js/scriptable.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/favicon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) return;

  // Фото дня из Workers KV (/api/photo/partner1?code=...&v=...)
  if (url.pathname.startsWith("/api/photo/")) {
    event.respondWith(cacheFirst(req, PHOTO_CACHE));
    return;
  }

  // Остальные серверные эндпоинты (/api/state и т.д.) не кэшируем в SW
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const cached = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
    if (cached) return cached;
    if (req.mode === "navigate") {
      const shell = await cache.match("./index.html");
      if (shell) return shell;
    }
    throw e;
  }
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (res && res.ok) {
    cache.put(req, res.clone());
    trimCache(cache, 10);
  }
  return res;
}

async function trimCache(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

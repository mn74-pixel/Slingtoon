const CACHE_NAME = "slingtoon-web-0.54.1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=0.54.1",
  "./manifest.webmanifest?v=0.54.1",
  "./src/boot.js?v=0.54.1",
  "./src/main.js?v=0.54.1",
  "./src/game.js?v=0.54.1",
  "./src/levels.js?v=0.54.1",
  "./src/campaign.js?v=0.54.1",
  "./src/campaign-routes.js?v=0.54.1",
  "./src/physics.js?v=0.54.1",
  "./src/scene-life.js?v=0.54.1",
  "./src/time-feel.js?v=0.54.1",
  "./src/particles.js?v=0.54.1",
  "./src/blocks.js?v=0.54.1",
  "./src/towers.js?v=0.54.1",
  "./src/tower-routes.js?v=0.54.1",
  "./src/tower-art.js?v=0.54.1",
  "./src/prop-art.js?v=0.54.1",
  "./src/sling-art.js?v=0.54.1",
  "./src/aim-settle.js?v=0.54.1",
  "./src/face-kit.js?v=0.54.1",
  "./src/progress.js?v=0.54.1",
  "./src/streak.js?v=0.54.1",
  "./src/challenge.js?v=0.54.1",
  "./src/settings.js?v=0.54.1",
  "./src/share-card.js?v=0.54.1",
  "./src/scenery.js?v=0.54.1",
  "./src/interactions-renderer.js?v=0.54.1",
  "./src/world-renderer.js?v=0.54.1",
  "./src/render.js?v=0.54.1",
  "./src/viewport.js?v=0.54.1",
  "./src/audio.js?v=0.54.1",
  "./src/face-studio.js?v=0.54.1",
  "./src/face-mimic.js?v=0.54.1",
  "./src/face-vision.js?v=0.54.1",
  "./src/portrait.js?v=0.54.1",
  "./assets/logo_slingtoon.svg",
  "./assets/stage_morning_mayhem.svg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("slingtoon-web-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (!response.ok) return response;
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match(event.request).then((cached) => cached || caches.match("./index.html")))
    );
    return;
  }

  const url = new URL(event.request.url);
  const updateSensitive =
    event.request.destination === "script" ||
    event.request.destination === "style" ||
    url.pathname.endsWith(".webmanifest");

  if (updateSensitive) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (!response.ok) return response;
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (!response || response.status !== 200 || response.type === "opaque") return response;
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      });
    })
  );
});

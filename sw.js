const CACHE_NAME = "rhythm-decisions-v3";
const ASSETS = [
  "./",
  "./index.html",
  "./css/style.css",
  "./avatar.jpg",
  "./script-js/main.js",
  "./script-js/core/dates.js",
  "./script-js/core/schema.js",
  "./script-js/core/demo-data.js",
  "./script-js/core/storage.js",
  "./script-js/core/idb-storage.js",
  "./script-js/domain/habits-helpers.js",
  "./script-js/domain/personalization-engine.js",
  "./script-js/domain/analytics-engine.js",
  "./script-js/domain/adaptive-planner.js",
  "./script-js/domain/disruption-recovery.js",
  "./script-js/domain/balance-engine.js",
  "./script-js/domain/habitlab-engine.js",
  "./script-js/domain/gamification-engine.js",
  "./script-js/ui/dom-utils.js",
  "./script-js/ui/sound.js",
  "./script-js/ui/today-view.js",
  "./script-js/ui/analytics-view.js",
  "./script-js/ui/balance-view.js",
  "./script-js/ui/journal-view.js",
  "./script-js/ui/achievements-view.js",
  "./script-js/ui/manage-view.js"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

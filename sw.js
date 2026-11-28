const CACHE_NAME = 'golfswing-v24';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/pro/rory_dtl_driver_poses.json',
  './assets/pro/rory_faceon_driver_poses.json',
  './assets/pro/rory_dtl_iron_poses.json',
  './assets/pro/rory_faceon_iron_poses.json',
  './css/tokens.css',
  './css/layout.css',
  './css/components.css',
  './js/main.js',
  './js/db.js',
  './js/state.js',
  './js/utils/geometry.js',
  './js/utils/format.js',
  './js/data/proSwings.js',
  './js/data/drillLibrary.js',
  './js/engine/kinematicRenderer.js',
  './js/engine/playbackController.js',
  './js/engine/syncController.js',
  './js/engine/poseEstimator.js',
  './js/engine/overlayCanvas.js',
  './js/engine/aiAnalyzer.js',
  './js/ui/analyzeView.js',
  './js/ui/compareView.js',
  './js/ui/aiCoachView.js',
  './js/ui/libraryView.js',
];

const MEDIA_PRECACHE = [
  './assets/pro/rory_dtl_driver.mp4',
  './assets/pro/rory_faceon_driver.mp4',
  './assets/pro/rory_dtl_iron.mp4',
  './assets/pro/rory_faceon_iron.mp4',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim())
      .then(() => {
        // Warm video cache in background without blocking SW install/PWA installability
        caches.open(CACHE_NAME).then((cache) => {
          for (const url of MEDIA_PRECACHE) {
            cache.match(url).then((hit) => {
              if (!hit) cache.add(url).catch(() => {});
            });
          }
        });
      }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((resp) => {
          if (resp && resp.status === 200 && resp.type === 'basic') {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return resp;
        })
        .catch(() => {
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        });
    }),
  );
});

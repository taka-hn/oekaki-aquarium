const CACHE_NAME = 'oekaki-aquarium-v5';

const APP_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/aquarium.js',
  './js/cropEditor.js',
  './js/db.js',
  './js/drawPad.js',
  './js/imageProcessor.js',
  './js/launchStage.js',
  './js/sound.js',
  './js/zukan.js',
  './assets/bg/kanagawa-day.jpg',
  './assets/bg/kanagawa-night.jpg',
  './assets/bg/okinawa-day.jpg',
  './assets/bg/okinawa-night.jpg',
  './assets/bg/australia-day.jpg',
  './assets/bg/australia-night.jpg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    )
  );
  self.clients.claim();
});

/**
 * オンライン優先（Network-First）＋ オフライン時キャッシュフォールバック。
 * 同一オリジンの GET リクエストのみを扱い、外部通信は一切発生させない。
 */
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      })
  );
});

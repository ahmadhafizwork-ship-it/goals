// غيّر رقم الإصدار مع كل تعديل على أي ملف، حتى تصل النسخة الجديدة للأجهزة.
const VERSION = 'goals-v36';
const FILES = [
  './', 'app.css', 'app.js', 'logic.js', 'store.js', 'firebase-config.js', 'manifest.webmanifest',
  'vendor/firebase.js',
  'vendor/plex-arabic-300.woff2', 'vendor/plex-arabic-400.woff2', 'vendor/plex-arabic-500.woff2',
  'vendor/plex-latin-300.woff2', 'vendor/plex-latin-400.woff2', 'vendor/plex-latin-500.woff2',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION)
    .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('goals-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const key = request.mode === 'navigate' ? './' : request;
  event.respondWith(caches.open(VERSION)
    .then((cache) => cache.match(key, { ignoreSearch: true }))
    .then((hit) => hit || fetch(request)));
});

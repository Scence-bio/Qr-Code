/* The page works without internet after the first visit. */
const CACHE = 'qrstudio-v21';
const PAGE = [
  './', 'index.html', 'css/app.css', 'js/texts.js', 'js/qr.js', 'js/app.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
const LIBRARIES = [
  'https://cdnjs.cloudflare.com/ajax/libs/vue/3.4.21/vue.global.prod.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jsqr/1.4.0/jsQR.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',
];
const FONTS = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;500;600;700&family=Poppins:wght@400;500;600;700&display=swap';
const KEPT = ['https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

async function keepFonts(cache) {
  const response = await fetch(FONTS);
  const css = await response.clone().text();
  await cache.put(FONTS, response);
  const files = css.split('/*').filter((part) => /^ (arabic|latin) \*\//.test(part)).map((part) => part.match(/url\(([^)]+)\)/)[1]);
  await Promise.all(Array.from(new Set(files)).map((file) => cache.add(file)));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PAGE.map((file) => new Request(file, { cache: 'reload' })));
    await cache.addAll(LIBRARIES);
    await keepFonts(cache).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('qrstudio-') && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

/* Own files: the newest from the server, or the kept copy when it does not answer in time.
   A redirect goes to the browser as it is, so that a new address of the page is followed. */
async function newest(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request, { ignoreSearch: true }) || (request.mode === 'navigate' ? await cache.match('index.html') : undefined);
  const online = fetch(request, { cache: 'no-cache' }).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response.ok || response.type === 'opaqueredirect' || !kept ? response : kept;
  });
  if (!kept) return online;
  return Promise.race([online.catch(() => kept), new Promise((done) => setTimeout(done, 3500, kept))]);
}

/* Libraries and fonts have a version in their address and never change. */
async function keptFirst(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request, { ignoreVary: true });
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const { origin } = new URL(request.url);
  if (origin === self.location.origin) event.respondWith(newest(request));
  else if (KEPT.includes(origin)) event.respondWith(keptFirst(request));
});

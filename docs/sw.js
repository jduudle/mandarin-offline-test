// Only the shell is automatic. The page owns the opt-in model cache.
const prefix = 'mandarin-offline-test:shell:' + self.registration.scope + ':';
const cacheName = prefix + '1';
const shell = ['index.html', 'style.css', 'app.js', 'assets.js', 'mic.js',
  'pcm.js', 'recognize.js', 'vendor/runtime.js', 'vendor/sherpa-onnx-asr.js'];
const urls = shell.map(path => new URL(path, self.registration.scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  url.search = '';
  const key = url.href === self.registration.scope ? urls[0] : url.href;
  if (event.request.method !== 'GET' || !urls.includes(key)) return;
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(key)) || fetch(event.request)));
});

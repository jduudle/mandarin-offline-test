// Separate scope and cache: opening Role Play never installs the speech test.
const scope = self.registration.scope;
const prefix = 'mandarin-offline-test:shell:' + scope + ':';
const cacheName = prefix + '4';
const files = ['index.html', 'style.css', 'offline.js', 'demo/index.html', 'demo/NOTICE.txt'];
const urls = files.map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })));
    // Switch on the next load even with old tabs open. Don't interrupt typing.
    await self.skipWaiting();
  })());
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
  const key = url.href === scope ? urls[0] : url.href;
  if (event.request.method !== 'GET' || !urls.includes(key)) return;
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(key)) || fetch(event.request)));
});

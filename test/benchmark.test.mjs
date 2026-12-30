import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { runInNewContext } from 'node:vm';
import { assets, loadFile, readBytes, verify } from '../docs/assets.js';

const site = new URL('../docs/', import.meta.url);

test('pinned downloads verify and expand to the model pack and SIMD runtime', async () => {
  const [model, engine] = await Promise.all(assets.map(async file => {
    const bytes = await readFile(new URL(file.path, site));
    assert.equal(bytes.length, file.bytes);
    await verify(bytes, file);
    return gunzipSync(bytes);
  }));
  assert.equal(model.length, 21621684 + 1888682 + 1795562 + 48697);
  assert.ok(WebAssembly.validate(engine));
});

test('progress counts actual chunks; bad status, truncation and excess fail', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(1, 2));
      controller.enqueue(Uint8Array.of(3));
      controller.close();
    },
  });
  const progress = [];
  const result = await readBytes(new Response(stream), 3, n => progress.push(n));
  assert.deepEqual(progress, [2, 3]);
  assert.deepEqual(result, Uint8Array.of(1, 2, 3));
  await assert.rejects(readBytes(new Response('', { status: 404 }), 1), /404/);
  await assert.rejects(readBytes(new Response('x'), 2, () => {}), /Incomplete/);
  await assert.rejects(readBytes(new Response('xx'), 1), /Unexpected/);
});

test('a corrupt local file is evicted without silently starting a download', async () => {
  const removed = [];
  const cache = {
    match: async () => new Response('abc'),
    delete: key => removed.push(key),
  };
  const file = { ...assets[0], bytes: 3 };
  await assert.rejects(loadFile(cache, file, true, () => {}, () => {}), /verification/);
  assert.deepEqual(removed, [file.path]);
});

const root = 'https://example.org/mandarin-offline-test/';

async function installShell(path) {
  const scope = root + path;
  const handlers = {};
  const removed = [];
  const lifecycle = [];
  let urls;
  const cache = {
    async addAll(requests) {
      urls = requests.map(r => r.url);
      await Promise.resolve();
      lifecycle.push('saved');
    },
    match: key => urls.includes(key) ? key : undefined,
  };
  const self = {
    registration: { scope },
    skipWaiting() { lifecycle.push('skip waiting'); },
    clients: { claim() { lifecycle.push('claim'); } },
    addEventListener: (name, fn) => { handlers[name] = fn; },
  };
  const caches = {
    open: async () => cache,
    keys: async () => [
      'other-app', 'mandarin-offline-test:shell:https://example.org/other/:1',
      'mandarin-offline-test:assets:' + root, 'mandarin-offline-test:shell:' + root + ':4',
      'mandarin-offline-test:shell:' + root + 'assessment/:2',
    ],
    delete: key => removed.push(key),
  };
  runInNewContext(await readFile(new URL(path + 'sw.js', site), 'utf8'), { self, caches, URL, Request });
  for (const name of ['install', 'activate']) {
    await new Promise(resolve => handlers[name]({ waitUntil: resolve }));
  }
  assert.ok(urls.every(url => url.startsWith(scope) && !url.endsWith('.bin')));
  await Promise.all(urls.map(url => readFile(new URL(url.slice(root.length), site))));
  function intercept(url, method = 'GET') {
    let response;
    handlers.fetch({ request: { method, url }, respondWith: value => { response = value; } });
    return response;
  }
  assert.equal(await intercept(scope), scope + 'index.html');
  return { removed, intercept, scope, lifecycle };
}

test('speech shell upgrade leaves the model cache and Role Play alone', async () => {
  const { removed, intercept, scope } = await installShell('');
  assert.deepEqual(removed, ['mandarin-offline-test:shell:' + scope + ':4']);
  assert.equal(intercept(scope + 'assessment/'), undefined);
  assert.equal(intercept(scope + 'assessment/index.html'), undefined);
  assert.equal(intercept(scope + 'app.js', 'POST'), undefined);
  assert.equal(intercept(scope + 'vendor/mandarin.bin'), undefined);
  assert.equal(intercept('https://example.org/app.js'), undefined);
});

test('Role Play reopens from its own shell without intercepting speech requests', async () => {
  const { removed, intercept, scope, lifecycle } = await installShell('assessment/');
  assert.deepEqual(lifecycle, ['saved', 'skip waiting', 'claim']);
  assert.deepEqual(removed, ['mandarin-offline-test:shell:' + scope + ':2']);
  for (const path of ['index.html', 'style.css', 'offline.js', 'demo/index.html', 'demo/NOTICE.txt']) {
    assert.equal(await intercept(scope + path), scope + path);
  }
  assert.equal(await intercept(scope + '?visit=2'), scope + 'index.html');
  assert.equal(intercept(scope + 'demo/index.html', 'POST'), undefined);
  assert.equal(intercept(scope + 'unknown'), undefined);
  assert.equal(intercept(root), undefined);
  assert.equal(intercept(root + 'vendor/mandarin.bin'), undefined);
});

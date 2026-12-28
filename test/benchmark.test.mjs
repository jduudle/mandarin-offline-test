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

test('shell stays within the project and leaves other caches and requests alone', async () => {
  const scope = 'https://example.org/mandarin-offline-test/';
  const handlers = {};
  const removed = [];
  let urls;
  const cache = {
    addAll: requests => { urls = requests.map(r => r.url); },
    match: key => urls.includes(key) ? key : undefined,
  };
  const self = {
    registration: { scope },
    clients: { claim() {} },
    addEventListener: (name, fn) => { handlers[name] = fn; },
  };
  const caches = {
    open: async () => cache,
    keys: async () => ['other-app', 'mandarin-offline-test:shell:https://example.org/other/:1'],
    delete: key => removed.push(key),
  };
  runInNewContext(await readFile(new URL('sw.js', site), 'utf8'), { self, caches, URL, Request });
  for (const name of ['install', 'activate']) {
    await new Promise(resolve => handlers[name]({ waitUntil: resolve }));
  }
  assert.deepEqual(removed, []);
  assert.ok(urls.every(url => url.startsWith(scope) && !url.endsWith('.bin')));
  await Promise.all(urls.map(url => readFile(new URL(url.slice(scope.length), site))));
  function intercept(url, method = 'GET') {
    let response;
    handlers.fetch({ request: { method, url }, respondWith: value => { response = value; } });
    return response;
  }
  assert.equal(await intercept(scope), scope + 'index.html');
  assert.equal(intercept(scope + 'app.js', 'POST'), undefined);
  assert.equal(intercept(scope + 'vendor/mandarin.bin'), undefined);
  assert.equal(intercept('https://example.org/app.js'), undefined);
});

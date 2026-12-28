import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assets, total } from '../docs/assets.js';

const site = new URL('../docs/', import.meta.url);

function browserSetup(t, interruptEngine = false) {
  let now = 0;
  const files = new Map();
  const cache = {
    keys: async () => Array.from(files.keys(), path => new Request(new URL(path, site))),
    put: async (path, response) => files.set(path, response),
    match: async path => {
      now += 12;
      return files.get(path)?.clone();
    },
    delete: async path => files.delete(path),
  };
  const downloads = [];
  const elements = {};
  const progress = {};
  const browser = {
    location: site,
    performance: { now: () => now },
    document: {
      getElementById: id => elements[id],
      querySelector: () => progress,
      addEventListener() {},
    },
    window: { isSecureContext: true, caches: {}, DecompressionStream, AudioWorkletNode: class {}, addEventListener() {} },
    navigator: {
      serviceWorker: { getRegistration: async () => ({ active: true, scope: site.href }) },
      mediaDevices: { getUserMedia() {} },
    },
    caches: { open: async () => cache },
    fetch: async path => {
      downloads.push(path);
      now += path === assets[0].path ? 20000 : 3000;
      if (files.has(path)) throw Error('Offline');
      if (interruptEngine && path === assets[1].path) {
        interruptEngine = false;
        throw Error('Engine transfer interrupted');
      }
      return new Response(await readFile(new URL(path, site)));
    },
    Worker: class {
      postMessage() { this.onmessage({ data: {} }); }
    },
  };
  for (const [key, value] of Object.entries(browser)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  async function open(mode) {
    for (const id of ['setup', 'record', 'source', 'size', 'transfer', 'engineSource', 'offline', 'status',
      'downloads', 'modelTime', 'engineTime', 'initTime', 'text', 'inference', 'duration']) {
      elements[id] = { disabled: true, classList: { toggle() {} } };
    }
    await import(`../docs/app.js?${mode}`);
    await new Promise(resolve => setImmediate(resolve));
  }
  return { open, elements, downloads, progress, files };
}

test('first setup downloads once; offline reopening loads from device and leaves only Record enabled', async t => {
  const { open, elements, downloads, progress } = browserSetup(t);
  for (const mode of ['first', 'offline']) {
    await open(mode);
    assert.equal(elements.setup.textContent, mode === 'first' ? 'Download & load' : 'Load from device');
    await elements.setup.onclick();
    assert.equal(progress.value, total);
    assert.equal(elements.setup.hidden, true);
    assert.equal(elements.record.disabled, false);
    assert.deepEqual(downloads, assets.map(file => file.path));
  }
});

test('retry after engine interruption downloads only the missing 3.16 MB engine', async t => {
  const { open, elements, downloads } = browserSetup(t, true);
  const [model, engine] = assets;
  await open('interrupted');
  await elements.setup.onclick();
  assert.deepEqual(downloads, [model.path, engine.path]);
  assert.equal(elements.setup.disabled, false);
  assert.match(elements.source.textContent, /engine · 3\.16 MB/);
  assert.equal(elements.transfer.textContent, 'Model read');
  assert.equal(elements.modelTime.textContent, '—');
  assert.equal(elements.downloads.textContent, 'First downloads · model 20.00 s');
  assert.equal(elements.engineSource.textContent, 'download');
  await elements.setup.onclick();
  assert.deepEqual(downloads, [model.path, engine.path, engine.path]);
  assert.equal(elements.downloads.textContent, 'First downloads · model 20.00 s');
  assert.equal(elements.modelTime.textContent, '12.0 ms');
  assert.equal(elements.engineTime.textContent, '3.00 s');
  assert.equal(elements.record.disabled, false);
  assert.match(elements.source.textContent, /model read from device · engine downloaded/);
});

test('initialization failure preserves both downloads through cached retry but not reopening', async t => {
  const { open, elements } = browserSetup(t);
  await open('initialization');
  const worker = globalThis.Worker;
  globalThis.Worker = class {
    postMessage() { this.onerror(); }
    terminate() {}
  };
  await elements.setup.onclick();
  const expected = 'First downloads · model 20.00 s · engine 3.00 s';
  assert.equal(elements.downloads.textContent, expected);
  globalThis.Worker = worker;
  await elements.setup.onclick();
  assert.equal(elements.downloads.textContent, expected);
  assert.equal(elements.engineTime.textContent, '12.0 ms');
  assert.equal(elements.record.disabled, false);
  await open('new-session');
  await elements.setup.onclick();
  assert.ok(!elements.downloads.textContent);
});

test('a full-length download that fails verification is not a benchmark result', async t => {
  const { open, elements } = browserSetup(t);
  await open('bad-download');
  globalThis.fetch = async () => new Response(new Uint8Array(assets[0].bytes));
  await elements.setup.onclick();
  assert.match(elements.offline.textContent, /verification failed/);
  assert.ok(!elements.downloads.textContent);
});

test('reopening with a corrupt model retains the engine and waits for consent before repair', async t => {
  const { open, elements, downloads, files } = browserSetup(t);
  const [model, engine] = assets;
  files.set(model.path, new Response('truncated'));
  files.set(engine.path, new Response(await readFile(new URL(engine.path, site))));
  await open('corrupt');
  await elements.setup.onclick();
  assert.deepEqual(downloads, []);
  await open('engine-only');
  assert.match(elements.source.textContent, /model · 20\.85 MB/);
  assert.equal(elements.transfer.textContent, 'Model download');
  assert.equal(elements.engineSource.textContent, 'read');
  await elements.setup.onclick();
  assert.deepEqual(downloads, [model.path]);
  assert.equal(elements.record.disabled, false);
});

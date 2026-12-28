import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assets, total } from '../docs/assets.js';

const site = new URL('../docs/', import.meta.url);

test('first setup downloads once; offline reopening loads from device and leaves only Record enabled', async t => {
  const files = new Map();
  const cache = {
    keys: async () => Array.from(files.keys(), path => new Request(new URL(path, site))),
    put: async (path, response) => files.set(path, response),
    match: async path => files.get(path)?.clone(),
  };
  const downloads = [];
  const elements = {};
  const progress = {};
  const browser = {
    location: site,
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
      if (files.has(path)) throw Error('Offline');
      return new Response(await readFile(new URL(path, site)));
    },
    Worker: class {
      postMessage() { this.onmessage({ data: {} }); }
    },
  };
  for (const [key, value] of Object.entries(browser)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  for (const mode of ['first', 'offline']) {
    for (const id of ['setup', 'record', 'source', 'size', 'transfer', 'engineSource', 'offline', 'status',
      'modelTime', 'engineTime', 'initTime', 'text', 'inference', 'duration']) {
      elements[id] = { disabled: true, classList: { toggle() {} } };
    }
    await import(`../docs/app.js?${mode}`);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements.setup.textContent, mode === 'first' ? 'Download & load' : 'Load from device');
    await elements.setup.onclick();
    assert.equal(progress.value, total);
    assert.equal(elements.setup.hidden, true);
    assert.equal(elements.record.disabled, false);
    assert.deepEqual(downloads, assets.map(file => file.path));
  }
});

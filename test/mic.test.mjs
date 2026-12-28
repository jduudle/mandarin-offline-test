import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capture } from '../docs/mic.js';

test('a delayed permission grant cannot leave a live track after cancellation', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    delete globalThis.AudioContext;
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  let grant;
  let stopped = false;
  let closed = false;
  const mediaDevices = { getUserMedia: () => new Promise(resolve => { grant = resolve; }) };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices } });
  globalThis.AudioContext = class {
    sampleRate = 48000;
    audioWorklet = { addModule: async () => {} };
    async resume() {}
    async close() { closed = true; }
  };
  const mic = capture(assert.fail, assert.fail, assert.fail);
  mic.cancel();
  grant({ getTracks: () => [{ stop: () => { stopped = true; } }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(stopped && closed);
});

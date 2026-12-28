import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capture } from '../docs/mic.js';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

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

async function recording(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const track = { stop: t.mock.fn() };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const mediaDevices = { getUserMedia: async () => stream };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices } });
  t.after(() => {
    delete globalThis.AudioContext;
    delete globalThis.AudioWorkletNode;
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const queue = [];
  let processor, node;
  runInNewContext(await readFile(new URL('../docs/pcm.js', import.meta.url), 'utf8'), {
    AudioWorkletProcessor: class {
      port = { postMessage: data => queue.push(structuredClone(data)) };
    },
    registerProcessor(name, Processor) { processor = new Processor(); },
  });
  globalThis.AudioWorkletNode = class {
    constructor() { node = this; }
    port = { postMessage: data => processor.port.onmessage({ data }) };
    connect() {}
    disconnect() {}
  };
  globalThis.AudioContext = class {
    sampleRate = 48000;
    audioWorklet = { addModule: async () => {} };
    async resume() {}
    async close() {}
    createMediaStreamSource() { return { connect: target => target }; }
  };
  const results = [];
  const failed = t.mock.fn();
  const mic = capture(() => {}, samples => results.push(samples), failed);
  t.after(() => { if (!track.stop.mock.callCount()) mic.cancel(); });
  await new Promise(resolve => setImmediate(resolve));
  return {
    mic, results, failed, track,
    send(samples) { processor.process([[samples]]); },
    drain() {
      for (const data of queue.splice(0)) node.port.onmessage?.({ data });
    },
  };
}

test('Stop preserves all 320 ms at 48 kHz, including queued audio and the final partial block', async t => {
  const { mic, results, send, drain } = await recording(t);
  const audio = Float32Array.from({ length: 15360 }, (_, i) => i / 15360);
  send(audio.subarray(0, 4096));
  drain();
  send(audio.subarray(4096));
  mic.stop();
  mic.stop();
  drain();
  assert.deepEqual(results, [audio]);
});

test('automatic cutoff needs no flush and clips at 12 seconds', async t => {
  const { results, send, drain, track } = await recording(t);
  send(new Float32Array(48000 * 13));
  drain();
  assert.equal(results.length, 1);
  assert.equal(results[0].length, 576000);
  assert.equal(track.stop.mock.callCount(), 1);
});

test('cancelling during flush releases the mic immediately and drops pending audio', async t => {
  const { mic, results, send, drain, track } = await recording(t);
  send(new Float32Array(15360));
  drain();
  mic.stop();
  mic.cancel();
  assert.equal(track.stop.mock.callCount(), 1);
  drain();
  assert.deepEqual(results, []);
});

test('a stalled flush releases the mic and reports interruption instead of truncated audio', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { mic, results, send, drain, track, failed } = await recording(t);
  send(new Float32Array(15360));
  drain();
  mic.stop();
  t.mock.timers.tick(1500);
  drain();
  assert.equal(track.stop.mock.callCount(), 1);
  assert.equal(failed.mock.callCount(), 1);
  assert.deepEqual(results, []);
});

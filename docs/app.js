import { assets, total, hasFiles, openStore, loadFile } from './assets.js';
import { capture } from './mic.js';

const $ = id => document.getElementById(id);
const progress = document.querySelector('progress');
const size = bytes => (bytes / 1e6).toFixed(2) + ' MB';
const time = ms => ms < 1000 ? ms.toFixed(1) + ' ms' : (ms / 1000).toFixed(2) + ' s';
const setup = $('setup');
const record = $('record');
const fresh = $('fresh');
progress.max = total;

let cache, worker, mic;
let local = false;

function message(id, text, error = false) {
  $(id).textContent = text;
  $(id).classList.toggle('error', error);
}

async function prepare() {
  if (!window.isSecureContext || !navigator.serviceWorker || !window.caches ||
      !window.DecompressionStream || !window.AudioWorkletNode || !navigator.mediaDevices?.getUserMedia) {
    throw Error('Use a recent Safari or Chrome over HTTPS or localhost.');
  }
  // An already active registration can serve this visit even in airplane mode.
  const existing = await navigator.serviceWorker.getRegistration('./');
  const registration = existing?.active && existing.scope === new URL('./', location.href).href
    ? existing : await navigator.serviceWorker.register('./sw.js');
  if (!registration.active) {
    const candidate = registration.installing || registration.waiting;
    await new Promise((resolve, reject) => {
      function update() {
        if (!candidate || candidate.state === 'redundant') reject(Error('Could not save the page.'));
        else if (candidate.state === 'activated') resolve();
      }
      candidate?.addEventListener('statechange', update);
      update();
    });
  }
  const store = await openStore();
  local = await hasFiles(store);
  cache = store;
}

function promptLoad() {
  message('source', local ? 'Files on device · no download needed.' :
    'One-time download · ' + size(total) + ' expected.');
  $('size').textContent = 'Model ' + size(assets[0].bytes) + ' + engine ' + size(assets[1].bytes);
  setup.textContent = local ? 'Load from device' : 'Download & load';
  setup.disabled = false;
  fresh.hidden = !local;
}

async function check() {
  setup.disabled = true;
  try {
    await prepare();
    promptLoad();
    if (local) $('transfer').textContent = 'Model read';
  } catch (error) {
    message('source', error.message + ' Check browser storage and connection.', true);
    setup.textContent = 'Retry setup';
    setup.disabled = false;
  }
}

// Only one request at a time. A failed or stalled worker is discarded before retry.
function run(data, buffers) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Engine timed out.')), 60000);
    worker.onerror = () => {
      clearTimeout(timer);
      reject(Error('Engine unavailable. Try a browser with WebAssembly SIMD.'));
    };
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data.error) reject(Error(data.error));
      else resolve(data);
    };
    worker.postMessage(data, buffers);
  });
}

function retry(error) {
  worker?.terminate();
  worker = null;
  record.disabled = true;
  setup.hidden = false;
  setup.disabled = false;
  fresh.hidden = !local;
  setup.textContent = local ? 'Retry from device' : 'Retry download';
  message('source', local ? 'Files on device · try loading again.' : 'Download did not complete.');
  message('offline', error.message + ' Check your connection, free space and browser support.', true);
}

async function load(fromDevice) {
  setup.disabled = true;
  fresh.hidden = true;
  record.disabled = true;
  worker?.terminate();
  message('offline', '');
  message('status', '');
  for (const id of ['modelTime', 'engineTime', 'initTime', 'text']) $(id).textContent = '—';
  $('inference').textContent = '';
  $('duration').textContent = '12 s max';
  $('transfer').textContent = fromDevice ? 'Model read' : 'Model download';
  $('engineSource').textContent = fromDevice ? 'read' : 'download';
  progress.value = 0;
  const payload = {};
  const payloadSize = {};
  let received = 0;
  try {
    for (const file of assets) {
      const action = fromDevice ? 'Reading cached ' : 'Downloading ';
      message('source', action + file.name + '…');
      setup.textContent = 'Preparing…';
      let count = 0;
      const display = ms => {
        progress.value = received + count;
        $('size').textContent = progress.value.toLocaleString() + ' / ' +
          total.toLocaleString() + ' bytes';
        $(file.name + 'Time').textContent = time(ms);
      };
      // Keep formatting and layout out of the per-chunk read loop.
      const start = performance.now();
      display(0);
      const clock = setInterval(() => display(performance.now() - start), 100);
      try {
        payload[file.name] = await loadFile(cache, file, fromDevice, n => { count = n; }, ms => {
          clearInterval(clock);
          display(ms);
        });
      } finally {
        clearInterval(clock);
      }
      payloadSize[file.name] = payload[file.name].byteLength;
      received += payloadSize[file.name];
    }
    local = true;
    message('source', 'Initializing on this device…');
    const start = performance.now();
    worker = new Worker('./recognize.js');
    await run(payload, [payload.model.buffer, payload.engine.buffer]);
    $('initTime').textContent = time(performance.now() - start);
    message('source', fromDevice ? 'Loaded from device' : 'Downloaded & verified');
    $('size').textContent = size(received) + ' total · ' +
      payloadSize.model.toLocaleString() + ' model bytes + ' +
      payloadSize.engine.toLocaleString() + ' engine bytes';
    message('offline', 'Offline ready · Switch on airplane mode, then record again or reopen this page.');
    setup.hidden = true;
    fresh.hidden = false;
    record.disabled = false;
  } catch (error) {
    local = await hasFiles(cache).catch(() => false);
    retry(error);
  }
}

function resetMic() {
  mic = null;
  fresh.hidden = false;
  record.classList.remove('live');
  record.textContent = 'Record';
  record.disabled = false;
}

function interrupted() {
  resetMic();
  $('duration').textContent = '12 s max';
  message('status', 'Recording interrupted. Check microphone access and try again.', true);
}

async function finish(samples, rate) {
  resetMic();
  if (!samples.length) {
    $('duration').textContent = '12 s max';
    message('status', 'Recording cancelled.');
    return;
  }
  if (samples.length < rate * 0.3) {
    message('status', 'Too short. Try speaking for a few seconds.', true);
    return;
  }
  record.disabled = true;
  fresh.hidden = true;
  message('status', 'Transcribing on device…');
  const start = performance.now();
  try {
    const { text } = await run({ samples, rate }, [samples.buffer]);
    $('inference').textContent = time(performance.now() - start);
    $('text').textContent = text || '—';
    message('status', text ? '' : 'No speech recognized. Try again.');
    record.disabled = false;
    fresh.hidden = false;
  } catch (error) {
    message('status', 'Transcription failed.', true);
    retry(error);
  }
}

record.onclick = () => {
  if (mic) return mic.stop();
  fresh.hidden = true;
  record.textContent = 'Cancel';
  $('duration').textContent = 'Waiting…';
  $('text').textContent = '—';
  $('inference').textContent = '';
  message('status', 'Opening microphone…');
  try {
    mic = capture(seconds => {
      if (!record.classList.contains('live')) {
        record.classList.add('live');
        record.textContent = 'Stop & transcribe';
        message('status', 'Recording…');
      }
      $('duration').textContent = seconds.toFixed(1) + ' / 12 s';
    }, finish, interrupted);
  } catch {
    interrupted();
  }
};

function cancel() {
  if (!mic) return;
  mic.cancel();
  interrupted();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
window.addEventListener('pagehide', cancel);
setup.onclick = () => cache ? load(local) : check();
fresh.onclick = () => load(false);
check();

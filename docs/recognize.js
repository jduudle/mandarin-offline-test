// One worker per load; streams are independent and never written to storage.
let recognizer;

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function initialize({ engine, model }) {
  const wasmBinary = await inflate(engine);
  await new Promise((resolve, reject) => {
    self.Module = {
      wasmBinary,
      onRuntimeInitialized: resolve,
      onAbort: () => reject(Error('WebAssembly failed to start.')),
      print() {},
      printErr() {},
    };
    importScripts('./vendor/runtime.js', './vendor/sherpa-onnx-asr.js');
  });

  const packed = await inflate(model);
  const files = [
    ['encoder.onnx', 21621684], ['decoder.onnx', 1888682],
    ['joiner.onnx', 1795562], ['tokens.txt', 48697],
  ];
  let offset = 0;
  for (const [name, length] of files) {
    Module.FS_createDataFile('/', name, packed.subarray(offset, offset + length), true, false, true);
    offset += length;
  }
  recognizer = createOnlineRecognizer(Module);
  if (!recognizer.handle) throw Error('Could not open the Mandarin model.');
  for (const [name] of files) Module.FS_unlink('/' + name);
}

function transcribe({ samples, rate }) {
  const stream = recognizer.createStream();
  if (!stream.handle) throw Error('Cannot start decoder.');
  try {
    // Sherpa resamples to 16 kHz; pad for the streaming encoder's right context.
    stream.acceptWaveform(rate, samples);
    stream.acceptWaveform(rate, new Float32Array(Math.ceil(rate * 0.8)));
    stream.inputFinished();
    while (recognizer.isReady(stream)) recognizer.decode(stream);
    return recognizer.getResult(stream).text.trim();
  } finally {
    stream.free();
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.model) {
      await initialize(data);
      postMessage({ ready: true });
    } else {
      postMessage({ text: transcribe(data) });
    }
  } catch (error) {
    postMessage({ error: error.message || 'Recognition engine failed.' });
  }
};

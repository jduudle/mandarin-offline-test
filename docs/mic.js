// Called directly in a tap handler so Safari can unlock audio before any awaits.
export function capture(onFrame, complete, failed) {
  const context = new AudioContext();
  const rate = context.sampleRate;
  const samples = new Float32Array(rate * 12);
  let length = 0;
  let stream, node, timer;
  let stopping = false;
  let closed = false;

  function close() {
    closed = true;
    clearTimeout(timer);
    if (node) {
      node.port.onmessage = null;
      node.disconnect();
    }
    stream?.getTracks().forEach(track => track.stop());
    context.close().catch(() => {});
  }

  function fail() {
    if (closed) return;
    close();
    failed();
  }

  function stop() {
    if (closed || stopping) return;
    if (!length) return finish();
    stopping = true;
    clearTimeout(timer);
    timer = setTimeout(fail, 1000);
    node.port.postMessage('flush');
  }

  function finish() {
    if (closed) return;
    close();
    complete(samples.slice(0, length), rate);
  }

  async function start() {
    const resume = context.resume();
    const request = navigator.mediaDevices.getUserMedia({ audio: true }).then(input => {
      stream = input;
      if (closed) input.getTracks().forEach(track => track.stop());
      else input.getAudioTracks()[0].onended = fail;
    });
    await Promise.all([resume, request, context.audioWorklet.addModule('./pcm.js')]);
    if (closed) return;
    const source = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, 'pcm');
    node.onprocessorerror = fail;
    node.port.onmessage = ({ data }) => {
      if (data === null) return finish();
      const count = Math.min(data.length, samples.length - length);
      samples.set(data.subarray(0, count), length);
      length += count;
      onFrame(length / rate);
      if (length === samples.length) finish();
    };
    source.connect(node).connect(context.destination);
    clearTimeout(timer);
    timer = setTimeout(fail, 15000);
  }

  timer = setTimeout(fail, 30000);
  start().catch(fail);
  return { stop, cancel: close };
}

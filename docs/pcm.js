// Batch render quanta to avoid posting hundreds of messages per second.
class PCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.offset = 0;
    this.port.onmessage = () => {
      this.port.postMessage(this.buffer.subarray(0, this.offset));
      this.port.postMessage(null);
    };
  }

  process(inputs) {
    const channel = inputs[0][0];
    if (channel) {
      for (const sample of channel) {
        this.buffer[this.offset++] = sample;
        if (this.offset === this.buffer.length) {
          this.port.postMessage(this.buffer);
          this.offset = 0;
        }
      }
    }
    return true; // The output stays silent.
  }
}

registerProcessor('pcm', PCM);

// Turns microphone audio into 100 ms blocks of 16-bit samples, with their loudness.
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Int16Array(1600); this.n = 0; this.sum = 0; }
  process([input]) {
    const x = input[0]; if (!x) return true;
    for (let i = 0; i < x.length; i++) {
      const v = Math.max(-1, Math.min(1, x[i])); this.sum += v * v; this.b[this.n++] = v * 32767;
      if (this.n === 1600) { const out = this.b; this.port.postMessage({ pcm: out, rms: Math.sqrt(this.sum / 1600) }, [out.buffer]); this.b = new Int16Array(1600); this.n = 0; this.sum = 0; }
    }
    return true;
  }
}
registerProcessor('mic', Mic);

// Hands captured audio to the page as 16-bit stereo, about ten times a second.
registerProcessor('woodshed-recorder', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Int16Array(8192);
    this.used = 0;
    this.port.onmessage = () => { this.port.postMessage(this.block.slice(0, this.used)); this.port.postMessage('end'); this.used = 0; };
  }
  process([input]) {
    const left = input[0], right = input[1] ?? left;
    if (!left) return true;
    for (let i = 0; i < left.length; i++) {
      this.block[this.used++] = Math.max(-1, Math.min(1, left[i])) * 32767;
      this.block[this.used++] = Math.max(-1, Math.min(1, right[i])) * 32767;
      if (this.used === this.block.length) { this.port.postMessage(this.block.slice()); this.used = 0; }
    }
    return true;
  }
});

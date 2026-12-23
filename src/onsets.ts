/** Finds note attacks in a recording, so a dragged note can snap to the sound it belongs to. */
const HOP = 256;

/** Times in seconds, ascending. */
export function findOnsets(buffer: Pick<AudioBuffer, 'length' | 'sampleRate' | 'numberOfChannels' | 'getChannelData'>): number[] {
  const n = Math.floor(buffer.length / HOP), channels = Math.min(2, buffer.numberOfChannels);
  const body = new Float32Array(n), edge = new Float32Array(n);
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    let last = 0;
    for (let i = 0; i < n; i++) {
      let sum = 0, rough = 0;
      for (let k = i * HOP, end = k + HOP; k < end; k++) { const v = data[k], d = v - last; sum += v * v; rough += d * d; last = v; }
      body[i] += sum; edge[i] += rough; // the difference between samples brings out the pick over the bass
    }
  }
  const log = (v: Float32Array) => { const top = v.reduce((a, b) => Math.max(a, b), 1e-9); return v.map(x => Math.log10(x / top + 1e-4)); };
  const a = log(body), b = log(edge), rise = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    const from = Math.max(0, i - 4);
    let la = 0, lb = 0;
    for (let k = from; k < i; k++) { la += a[k]; lb += b[k]; }
    rise[i] = Math.max(0, a[i] - la / (i - from)) + Math.max(0, b[i] - lb / (i - from));
  }
  const out: number[] = [], reach = Math.round(0.05 * buffer.sampleRate / HOP);
  for (let i = 1; i < n; i++) {
    if (rise[i] < 0.25) continue;
    let peak = true;
    for (let k = Math.max(0, i - reach); k <= Math.min(n - 1, i + reach) && peak; k++) if (rise[k] > rise[i] || (rise[k] === rise[i] && k < i)) peak = false;
    if (!peak) continue;
    // The peak comes once the note is under way; the attack is where the climb began.
    let start = i;
    while (start > 1 && rise[start - 1] > rise[i] * 0.4 && i - start < 4) start--;
    out.push(start * HOP / buffer.sampleRate);
  }
  return out;
}
export function nearest(times: number[], t: number, within: number): number | null {
  let lo = 0, hi = times.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid] < t) lo = mid + 1; else hi = mid; }
  const best = [times[lo - 1], times[lo]].filter(x => x !== undefined).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
  return best !== undefined && Math.abs(best - t) <= within ? best : null;
}

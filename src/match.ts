/** Recognises the same song in someone else's copy of the recording, so shared sync points can be moved onto it. */
const RATE = 100, COARSE = 4;

type Sound = Pick<AudioBuffer, 'length' | 'sampleRate' | 'numberOfChannels' | 'getChannelData'>;

/** How suddenly the sound swells, 100 times a second, one byte each. Enough to recognise a recording, far too little to hear it. */
export function fingerprint(buffer: Sound): Uint8Array {
  const n = Math.floor(buffer.length / buffer.sampleRate * RATE), hop = buffer.sampleRate / RATE, out = new Uint8Array(n);
  const body = new Float32Array(n), edge = new Float32Array(n), channels = Math.min(2, buffer.numberOfChannels);
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    let last = 0;
    for (let i = 0; i < n; i++) for (let k = Math.round(i * hop), end = Math.round((i + 1) * hop); k < end; k++) { const v = data[k], d = v - last; body[i] += v * v; edge[i] += d * d; last = v; }
  }
  const log = (v: Float32Array) => { const top = v.reduce((a, b) => Math.max(a, b), 1e-9); return v.map(x => Math.log10(x / top + 1e-4)); };
  const a = log(body), b = log(edge);
  for (let i = 2; i < n; i++) out[i] = Math.min(255, 120 * (Math.max(0, a[i] - (a[i - 1] + a[i - 2]) / 2) + Math.max(0, b[i] - (b[i - 1] + b[i - 2]) / 2)));
  return out;
}

/** A moment `t` in the first recording is at `t * k + offset` in the second. */
export interface Fit { k: number; offset: number }

/** Correlation (−1…1) of `a` with `b` moved `lag` steps, over a stretch of `a`. */
function correlate(a: ArrayLike<number>, b: ArrayLike<number>, lag: number, from = 0, to = a.length): number {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let i = Math.max(from, -lag), end = Math.min(to, b.length - lag); i < end; i++) { const x = a[i], y = b[i + lag]; n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; }
  const d = Math.sqrt((saa - sa * sa / n) * (sbb - sb * sb / n));
  return n > 1 && d > 0 ? (sab - sa * sb / n) / d : 0;
}
function bestLag(a: ArrayLike<number>, b: ArrayLike<number>, lo: number, hi: number, from?: number, to?: number): { lag: number; r: number } {
  let best = { lag: lo, r: -1 };
  for (let lag = lo; lag <= hi; lag++) { const r = correlate(a, b, lag, from, to); if (r > best.r) best = { lag, r }; }
  return best;
}
const thin = (v: Uint8Array) => Float32Array.from({ length: Math.floor(v.length / COARSE) }, (_, i) => { let s = 0; for (let k = 0; k < COARSE; k++) s += v[i * COARSE + k]; return s; });

/** Where the first recording sits in the second, or null when they do not seem to be the same one. */
export function matchRecordings(a: Uint8Array, b: Uint8Array): Fit | null {
  // Each stretch looks for itself in the whole of the other recording. In the same recording they all agree; in another song they land anywhere.
  const size = Math.min(20 * RATE, Math.floor(a.length / 4)), step = size >> 1, found: { t: number; lag: number }[] = [];
  if (size < RATE || b.length < size) return null;
  const ca = thin(a), cb = thin(b);
  let stretches = 0;
  for (let from = 0; from + size <= a.length; from += step) {
    stretches++;
    const c = Math.floor(from / COARSE), rough = bestLag(ca, cb, -c, cb.length - c - Math.floor(size / COARSE), c, c + Math.floor(size / COARSE));
    if (rough.r < 0.3) continue;
    found.push({ t: from + size / 2, lag: bestLag(a, b, (rough.lag - 2) * COARSE, (rough.lag + 2) * COARSE, from, from + size).lag });
  }
  // Another pressing may run very slightly faster, so the agreement is a line rather than one number.
  let best: { t: number; lag: number }[] = [];
  for (const p of found) for (const q of found) {
    const slope = p === q ? 0 : (q.lag - p.lag) / (q.t - p.t);
    if (Math.abs(slope) > 0.012) continue;
    const agree = found.filter(x => Math.abs(p.lag + slope * (x.t - p.t) - x.lag) <= 3);
    if (agree.length > best.length) best = agree;
  }
  if (best.length < Math.max(3, stretches * 0.4)) return null;
  const mean = (f: (p: { t: number; lag: number }) => number) => best.reduce((n, p) => n + f(p), 0) / best.length, t = mean(p => p.t), lag = mean(p => p.lag);
  const slope = mean(p => (p.t - t) * (p.lag - lag)) / (mean(p => (p.t - t) ** 2) || 1);
  return Math.abs(slope) > 3e-4 ? { k: 1 + slope, offset: (lag - slope * t) / RATE } : { k: 1, offset: lag / RATE };
}

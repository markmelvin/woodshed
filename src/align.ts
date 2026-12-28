/** Lines a tab up with a recording: listens for the tab's notes, then finds the steadiest way through the song that hits most of them. */

/** Positions are in the tab's own musical units (bars, for a text tab). `key` = MIDI note. */
export interface AlignNote { at: number; key: number }
export interface AlignInput { notes: AlignNote[]; /** start of every bar */ bars: number[]; total: number; /** points that must stay where they are */ fixed: { t: number; at: number }[] }
export interface Placed { t: number; at: number; sure: boolean }
export interface Alignment { pins: Placed[]; /** semitones the recording sounds above the tab as written */ shift: number; /** how much of the tab was found, 0…1 */ found: number }

const LOW = 26, HIGH = 90, KEYS = HIGH - LOW + 1, FINE = 4;

export interface Heard { /** seconds per frame */ hop: number; frames: number; /** how strongly each note starts in each frame, on a common scale: 0 is usual */ keys: Float32Array; /** sudden sounds of any pitch, FINE times per frame */ attacks: Float32Array }

/** In-place complex FFT; the length must be a power of two. */
function fft(re: Float32Array, im: Float32Array, cos: Float32Array, sin: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < half; k++) {
      const c = cos[k * step], s = sin[k * step], a = i + k, b = a + half, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}
/** Magnitude spectra of a mono signal, one centred on each frame. */
function spectra(x: Float32Array, size: number, hop: number, frames: number, use: (mag: Float32Array, frame: number) => void): void {
  const re = new Float32Array(size), im = new Float32Array(size), mag = new Float32Array(size >> 1);
  const cos = Float32Array.from({ length: size >> 1 }, (_, i) => Math.cos(2 * Math.PI * i / size)), sin = Float32Array.from({ length: size >> 1 }, (_, i) => -Math.sin(2 * Math.PI * i / size));
  const win = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  // Two real frames fit in one complex transform.
  const other = new Float32Array(size >> 1);
  for (let f = 0; f < frames; f += 2) {
    const a = f * hop - (size >> 1), b = a + hop;
    for (let i = 0; i < size; i++) { re[i] = (x[a + i] ?? 0) * win[i]; im[i] = (x[b + i] ?? 0) * win[i]; }
    fft(re, im, cos, sin);
    for (let k = 1; k < size >> 1; k++) {
      const p = re[k], q = im[k], r = re[size - k], s = im[size - k];
      mag[k] = Math.hypot(p + r, q - s) / 2; other[k] = Math.hypot(q + s, r - p) / 2;
    }
    use(mag, f);
    if (f + 1 < frames) use(other, f + 1);
  }
}

/** @param x mono, at 20–25 kHz */
export function listen(x: Float32Array, rate: number): Heard {
  const hop = 1024, frames = Math.ceil(x.length / hop);
  // Tuning: how far the strongest tones sit from concert pitch, so that a recording between two keys still lands on notes.
  const votes = new Float32Array(20);
  spectra(x, 8192, hop * 8, Math.ceil(frames / 8), mag => {
    let top = 0; for (let k = 20; k < 500; k++) top = Math.max(top, mag[k]);
    for (let k = 40; k < 500; k++) if (mag[k] > top * 0.1 && mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) {
      const off = (mag[k + 1] - mag[k - 1]) / (2 * (2 * mag[k] - mag[k - 1] - mag[k + 1]) || 1), p = 69 + 12 * Math.log2((k + off) * rate / 8192 / 440);
      votes[Math.floor((p - Math.floor(p)) * 20) % 20] += mag[k] / top;
    }
  });
  let tune = 0, best = -1;
  for (let i = 0; i < 20; i++) { const v = votes[i] + 0.7 * (votes[(i + 1) % 20] + votes[(i + 19) % 20]); if (v > best) { best = v; tune = (i + 0.5) / 20; } }
  if (tune > 0.5) tune -= 1;

  // Energy per semitone; low notes need the longer window to be told apart.
  const span = KEYS + 30, power = new Float32Array(frames * span);
  const collect = (size: number, from: number, to: number) => {
    const edges = Array.from({ length: span + 1 }, (_, k) => 440 * 2 ** ((LOW + k - 0.5 + tune - 69) / 12) * size / rate);
    spectra(x, size, hop, frames, (mag, f) => {
      for (let k = from; k < to; k++) {
        const lo = edges[k], hi = edges[k + 1], a = Math.ceil(lo), b = Math.floor(hi);
        let v = 0;
        if (b < a) { const c = (lo + hi) / 2, i = Math.floor(c); v = mag[i] + (mag[i + 1] - mag[i]) * (c - i); } else for (let i = a; i <= b && i < mag.length; i++) v = Math.max(v, mag[i]);
        power[f * span + k] = v;
      }
    });
  };
  collect(8192, 0, 34); collect(4096, 34, span);
  let sum = 0; for (const v of power) sum += v;
  const scale = 10 / (sum / power.length || 1);
  for (let i = 0; i < power.length; i++) power[i] = Math.log1p(power[i] * scale);

  // A note shows as its own pitch plus overtones, standing out from the pitches around it.
  const tone = new Float32Array(frames * KEYS);
  for (let f = 0; f < frames; f++) {
    const o = f * span, flat = (k: number) => { const j = o + k, n = k > 1 && k < span - 2 ? (power[j - 2] + power[j - 1] + power[j + 1] + power[j + 2]) / 4 : power[j]; return power[j] - 0.8 * n; };
    for (let k = 0; k < KEYS; k++) tone[f * KEYS + k] = flat(k) + 0.6 * flat(k + 12) + 0.4 * flat(k + 19) + 0.3 * flat(k + 24);
  }
  const keys = new Float32Array(frames * KEYS);
  for (let k = 0; k < KEYS; k++) {
    let m = 0, v = 0;
    for (let f = 0; f < frames; f++) {
      const at = (g: number) => tone[Math.min(frames - 1, Math.max(0, g)) * KEYS + k], after = (at(f + 1) + at(f + 2)) / 2;
      const value = Math.max(0, after - (at(f - 1) + at(f - 2)) / 2) + 0.35 * Math.max(0, after);
      keys[f * KEYS + k] = value; m += value; v += value * value;
    }
    m /= frames; const sd = Math.sqrt(Math.max(1e-6, v / frames - m * m)) + 0.05;
    for (let f = 0; f < frames; f++) keys[f * KEYS + k] = Math.min(4, (keys[f * KEYS + k] - m) / sd);
  }
  return { hop: hop / rate, frames, keys, attacks: attacks(x, hop / FINE, frames * FINE) };
}
function attacks(x: Float32Array, hop: number, count: number): Float32Array {
  const size = 512, bands = 24, now = new Float32Array(bands), hist: Float32Array[] = [], out = new Float32Array(count);
  spectra(x, size, hop, count, (mag, f) => {
    let rise = 0;
    for (let b = 0; b < bands; b++) {
      const lo = Math.round(2 * 1.2 ** b), hi = Math.max(lo + 1, Math.round(2 * 1.2 ** (b + 1)));
      let v = 0; for (let i = lo; i < hi && i < mag.length; i++) v += mag[i];
      now[b] = Math.log1p(v * 30);
      if (hist.length > 1) rise += Math.max(0, now[b] - Math.max(hist[0][b], hist[1][b]));
    }
    hist.push(now.slice()); if (hist.length > 2) hist.shift();
    out[f] = rise;
  });
  let m = 0; for (const v of out) m += v; m /= count || 1;
  let sd = 0; for (const v of out) sd += (v - m) ** 2; sd = Math.sqrt(sd / (count || 1)) || 1;
  return out.map(v => Math.min(4, (v - m) / sd));
}

/** Follows the bars through the recording. State: the frame a bar starts on, and how long a unit of tab lasts. */
interface Path { score: number; starts: number[]; tempo: number[]; jumped: boolean[]; trust: number[] }
const JUMP = 14, BEND = 1.2, SLIP = 0.5;

function follow(h: Heard, input: AlignInput, shift: number, detail: boolean): Path | null {
  const { bars, total } = input, count = bars.length, frames = h.frames, room = Math.ceil(frames * 1.15);
  const usual = frames / total, slow = Math.min(usual * 1.25, 10 / h.hop), quick = Math.max(Math.min(usual * 0.35, 1.4 / h.hop, slow / 1.5), 0.6 / h.hop), ratio = detail ? 1.025 : 1.05;
  if (!(slow > quick)) return null;
  const tempos = Array.from({ length: Math.ceil(Math.log(slow / quick) / Math.log(ratio)) + 1 }, (_, i) => quick * ratio ** i), n = tempos.length, stride = detail ? 1 : 2;
  const cells = Math.ceil(room / stride) * n, rows = cells / n, len = (j: number) => (bars[j + 1] ?? total) - bars[j];

  const inBar: { at: number; key: number; w: number }[][] = bars.map(() => []);
  let j = 0;
  for (const note of input.notes) {
    while (j < count - 1 && note.at >= bars[j + 1] - 1e-9) j++;
    const key = note.key + shift - LOW;
    if (key >= 0 && key < KEYS) inBar[j].push({ at: note.at - bars[j], key, w: 1 });
  }
  // A strummed chord is one event, not six.
  for (const b of inBar) for (const x of b) x.w = 1 / Math.sqrt(b.filter(y => Math.abs(y.at - x.at) < 1e-6).length);

  // Bars that come round again are only scored once.
  const known = new Map<string, Float32Array>(), ids = inBar.map(b => b.map(x => `${x.at.toFixed(4)}:${x.key}`).join()), uses = new Map<string, number>();
  for (const id of ids) uses.set(id, (uses.get(id) ?? 0) + 1);
  const scores = (j: number): Float32Array => {
    const id = ids[j];
    let s = known.get(id);
    if (s) return s;
    s = new Float32Array(cells);
    for (const x of inBar[j]) for (let i = 0; i < n; i++) {
      const d = Math.round(tempos[i] * x.at);
      for (let r = 0, f = d; r < rows && f < frames; r++, f += stride) s[r * n + i] += x.w * h.keys[f * KEYS + x.key];
    }
    if (uses.get(id)! > 1) known.set(id, s);
    return s;
  };
  /** The same for one tempo. */
  const column = (j: number, i: number): Float32Array => {
    const s = new Float32Array(rows);
    for (const x of inBar[j]) for (let r = 0, f = Math.round(tempos[i] * x.at); r < rows && f < frames; r++, f += stride) s[r] += x.w * h.keys[f * KEYS + x.key];
    return s;
  };

  let now = new Float32Array(cells), next = new Float32Array(cells);
  const back: Uint8Array[] = [], from: Int32Array[] = [];
  for (let j = 0; j < count; j++) {
    const s = scores(j), pins = input.fixed.filter(p => p.at >= bars[j] - 1e-6 && (p.at < (bars[j + 1] ?? Infinity) - 1e-6));
    if (j === 0) next.set(s);
    else {
      const how = new Uint8Array(cells), source = new Int32Array(rows).fill(-1), steps = tempos.map(t => t * len(j - 1) / stride);
      // Best way of having finished the previous bar by each frame, whatever comes after it.
      const done = new Float32Array(rows).fill(-1e9), which = new Int32Array(rows).fill(-1);
      for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) { const e = r + Math.round(steps[i]), v = now[r * n + i]; if (e < rows && v > done[e]) { done[e] = v; which[e] = r * n + i; } }
      for (let r = 1; r < rows; r++) if (done[r - 1] >= done[r]) { done[r] = done[r - 1]; which[r] = which[r - 1]; }
      for (let r = 0; r < rows; r++) {
        source[r] = which[r];
        for (let i = 0; i < n; i++) {
          let best = done[r] - JUMP, code = 0;
          for (let di = -1; di <= 1; di++) {
            const pi = i + di;
            if (pi < 0 || pi >= n) continue;
            const base = r - Math.round(steps[pi]);
            for (let dt = -1; dt <= 1; dt++) {
              const p = base + dt;
              if (p < 0 || p >= rows) continue;
              const v = now[p * n + pi] - (di ? BEND : 0) - (dt ? SLIP : 0);
              if (v > best) { best = v; code = 1 + (di + 1) * 3 + dt + 1; }
            }
          }
          next[r * n + i] = best + s[r * n + i];
          how[r * n + i] = code;
        }
      }
      back.push(how); from.push(source);
    }
    for (const p of pins) {
      const at = p.at - bars[j], t = p.t / h.hop;
      for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) if (Math.abs(r * stride + tempos[i] * at - t) > 1.5 * stride) next[r * n + i] -= 1e6;
    }
    [now, next] = [next, now];
  }
  let cell = 0;
  for (let c = 1; c < cells; c++) if (now[c] > now[cell]) cell = c;
  const path: Path = { score: now[cell], starts: [], tempo: [], jumped: [], trust: [] };
  for (let j = count - 1; j >= 0; j--) {
    const r = Math.floor(cell / n), i = cell % n, s = column(j, i);
    path.starts.unshift(r * stride); path.tempo.unshift(tempos[i]);
    // How special this place is for this bar, compared with everywhere else in the song.
    let m = 0, v = 0; const used = Math.min(rows, Math.floor(frames / stride));
    for (let q = 0; q < used; q++) { const x = s[q]; m += x; v += x * x; }
    m /= used; path.trust.unshift(inBar[j].length ? (s[r] - m) / (Math.sqrt(v / used - m * m) || 1) : NaN);
    if (j === 0) { path.jumped.unshift(false); break; }
    const code = back[j - 1][cell];
    path.jumped.unshift(!code);
    if (!code) { cell = from[j - 1][r]; continue; }
    const pi = i + Math.floor((code - 1) / 3) - 1, dt = (code - 1) % 3 - 1;
    cell = (r - Math.round(tempos[pi] * len(j - 1) / stride) + dt) * n + pi;
  }
  return path;
}

export function align(h: Heard, input: AlignInput): Alignment | null {
  if (!input.notes.length || h.frames < 20) return null;
  // First roughly, in each likely key: tabs are often written in standard tuning for a song played lower, or with a capo.
  const tries = [0, -1, 1, -2, 2, -3, 3].map(shift => ({ shift, score: follow(h, input, shift, false)?.score ?? -Infinity }));
  const top = tries.reduce((a, b) => (b.score > a.score ? b : a)), shift = top.score > tries[0].score * 1.1 + 2 ? top.shift : 0;
  const path = follow(h, input, shift, true);
  if (!path) return null;
  // Even the wrong tab fits somewhere, but only about this well, and about as well in any other key.
  const trust = path.trust.filter(Number.isFinite), mean = trust.reduce((a, b) => a + b, 0) / (trust.length || 1);
  const rival = Math.max(...tries.filter(t => t.shift !== shift).map(t => t.score)), score = tries.find(t => t.shift === shift)!.score;
  const out = finish(h, input, path, shift), enough = 2.7 + 0.4 * Math.max(0, 8 - trust.length); // a few notes can match by luck
  if (!input.fixed.length && (mean < enough || (mean < 3.5 && score < rival * 1.2))) out.found = 0;
  return out;
}

function finish(h: Heard, input: AlignInput, path: Path, shift: number): Alignment {
  const { bars, total } = input, count = bars.length, end = (j: number) => bars[j + 1] ?? total;
  // Smooth the evidence: one odd bar between good ones is fine, a run of them is not.
  const trust = path.trust.map((_, j) => { const v = path.trust.slice(Math.max(0, j - 2), j + 3).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b) / v.length : 0; });

  // Then move every bar line by up to 90 ms, so that notes fall on attacks.
  const reach = 8, options = 2 * reach + 1, step = h.hop / FINE, near = (t: number) => { const f = t / step, i = Math.floor(f), a = h.attacks[i] ?? 0, b = h.attacks[i + 1] ?? 0; return a + (b - a) * (f - i); };
  const times: number[] = new Array(count + 1);
  for (let a = 0; a < count;) {
    let b = a + 1;
    while (b < count && !path.jumped[b]) b++;
    const base = [...path.starts.slice(a, b), path.starts[b - 1] + path.tempo[b - 1] * (end(b - 1) - bars[b - 1])].map(f => f * h.hop), knots = base.length;
    let cost = new Float32Array(options);
    const back: Uint8Array[] = [];
    for (let k = 1; k < knots; k++) {
      const j = a + k - 1, span = end(j) - bars[j], ats = [...new Set(input.notes.filter(n => n.at >= bars[j] - 1e-9 && n.at < end(j) - 1e-9).map(n => (n.at - bars[j]) / span))];
      const fresh = new Float32Array(options).fill(-1e9), how = new Uint8Array(options);
      const pinned = input.fixed.filter(p => p.at >= bars[j] - 1e-6 && p.at < end(j) - 1e-6);
      for (let p = 0; p < options; p++) for (let q = 0; q < options; q++) {
        const t0 = base[k - 1] + (p - reach) * step, t1 = base[k] + (q - reach) * step;
        let v = cost[p] - 0.06 * (q - p) ** 2;
        for (const x of ats) v += near(t0 + (t1 - t0) * x);
        for (const f of pinned) v -= 1e4 * Math.abs(t0 + (t1 - t0) * (f.at - bars[j]) / span - f.t);
        if (v > fresh[q]) { fresh[q] = v; how[q] = p; }
      }
      back.push(how); cost = fresh;
    }
    let q = cost.indexOf(Math.max(...cost));
    for (let k = knots - 1; k >= 0; k--) { if (k < knots - 1 || b === count) times[a + k] = base[k] + (q - reach) * step; if (k) q = back[k - 1][q]; }
    a = b;
  }

  const pins: Placed[] = [], GOOD = 3;
  let last = -1;
  const place = (j: number) => { pins.push({ t: times[j], at: j === count ? total : bars[j], sure: (trust[Math.min(j, count - 1)] + trust[Math.max(0, j - 1)]) / 2 > GOOD }); last = j; };
  for (let j = 0; j <= count; j++) {
    if (j === 0 || path.jumped[j]) {
      // Bars the tab leaves out: finish the bar before at its own speed, then carry on where the music resumes.
      if (j) { if (last < j - 1) place(j - 1); const l = path.tempo[j - 1] * h.hop * (bars[j] - bars[j - 1]); pins.push({ t: Math.min(times[j] - 0.02, times[j - 1] + l * 0.97), at: bars[j - 1] + (bars[j] - bars[j - 1]) * 0.97, sure: pins.at(-1)!.sure }); }
      place(j);
      continue;
    }
    if (j === count) { if (last < j) place(j); break; }
    // Otherwise only where a straight line from the last point would drift, or every four bars.
    const a = last, b = j + 1;
    if (b > count || path.jumped[b]) continue;
    const at = (k: number) => bars[k] ?? total;
    let off = 0;
    for (let k = a + 1; k < b; k++) off = Math.max(off, Math.abs(times[a] + (times[b] - times[a]) * (at(k) - at(a)) / (at(b) - at(a)) - times[k]));
    if (off > 0.025 || j - a >= 4) place(j);
  }
  const heard = path.trust.filter(Number.isFinite);
  return { pins, shift, found: heard.length ? trust.filter((t, j) => Number.isFinite(path.trust[j]) && t > GOOD).length / heard.length : 0 };
}

const OPEN: Record<number, number[]> = { 4: [43, 38, 33, 28], 5: [43, 38, 33, 28, 23], 6: [64, 59, 55, 50, 45, 40], 7: [64, 59, 55, 50, 45, 40, 35], 8: [64, 59, 55, 50, 45, 40, 35, 30] };
/** The note each open string sounds, top string first, going by the names written beside the tab. */
export function openStrings(names: string[]): number[] {
  const usual = OPEN[names.length] ?? OPEN[6];
  return names.map((name, i) => {
    const m = /^([a-g])([#♯b♭]?)/i.exec(name), open = usual[i] ?? 40;
    if (!m) return open;
    const pitch = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()]! + (m[2] ? (/[#♯]/.test(m[2]) ? 1 : -1) : 0);
    const off = ((pitch - open) % 12 + 18) % 12 - 6;
    return open + off;
  });
}

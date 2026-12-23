/** Waveform summary: for each short slice of the song, its lowest and highest sample and its average loudness (RMS). */
export interface Level { perSecond: number; min: Float32Array; max: Float32Array; rms: Float32Array }
/** Finest first. */
export type Wave = Level[];

const SLICE = 32, COARSER = 16;

export function computeWave(buffer: Pick<AudioBuffer, 'length' | 'sampleRate' | 'numberOfChannels' | 'getChannelData'>): Wave {
  const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c));
  const n = Math.ceil(buffer.length / SLICE);
  const fine: Level = { perSecond: buffer.sampleRate / SLICE, min: new Float32Array(n), max: new Float32Array(n), rms: new Float32Array(n) };
  let top = 0.01;
  for (let i = 0; i < n; i++) {
    const from = i * SLICE, to = Math.min(buffer.length, from + SLICE);
    let lo = 0, hi = 0, sum = 0;
    for (const data of channels) for (let k = from; k < to; k++) { const v = data[k]; if (v < lo) lo = v; else if (v > hi) hi = v; sum += v * v; }
    fine.min[i] = lo; fine.max[i] = hi; fine.rms[i] = Math.sqrt(sum / ((to - from) * channels.length));
    top = Math.max(top, hi, -lo);
  }
  // Scale so the loudest moment fills the height.
  for (const part of [fine.min, fine.max, fine.rms]) for (let i = 0; i < n; i++) part[i] /= top;
  const m = Math.ceil(n / COARSER);
  const coarse: Level = { perSecond: fine.perSecond / COARSER, min: new Float32Array(m), max: new Float32Array(m), rms: new Float32Array(m) };
  for (let i = 0; i < m; i++) [coarse.min[i], coarse.max[i], coarse.rms[i]] = summarise(fine, i * COARSER, (i + 1) * COARSER);
  return [fine, coarse];
}

function summarise(l: Level, from: number, to: number): [number, number, number] {
  let lo = 0, hi = 0, sum = 0;
  const end = Math.min(to, l.min.length);
  for (let i = from; i < end; i++) { if (l.min[i] < lo) lo = l.min[i]; if (l.max[i] > hi) hi = l.max[i]; sum += l.rms[i] ** 2; }
  return [lo, hi, end > from ? Math.sqrt(sum / (end - from)) : 0];
}

/** Lowest, highest and RMS between two times, from the coarsest level that is still exact enough. */
export function waveBetween(wave: Wave, a: number, b: number): [number, number, number] {
  const level = wave.findLast(l => (b - a) * l.perSecond >= 2) ?? wave[0];
  const from = Math.max(0, Math.floor(a * level.perSecond));
  return summarise(level, from, Math.max(from + 1, Math.floor(b * level.perSecond)));
}

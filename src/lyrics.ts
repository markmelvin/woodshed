/** Song words, one line at a time. `t` is when a line starts, or null until someone says. Until then, `bar` can tell where in the tab it is sung. */
export interface LyricLine { t: number | null; text: string; bar?: number }

/** Reads plain words, or an LRC file, where each line begins with [minutes:seconds]. */
export function parseLyrics(source: string): LyricLine[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n'), out: LyricLine[] = [];
  const offset = Number(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im.exec(source)?.[1] ?? 0) / 1000;
  const timed = lines.some(l => /^\s*\[\d{1,3}:\d{1,2}([.:]\d{1,3})?\]/.test(l));
  for (const line of lines) {
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    const text = line.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]|<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').replace(/\s+/g, ' ').trim();
    if (stamps.length) { for (const m of stamps) out.push({ t: Math.max(0, Number(m[1]) * 60 + Number(m[2]) + Number(`0.${m[3] ?? 0}`) - offset), text }); continue; }
    // Titles such as [Chorus] and file details such as [ar:…] are not sung.
    if (text && !/^\[[^\]]*\]$/.test(text)) out.push({ t: null, text });
  }
  return timed ? order(out) : out;
}
/** A line written with several times is sung several times, so timed lines go by the clock and untimed ones stay after their neighbour. */
function order(lines: LyricLine[]): LyricLine[] {
  let last = 0;
  return lines.map((l, i) => ({ l, i, key: l.t === null ? last : (last = l.t) })).sort((a, b) => a.key - b.key || a.i - b.i).map(x => x.l);
}
/** As text that `parseLyrics` reads back. */
export const formatLyrics = (lines: LyricLine[]): string => lines.map(({ t, text }) => {
  if (t === null) return text;
  const c = Math.round(t * 100);
  return `[${String(Math.floor(c / 6000)).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}]${text}`;
}).join('\n');

/** Lines that only know their bar get its time, as long as that does not put them past a line someone placed. */
export function timeByBars(lines: LyricLine[], time: (bar: number) => number): LyricLine[] {
  return lines.map((l, i) => {
    if (l.t !== null || l.bar === undefined) return l;
    const t = Math.max(0, time(l.bar)), before = lines.slice(0, i).findLast(x => x.t !== null)?.t ?? -1, after = lines.slice(i + 1).find(x => x.t !== null)?.t ?? Infinity;
    return t > before && t < after ? { ...l, t } : l;
  });
}
/** Edited words keep the bars of the lines they were. */
export function keepBars(old: LyricLine[], lines: LyricLine[]): LyricLine[] {
  let at = 0;
  return lines.map((l, i) => {
    const same = old.length === lines.length ? i : old.findIndex((o, k) => k >= at && o.text === l.text);
    if (same < 0) return l;
    at = same + 1;
    return l.t === null && old[same].bar !== undefined ? { ...l, bar: old[same].bar } : l;
  });
}

/** A start for every line: the known ones, and a guess at an even pace for those between and around them. */
export function lineTimes(lines: LyricLine[], duration: number): number[] {
  const known = lines.flatMap((l, i) => (l.t === null ? [] : [i])), out = lines.map(l => l.t ?? 0), n = lines.length;
  if (!known.length) return lines.map((_, i) => duration * (i + 0.5) / (n + 1));
  const first = known[0], last = known.at(-1)!, pace = last > first ? (out[last] - out[first]) / (last - first) : Math.min(4, duration / n);
  for (let k = 1; k < known.length; k++) { const a = known[k - 1], b = known[k]; for (let i = a + 1; i < b; i++) out[i] = out[a] + (out[b] - out[a]) * (i - a) / (b - a); }
  const head = Math.min(pace, out[first] / (first + 1)), tail = Math.min(pace, Math.max(0.01, (duration - out[last]) / (n - last)));
  for (let i = 0; i < first; i++) out[i] = out[first] - head * (first - i);
  for (let i = last + 1; i < n; i++) out[i] = out[last] + tail * (i - last);
  return out;
}

/** Sets when a line starts; it cannot pass the timed lines on either side. */
export function placeLine(lines: LyricLine[], index: number, t: number): LyricLine[] {
  const before = lines.slice(0, index).findLast(l => l.t !== null)?.t ?? -0.05, after = lines.slice(index + 1).find(l => l.t !== null)?.t ?? Infinity;
  const at = Math.max(0, before + 0.05, Math.min(after - 0.05, t));
  return lines.map((l, i) => (i === index ? { ...l, t: at } : l));
}
/** Tapping along overrides older times that are now in the way. */
export function tapLine(lines: LyricLine[], index: number, t: number): LyricLine[] {
  return lines.map((l, i) => (i === index ? { ...l, t } : l.t !== null && (i < index ? l.t >= t : l.t <= t) ? { ...l, t: null } : l));
}

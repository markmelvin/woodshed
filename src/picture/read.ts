/** Reads tab out of a picture of a screen: staves, bars, notes and rhythm. Everything is measured against the distance between two strings. */
import { blobs, drawTemplates, recognise, type Blob, type Box, type Ink, type Template } from './glyphs';

export interface PicNote { row: number; /** a number, or x for a dead note */ fret: string; /** in brackets */ held: boolean; box: Box; sure: boolean; /** b = bend, \ and / = slide, ~ = vibrato */ mark: string }
/** `length` in whole notes, 0 while unknown. A beat without notes is a rest or something still ringing. */
export interface Beat { x: number; at: number; length: number; rest: boolean; /** the lengths a rest of this shape can have, likeliest first */ might?: number[]; notes: PicNote[] }
export interface PicBar { /** ink that looks like a note but could not be read, or a stem with nothing to it */ unread: boolean; /** something hides part of it */ covered: boolean; x0: number; x1: number; number: number | null; beats: Beat[]; opens: boolean; closes: boolean; /** under a bracket: played on one pass of a repeat only */ ending: boolean; /** a whole bar in whole notes */ meter: number; /** false when the rhythm did not add up and went by spacing instead */ counted: boolean }
export interface PicStaff { lines: number[]; gap: number; x0: number; x1: number; bars: PicBar[]; tuning: string[]; /** something is drawn below it to show the rhythm */ stems: boolean }
export interface Reading { width: number; height: number; staves: PicStaff[]; /** how far below a staff its stems end, in string distances */ foot: number }
export interface Pixels { width: number; height: number; data: Uint8ClampedArray }

export function toInk({ width, height, data }: Pixels): Ink {
  const n = width * height, lum = new Uint8Array(n), count = new Uint32Array(256);
  for (let i = 0; i < n; i++) count[lum[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2])]++;
  const back = count.indexOf(Math.max(...count)), range = Math.max(back, 255 - back), ink = new Float32Array(n);
  for (let i = 0; i < n; i++) ink[i] = Math.abs(lum[i] - back) / range;
  return { width, height, ink };
}

interface Line { y: number; x0: number; x1: number; length: number; /** where its first few strokes begin */ starts: number[] }
/** Rows of pixels that are mostly long straight strokes. */
function longLines({ width, height, ink }: Ink): Line[] {
  const rows: Line[] = [], least = Math.max(14, width / 250);
  for (let y = 0; y < height; y++) {
    let length = 0, x0 = -1, x1 = 0; const starts: number[] = [];
    for (let x = 0, from = 0; x <= width; x++) {
      if (x < width && ink[y * width + x] > 0.1) continue;
      if (x - from >= least) { length += x - from; if (x0 < 0) x0 = from; x1 = x; if (starts.length < 4) starts.push(from); }
      from = x + 1;
    }
    rows.push({ y, x0, x1, length, starts });
  }
  const out: Line[] = [], floor = width * 0.05;
  for (let y = 0; y < height; y++) {
    if (rows[y].length < floor) continue;
    let end = y; while (end + 1 < height && rows[end + 1].length >= floor) end++;
    // A long flat slur may lie right on a string: only the longest rows are the string itself.
    const best = rows.slice(y, end + 1).reduce((a, b) => (b.length > a.length ? b : a));
    let a = best.y, b = best.y; while (a > y && rows[a - 1].length > best.length * 0.5) a--; while (b < end && rows[b + 1].length > best.length * 0.5) b++;
    // A stroke two pixels thick is centred between them.
    if (b - a < 6) { let w = 0, s = 0; for (let k = a; k <= b; k++) { w += rows[k].length; s += k * rows[k].length; } out.push({ ...best, y: s / w }); }
    y = end;
  }
  return out;
}
interface Frame { lines: number[]; gap: number; x0: number; x1: number }
/** Groups of 4 to 8 lines that are equally far apart and start at the same place. The largest groups win. */
function findStaves(lines: Line[]): Frame[] {
  /** Something beside the staff, such as an icon at the edge of a window, may be level with one string and seem to be its start. */
  const together = (a: Line, b: Line, gap: number) => Math.abs(a.x0 - b.x0) <= gap * 2 || a.starts.some(p => b.starts.some(q => Math.abs(p - q) <= 2));
  const found: { run: Line[]; gap: number }[] = [];
  lines.forEach((first, i) => {
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      const gap = lines[j].y - first.y, run = [first, lines[j]], slack = Math.max(1.1, gap * 0.08);
      if (gap < 5 || !together(lines[j], first, gap)) continue;
      for (let k = j + 1; k < lines.length && run.length < 8; k++) {
        const d = lines[k].y - run.at(-1)!.y;
        if (d > gap + slack) break;
        if (d >= gap - slack && together(lines[k], first, gap)) run.push(lines[k]);
      }
      // Staves evenly down a page offer one string each, but a real staff has no other strings in between.
      const between = lines.slice(i, lines.indexOf(run.at(-1)!)).some(l => !run.includes(l) && l.length > first.length * 0.6 && together(l, first, gap));
      if (run.length >= 4 && !between) found.push({ run, gap });
    }
  });
  const taken: Frame[] = [];
  for (const { run } of found.sort((a, b) => b.run.length - a.run.length || a.gap - b.gap)) {
    const top = run[0].y, bottom = run.at(-1)!.y;
    if (taken.some(t => top <= t.lines.at(-1)! && bottom >= t.lines[0])) continue;
    taken.push({ lines: run.map(l => l.y), gap: (bottom - top) / (run.length - 1), x0: run.map(l => l.x0).sort((a, b) => a - b)[run.length >> 1], x1: Math.max(...run.map(l => l.x1)) });
  }
  return taken.sort((a, b) => a.lines[0] - b.lines[0]);
}

/** Takes off what only happens to be level with a staff, such as a scroll bar: it is solid between the strings as well, and stands apart. */
function trimEnds({ width, ink }: Ink, s: Frame): Frame {
  const on = (x: number, y: number) => ink[Math.round(y) * width + x] > 0.1;
  const string = (x: number) => s.lines.filter(y => on(x, y)).length * 2 >= s.lines.length && !s.lines.slice(1).every((y, i) => on(x, (y + s.lines[i]) / 2));
  let x0 = s.x0, x1 = Math.min(width, s.x1);
  while (x0 < x1 && !string(x0)) x0++;
  while (x1 > x0 && !string(x1 - 1)) x1--;
  // Bar lines and repeat signs at the very end belong to it.
  return { ...s, x0: x0 - s.x0 > s.gap * 1.5 && x0 < x1 ? x0 : s.x0, x1: s.x1 - x1 > s.gap * 1.5 && x0 < x1 ? x1 : s.x1 };
}

interface Upright { x: number; w: number; /** goes on above the staff, so it is a cursor and not a bar line */ over: boolean }
function barLines({ width, ink }: Ink, s: Frame): Upright[] {
  const top = Math.round(s.lines[0]) + 1, bottom = Math.round(s.lines.at(-1)!) - 1, out: Upright[] = [];
  const over = (a: number, b: number) => { const y0 = Math.max(0, Math.round(s.lines[0] - s.gap * 0.6)), y1 = Math.round(s.lines[0]) - 2; let n = 0; for (let y = y0; y < y1; y++) for (let x = a; x < b; x++) if (ink[y * width + x] > 0.1) { n++; break; } return n >= (y1 - y0) * 0.9; };
  /** A line is as strong all the way down. Brackets stacked on every string are not: they fade where one ends and the next begins. */
  const even = (a: number, b: number) => {
    const v: number[] = [];
    for (let y = top; y <= bottom; y++) if (s.lines.every(l => Math.abs(l - y) > s.gap * 0.12)) { let m = 0; for (let x = a; x < b; x++) m = Math.max(m, ink[y * width + x]); v.push(m); }
    v.sort((p, q) => p - q); return v[Math.floor(v.length * 0.05)] > v[v.length >> 1] * 0.7;
  };
  let from = -1;
  for (let x = Math.max(0, s.x0 - 2); x <= Math.min(width, s.x1 + 4); x++) {
    let n = 0; if (x < width) for (let y = top; y <= bottom; y++) if (ink[y * width + x] > 0.1) n++;
    const on = n >= (bottom - top + 1) * 0.96;
    if (on && from < 0) from = x;
    if (!on && from >= 0) { if (x - from < s.gap && even(from, x)) out.push({ x: from, w: x - from, over: over(from, x) }); from = -1; }
  }
  return out;
}

/** A copy without staff lines and bar lines, so that what is drawn on them stands alone. */
function erase(src: Ink, staves: Frame[], bars: Upright[][]): Ink {
  const { width, height } = src, ink = src.ink.slice();
  staves.forEach((s, k) => {
    for (const line of s.lines) for (let y = Math.floor(line - 1); y <= Math.ceil(line + 1); y++) {
      if (y < 0 || y >= height) continue;
      for (let x = Math.max(0, s.x0 - 2), from = x; x <= Math.min(width, s.x1 + 2); x++) {
        if (x < width && src.ink[y * width + x] > 0.05) continue;
        if (x - from >= s.gap) for (let c = from; c < x; c++) {
          // Keep the parts where something crosses the line.
          const above = src.ink[Math.max(0, Math.floor(line - 2)) * width + c], below = src.ink[Math.min(height - 1, Math.ceil(line + 2)) * width + c];
          if (Math.max(above, below) < 0.35) ink[y * width + c] = 0;
        }
        from = x + 1;
      }
    }
    for (const b of bars[k]) for (let x = Math.max(0, b.x - 1); x <= Math.min(width - 1, b.x + b.w); x++) for (let y = Math.floor(s.lines[0] - 1); y <= Math.ceil(s.lines.at(-1)! + 1); y++) ink[y * width + x] = 0;
  });
  return { width, height, ink };
}

const middle = (b: Box) => b.x + b.w / 2;
/** The numbers, crosses and brackets on one string. Also returns what is something else, such as a rest. */
function readString(ink: Ink, { gap, x0, x1 }: Frame, y: number, row: number, templates: Template[], level: number): PicNote[] {
  // Cut off half way to the next string. Whatever is cut there is no number: brackets, ties, the time signature.
  const near = blobs(ink, { x: x0 - 2, y: Math.round(y - gap / 2), w: x1 - x0 + 4, h: Math.round(gap) + 1 }, level)
    .filter(b => Math.abs(b.y + b.h / 2 - y) < gap * 0.3 && b.h >= gap * 0.45 && b.w <= gap * 1.7 && b.w >= gap * 0.08 && b.h < gap * 0.92).sort((a, b) => a.x - b.x);
  const groups: Blob[][] = [];
  for (const b of near) { const g = groups.at(-1), last = g?.at(-1); if (last && b.x - (last.x + last.w) < gap * 0.42) g!.push(b); else groups.push([b]); }
  const { width } = ink;
  /** A bracket fills the height of its cell; ties, which may touch it, do not. */
  const bracket = (from: number, to: number) => {
    let n = 0; const rows = Math.round(gap * 0.8), top = Math.round(y - gap * 0.4);
    for (let r = top; r < top + rows; r++) for (let x = Math.max(0, Math.floor(from)); x < Math.min(width, to); x++) if (ink.ink[r * width + x] > 0.3) { n++; break; }
    return n >= rows * 0.9;
  };
  const hangs = (b: Box) => { for (let r = Math.max(0, Math.round(y - gap * 0.6)); r < b.y; r++) { let any = false; for (let x = Math.max(0, Math.floor(b.x - gap * 0.15)); x <= Math.min(width - 1, b.x + b.w + gap * 0.15); x++) if (ink.ink[r * width + x] > 0.25) any = true; if (!any) return false; } return true; };
  return groups.flatMap(g => {
    let text = '', sure = true;
    for (const b of g) {
      const parts: Box[] = b.w > gap * 0.75 && b.w > b.h * 1.05 ? [{ ...b, w: b.w / 2 }, { ...b, x: b.x + b.w / 2, w: b.w / 2 }] : [b];
      for (const p of parts) {
        const r = recognise(ink, p, templates);
        if (r.score < 0.55) return [];
        // Numbers stand clear of what is above them; the curve of a bend does not.
        if (r.score < 0.75 || r.lead < 0.05) { if (hangs(p)) return []; sure = false; }
        text += r.char;
      }
    }
    if (!/^(X|\d\d?)$/.test(text) || Number(text) > 29) return [];
    const x = g[0].x, end = g.at(-1)!.x + g.at(-1)!.w, top = Math.min(...g.map(b => b.y));
    const open = bracket(x - gap * 0.42, x - 1), close = bracket(end + 1, end + gap * 0.42);
    return [{ row, fret: text.toLowerCase(), held: open || close, mark: '', sure: sure && open === close, box: { x, y: top, w: end - x, h: Math.max(...g.map(b => b.y + b.h)) - top } }];
  });
}

/** In small pictures brackets run into the numbers; looking only at the brightest parts pulls them apart again. */
function readStrings(ink: Ink, s: Frame, templates: Template[]): PicNote[] {
  const out: PicNote[] = [];
  s.lines.forEach((y, row) => { for (const level of [0.5, 0.62, 0.74]) for (const n of readString(ink, s, y, row, templates, level)) if (!out.some(o => o.row === row && o.box.x < n.box.x + n.box.w + s.gap * 0.5 && o.box.x + o.box.w + s.gap * 0.5 > n.box.x)) out.push(n); });
  return out;
}

interface Upstroke { x: number; y0: number; y1: number; peak: number }
/** Vertical strokes just below a staff: stems, but also parts of letters. */
function upstrokes({ width, height, ink }: Ink, s: Frame): Upstroke[] {
  const { gap } = s, top = Math.round(s.lines.at(-1)! + gap * 0.7), bottom = Math.min(height - 1, Math.round(s.lines.at(-1)! + gap * 5)), out: Upstroke[] = [];
  for (let x = Math.max(0, s.x0); x < Math.min(width, s.x1 + 2); x++) {
    let best = [0, 0];
    for (let y = top, from = top; y <= bottom + 1; y++) { if (y <= bottom && ink[y * width + x] > 0.3) continue; if (y - from > best[1] - best[0]) best = [from, y]; from = y + 1; }
    if (best[1] - best[0] < gap * 0.6) continue;
    const last = out.at(-1), stroke = { x, y0: best[0], y1: best[1], peak: 0 };
    // Added up across, since a thin stroke is often shared by two columns of pixels.
    for (let c = x - 2; c <= x + 3; c++) stroke.peak += ink[Math.round(best[0] + (best[1] - best[0]) * 0.3) * width + c] ?? 0;
    if (last && x - last.x <= 2) { if (stroke.y1 - stroke.y0 > last.y1 - last.y0) out[out.length - 1] = stroke; } else out.push(stroke);
  }
  return out;
}
/** How far below its staff stems end: the same everywhere in a picture, which tells them apart from letters. */
function stemFoot(staves: { s: Frame; strokes: Upstroke[]; notes: PicNote[] }[]): { foot: number; peak: number } | null {
  const ends = staves.flatMap(({ s, strokes, notes }) => strokes.filter(k => notes.some(n => Math.abs(middle(n.box) - k.x) < s.gap * 0.3)).map(k => ({ e: (k.y1 - s.lines.at(-1)!) / s.gap, peak: k.peak })));
  let best: typeof ends = [], foot = 0;
  for (const { e } of ends) { const same = ends.filter(x => Math.abs(x.e - e) < 0.12); if (same.length > best.length) { best = same; foot = e; } }
  return best.length ? { foot, peak: best.map(x => x.peak).sort((a, b) => a - b)[best.length >> 1] } : null;
}
interface Stem { x: number; /** in whole notes */ length: number }
/** Brackets with a number under the stems: so many notes in the time of fewer. */
function tuplets(ink: Ink, s: Frame, stems: number[], end: number): { x0: number; x1: number; share: number }[] {
  const { width, height } = ink, { gap } = s, out: { x0: number; x1: number; share: number }[] = [];
  /** A bracket turns up at its ends, right under a stem; the letters of the words below do not. */
  const tick = (x: number, y: number) => stems.some(f => Math.abs(f - x) < gap * 0.25) && [0.12, 0.2, 0.28].every(d => { for (let c = Math.max(0, x - 2); c <= Math.min(width - 1, x + 2); c++) if (ink.ink[Math.round(y - gap * d) * width + c] > 0.2) return true; return false; });
  for (let y = Math.round(end + gap * 0.4); y < Math.min(height - 1, end + gap * 1.6); y++) {
    const runs: { x0: number; x1: number }[] = [];
    for (let x = s.x0, from = x; x <= Math.min(width, s.x1 + 2); x++) { if (x < width && x < s.x1 + 2 && ink.ink[y * width + x] > 0.2) continue; if (x - from >= gap * 0.4) runs.push({ x0: from, x1: x }); from = x + 1; }
    runs.slice(1).forEach((b, i) => {
      const a = runs[i], room = b.x0 - a.x1, centre = (a.x1 + b.x0) / 2;
      if (room < gap * 0.35 || room > gap * 1.8 || Math.abs(centre - (a.x0 + b.x1) / 2) > gap * 0.4 || out.some(o => a.x0 < o.x1 && b.x1 > o.x0) || !tick(a.x0, y) || !tick(b.x1 - 1, y)) return;
      const digit = blobs(ink, { x: a.x1 + 1, y: Math.round(y - gap * 0.55), w: room - 2, h: Math.round(gap * 1.1) }, 0.2).filter(c => c.h > gap * 0.3 && c.h < gap * 0.9);
      if (digit.length !== 1) return;
      const r = recognise(ink, digit[0], digits!.filter(t => '35679'.includes(t.char)));
      if (r.score > 0.5) out.push({ x0: a.x0, x1: b.x1, share: { 3: 2 / 3, 5: 4 / 5, 6: 2 / 3, 7: 4 / 7, 9: 8 / 9 }[Number(r.char)]! });
    });
  }
  return out;
}
/** Note lengths from stems with their beams, flags and dots. */
function readRhythm(ink: Ink, s: Frame, strokes: Upstroke[], { foot, peak }: { foot: number; peak: number }): Stem[] {
  const { width } = ink, { gap } = s, end = Math.round(s.lines.at(-1)! + foot * gap), at = (x: number, y: number) => (x < 0 || x >= width ? 0 : ink.ink[y * width + x]);
  const own = strokes.filter(f => Math.abs(f.y1 - end) <= Math.max(2, gap * 0.13) && f.peak > peak * 0.6);
  const groups = tuplets(ink, s, own.map(f => f.x), end);
  return own.map(f => {
    /** Strokes of some thickness crossed on the way down at `x`. */
    const across = (x: number, thick: number, level = 0.25) => { let n = 0; for (let y = f.y0, from = y; y <= f.y1 + 1; y++) { if (y <= f.y1 && at(x, y) > level) continue; if (y - from >= thick) n++; from = y + 1; } return n; };
    // Beams run on to the next stem, flags do not.
    const beam = (side: number) => Math.min(...[0.25, 0.4, 0.55].map(d => across(f.x + side * Math.max(3, Math.round(gap * d)), Math.max(2, gap * 0.1))));
    // A dot stands clear of the stem; a flag grows out of it.
    const beside = blobs(ink, { x: f.x - 1, y: f.y0, w: gap * 0.8, h: f.y1 - f.y0 + 2 }, 0.12), dot = beside.some(b => b.x >= f.x + 2 && b.size > b.w * b.h * 0.6 && b.y >= f.y1 - gap * 0.95 && b.w <= gap * 0.42 && b.h <= gap * 0.42 && b.w >= gap * 0.08 && b.h >= gap * 0.08);
    let beams = Math.max(beam(-1), beam(1));
    const own = beside.find(b => b.x <= f.x && b.h > (f.y1 - f.y0) * 0.6);
    if (!beams && own && own.x + own.w - f.x > gap * 0.26) {
      const seen = Array.from({ length: Math.round(gap * 0.15) }, (_, i) => across(f.x + Math.round(gap * 0.18) + i, 1, 0.12)).filter(Boolean).sort((a, b) => a - b);
      beams = seen[(seen.length - 1) >> 1] ?? 1;
    }
    return { x: f.x, length: (f.y1 - f.y0 < gap * 1.25 ? 1 / 2 : 1 / 4 / 2 ** beams) * (dot ? 1.5 : 1) * (groups.find(t => f.x > t.x0 - gap * 0.3 && f.x < t.x1 + gap * 0.3)?.share ?? 1) };
  });
}

interface Label { x: number; number: number }
/** The bar numbers over a staff. */
function barLabels(ink: Ink, s: Frame, templates: Template[]): Label[] {
  const { gap } = s, out: Label[] = [];
  const found = blobs(ink, { x: s.x0 - gap * 0.2, y: s.lines[0] - gap * 1.7, w: s.x1 - s.x0, h: gap * 1.35 }, 0.17).filter(b => b.h > gap * 0.45 && b.h < gap && b.w < gap * 0.9).sort((a, b) => a.x - b.x);
  for (let i = 0; i < found.length;) {
    let j = i + 1; while (j < found.length && found[j].x - found[j - 1].x - found[j - 1].w < gap * 0.35) j++;
    const read = found.slice(i, j).map(b => recognise(ink, b, templates));
    if (read.length <= 3 && read.every(r => r.score > 0.6)) out.push({ x: found[i].x, number: Number(read.map(r => r.char).join('')) });
    i = j;
  }
  // Neighbours correct a number that was misread.
  for (let i = 1; i + 1 < out.length; i++) if (out[i + 1].number === out[i - 1].number + 2) out[i].number = out[i - 1].number + 1;
  return out;
}

/** The names of the strings in front of a staff, or none. */
function readTuning(ink: Ink, s: Frame, letters: Template[], signs: Template[]): string[] {
  const { gap } = s, names = s.lines.map(y => {
    const area = { x: s.x0 - gap * 3, y: y - gap * 0.5, w: gap * 3 - 3, h: gap };
    const letter = blobs(ink, area, 0.2).filter(b => b.h > gap * 0.45 && b.h < gap * 0.98 && b.w > gap * 0.3 && b.w < gap).sort((a, b) => a.x - b.x).map(b => ({ b, r: recognise(ink, b, letters) })).find(c => c.r.score > 0.55);
    if (!letter) return '';
    // The strokes of a sharp are so thin that they fall apart, so all of it counts as one.
    const from = letter.b.x + letter.b.w, rest = blobs(ink, { ...area, x: from, w: Math.min(gap * 1.1, s.x0 - 3 - from) }, 0.12).filter(b => b.size > 3);
    if (!rest.length) return letter.r.char;
    const x = Math.min(...rest.map(b => b.x)), top = Math.min(...rest.map(b => b.y)), box = { x, y: top, w: Math.max(...rest.map(b => b.x + b.w)) - x, h: Math.max(...rest.map(b => b.y + b.h)) - top };
    return box.h < gap * 0.4 ? letter.r.char : letter.r.char + recognise(ink, box, signs).char;
  });
  return names.every(Boolean) ? names : [];
}
/** Bends, slides and vibrato. */
function readMarks(ink: Ink, s: Frame, notes: PicNote[], others: Blob[]): void {
  const { gap } = s, top = s.lines[0], thin = blobs(ink, { x: s.x0, y: top - gap * 1.7, w: s.x1 - s.x0, h: s.lines.at(-1)! - top + gap * 2 }, 0.3);
  for (const n of notes) {
    const right = n.box.x + n.box.w, y = n.box.y + n.box.h / 2;
    // A bend is a thin line from beside or above the number to high over the staff; slurs stay low.
    if (thin.some(b => b.y < top - gap * 1.4 && b.h > gap * 0.8 && b.size < b.w * b.h * 0.5 + b.h * 3 && b.x < right + gap * 1.2 && b.x + b.w > n.box.x + n.box.w * 0.3 && b.x > n.box.x - gap * 0.2 && Math.abs(b.y + b.h - y) < gap * 0.95 + (n.row ? 0 : gap))) n.mark = 'b';
    const slide = others.find(b => b.x >= right && b.x < right + gap * 0.6 && Math.abs(b.y + b.h / 2 - y) < gap * 0.35 && b.h > gap * 0.25 && b.h < gap * 0.9 && b.w > gap * 0.3 && b.w < gap * 2.5 && b.size < b.w * b.h * 0.6);
    if (slide) {
      const half = (up: boolean) => { let v = 0; for (let y = slide.y; y < slide.y + slide.h; y++) for (let x = slide.x; x < slide.x + slide.w; x++) if (((x - slide.x) / slide.w < 0.5) === ((y - slide.y) / slide.h > 0.5) === up) v += ink.ink[y * ink.width + x]; return v; };
      const up = half(true), down = half(false);
      if (Math.max(up, down) > Math.min(up, down) * 2.5) n.mark = up > down ? '/' : '\\';
    }
  }
  // Vibrato is a flat zigzag above the staff, over the note it belongs to.
  for (const b of blobs(ink, { x: s.x0, y: top - gap * 4.2, w: s.x1 - s.x0, h: gap * 3.6 }, 0.25)) {
    if (b.w < gap * 1.5 || b.h < gap * 0.15 || b.h > gap * 0.7 || b.w < b.h * 4) continue;
    let turns = 0, last = 0, way = 0;
    for (let x = b.x; x < b.x + b.w; x++) { let v = 0, m = 0; for (let y = b.y; y < b.y + b.h; y++) { m += ink.ink[y * ink.width + x]; v += y * ink.ink[y * ink.width + x]; } const c = v / (m || 1), d = Math.sign(Math.round((c - last) * 4)); if (d && d !== way) { turns++; way = d; } last = c; }
    if (turns < b.w / gap * 2) continue;
    const over = notes.filter(n => !n.held && n.box.x + n.box.w / 2 > b.x - gap * 0.8 && n.box.x < b.x + gap * 1.2).sort((a, c) => Math.abs(a.box.x - b.x) - Math.abs(c.box.x - b.x));
    for (const n of over) if (Math.abs(n.box.x - over[0].box.x) < gap * 0.3 && !n.mark) n.mark = '~';
  }
}

let digits: Template[] | undefined, all: Template[] | undefined, letters: Template[] | undefined, signs: Template[] | undefined;
/** The distance between strings that everything is brought to: enough for thin strokes to survive. */
const WORKING_GAP = 27;
export type Picture = HTMLImageElement | ImageBitmap | HTMLCanvasElement;
export function pixelsOf(picture: Picture, scale: number): Pixels {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })!;
  canvas.width = Math.round(picture.width * scale); canvas.height = Math.round(picture.height * scale);
  g.imageSmoothingQuality = 'high'; g.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return g.getImageData(0, 0, canvas.width, canvas.height);
}
/** How much larger the picture should be to read it well. */
const scaleFor = (picture: Picture, pixels: Pixels): number => {
  const gaps = findStaves(longLines(toInk(pixels))).map(s => s.gap).sort((a, b) => a - b), gap = gaps[gaps.length >> 1] ?? WORKING_GAP;
  const wanted = gap > WORKING_GAP * 0.9 && gap < WORKING_GAP * 1.6 ? 1 : WORKING_GAP / gap;
  return Math.min(wanted, Math.sqrt(60e6 / (picture.width * picture.height)));
};
export const bestScale = (picture: Picture): number => scaleFor(picture, pixelsOf(picture, 1));
/** All positions in the result are in pixels of the picture times `scale`. */
export function readPicture(picture: Picture): Reading & { scale: number } {
  const first = pixelsOf(picture, 1), scale = scaleFor(picture, first);
  return { ...readPixels(scale === 1 ? first : pixelsOf(picture, scale)), scale };
}
function readPixels(pixels: Pixels): Reading {
  digits ??= drawTemplates('0123456789'); all ??= drawTemplates('0123456789X'); letters ??= drawTemplates('ABCDEFG'); signs ??= drawTemplates('#b');
  const raw = toInk(pixels), staves = findStaves(longLines(raw)).map(s => trimEnds(raw, s)), uprights = staves.map(s => barLines(raw, s)), ink = erase(raw, staves, uprights);
  let meter = 1;
  const found = staves.map(s => ({ s, strokes: upstrokes(raw, s), notes: readStrings(ink, s, all!) })), foot = stemFoot(found);
  const out = staves.map((s, k): PicStaff => {
    const { gap } = s, top = s.lines[0], bottom = s.lines.at(-1)!;
    const marks = blobs(ink, { x: s.x0 - 2, y: top - gap * 0.7, w: s.x1 - s.x0 + 4, h: bottom - top + gap * 1.4 }, 0.5);
    const { notes, strokes } = found[k];
    const inNote = (b: Blob) => notes.some(n => b.x < n.box.x + n.box.w && b.x + b.w > n.box.x && b.y < n.box.y + n.box.h && b.y + b.h > n.box.y);
    const others = marks.filter(b => !inNote(b)), dots = others.filter(b => b.w > gap * 0.15 && b.w < gap * 0.5 && b.h > gap * 0.15 && Math.abs(b.w - b.h) <= Math.max(1.5, gap * 0.1));
    const stems = foot === null ? [] : readRhythm(raw, s, strokes, foot);
    readMarks(ink, s, notes, others);
    // Lines close together are one double line.
    const edges: { x0: number; x1: number; thick: boolean }[] = [];
    for (const u of uprights[k]) { if (u.over) continue; const last = edges.at(-1), thick = u.w > gap * 0.25; if (last && u.x - last.x1 < gap * 0.9) { last.x1 = u.x + u.w; last.thick ||= thick; } else edges.push({ x0: u.x, x1: u.x + u.w, thick }); }
    if (!edges.length || edges[0].x0 - s.x0 > gap * 2) edges.unshift({ x0: s.x0, x1: s.x0, thick: false });
    if (s.x1 - edges.at(-1)!.x1 > gap * 2) edges.push({ x0: s.x1, x1: s.x1, thick: false });
    // A numbered bar whose bar line cannot be seen, behind a cursor or a floating button.
    const labels = barLabels(raw, s, digits!), offsets = labels.flatMap(l => edges.filter(e => Math.abs(l.x - e.x1) < gap).map(e => l.x - e.x1)).sort((a, b) => a - b), offset = offsets[offsets.length >> 1] ?? 0;
    labels.forEach((l, i) => {
      const x = Math.round(l.x - offset), near = edges.some(e => x > e.x0 - gap && x < e.x1 + gap), next = labels[i + 1]?.number === l.number + 1, before = labels[i - 1]?.number === l.number - 1;
      if (!near && (next || before)) { edges.push({ x0: x, x1: x, thick: false }); edges.sort((a, b) => a.x0 - b.x0); }
    });
    // One number is missing between two bars: it is hidden, and so is the line beside it.
    const at = (l: Label) => edges.findIndex(e => Math.abs(l.x - offset - e.x1) < gap * 0.9);
    const hidden = labels.slice(1).flatMap((l, i) => { const a = at(labels[i]), b = at(l); return l.number === labels[i].number + 2 && a >= 0 && b === a + 1 ? [Math.round((edges[a].x1 + edges[b].x0) / 2)] : []; });
    for (const x of hidden) edges.push({ x0: x, x1: x, thick: false });
    edges.sort((a, b) => a.x0 - b.x0);
    const bars = edges.slice(1).map((right, i): PicBar => {
      const left = edges[i], x0 = left.x1, x1 = right.x0, inside = (x: number) => x > x0 - 1 && x < x1 + 1, columns: Beat[] = [];
      const add = (x: number): Beat => { let c = columns.find(c => Math.abs(c.x - x) < gap * 0.6); if (!c) columns.push(c = { x, at: 0, length: 0, rest: false, notes: [] }); return c; };
      for (const st of stems) if (inside(st.x)) { const c = add(st.x); c.x = st.x; c.length = st.length; }
      for (const n of notes) if (inside(middle(n.box))) add(middle(n.box)).notes.push(n);
      // A rest stands in the middle of the staff, clear of any beat.
      for (const b of others) if (inside(middle(b)) && !others.some(o => o !== b && o.size > 3 && Math.abs(middle(o) - middle(b)) < gap * 0.8) && Math.abs(b.y + b.h / 2 - (top + bottom) / 2) < gap * 1.3 && b.w > gap * 0.3 && b.w < gap * 1.2 && b.h > gap * 0.25 && b.h < gap * 3.2 && !dots.includes(b) && !columns.some(c => Math.abs(c.x - middle(b)) < gap * 0.8) && b.size > b.w * b.h * 0.2 && (b.h > gap * 0.9 || (b.w > gap * 0.7 && b.size > b.w * b.h * 0.8))) Object.assign(add(middle(b)), { rest: true, might: b.h <= gap * 0.9 ? [1 / 2, 1] : b.h < gap * 1.5 ? [1 / 8] : [1 / 4, 1 / 16] });
      // Nothing starts in a bar without any note: such strokes are letters.
      if (!columns.some(c => c.notes.length)) columns.length = 0;
      const covered = hidden.includes(x0) || hidden.includes(x1) || s.lines.some(y => { let n = 0; for (let x = x0; x < x1; x++) if (Math.max(raw.ink[Math.floor(y) * raw.width + x], raw.ink[Math.ceil(y) * raw.width + x]) > 0.1) n++; return n < (x1 - x0) * 0.25; });
      const tied = (x: number) => others.some(b => b.w > gap * 0.7 && b.h < gap * 0.8 && Math.abs(b.x + b.w - x) < gap * 0.8);
      const unread = columns.some(c => !c.notes.length && !c.rest && !tied(c.x)) || others.some(b => inside(middle(b)) && b.h > gap * 0.5 && b.h < gap * 0.95 && b.w > gap * 0.12 && b.w < gap * 1.8 && b.size > b.w * b.h * 0.35 && s.lines.some(y => Math.abs(b.y + b.h / 2 - y) < gap * 0.2) && !columns.some(c => c.rest && Math.abs(c.x - middle(b)) < gap) && !notes.some(n => n.box.x >= b.x + b.w && n.box.x - b.x - b.w < gap * 0.4 && Math.abs(n.box.y + n.box.h / 2 - b.y - b.h / 2) < gap * 0.3)); // the diamond of a harmonic
      // The time signature: two large numbers, one above the other.
      const big = others.filter(b => inside(middle(b)) && b.h > gap * 1.5 && b.h < gap * 2.9 && b.w > gap * 0.4 && b.w < gap * 2.2 && b.x < (columns[0]?.x ?? x1)).sort((a, b) => a.y - b.y || a.x - b.x);
      const half = (upper: boolean) => Number(big.filter(b => (b.y + b.h / 2 < (top + bottom) / 2) === upper).sort((a, b) => a.x - b.x).map(b => { const c = recognise(ink, b, digits!); return c.score > 0.55 ? c.char : '?'; }).join('') || NaN);
      if (big.length >= 2 && [2, 4, 8, 16].includes(half(false)) && half(true) > 0) meter = half(true) / half(false);
      const bracketed = (() => { for (let y = Math.max(0, Math.round(top - gap * 5)); y < top - gap * 1.7; y++) { let n = 0; for (let x = x0 + 2; x < x1 - gap; x++) if (Math.max(raw.ink[y * raw.width + x], raw.ink[(y + 1) * raw.width + x]) > 0.2) n++; if (n > (x1 - gap - x0 - 2) * 0.95) return true; } return false; })();
      const pair = (from: number, to: number) => { const near = dots.filter(d => middle(d) > from && middle(d) < to); return near.some((d, i) => near.some((e, j) => j > i && Math.abs(middle(d) - middle(e)) < gap * 0.15 && Math.abs(d.y - e.y) > gap * 0.8)); };
      columns.sort((a, b) => a.x - b.x);
      return { unread, covered, x0, x1, number: labels.find(l => Math.abs(l.x - offset - x0) < gap * 0.9)?.number ?? null, beats: columns, opens: left.thick && pair(x0, x0 + gap), closes: right.thick && pair(x1 - gap * 1.2, x1), ending: bracketed, meter, counted: true };
    });
    return { ...s, bars, tuning: readTuning(raw, s, letters!, signs!), stems: stems.some(st => notes.some(n => Math.abs(middle(n.box) - st.x) < gap * 0.3)) };
  });
  // A new time signature may be for a single bar, without a sign where the old one returns.
  let now = 1, was: number | null = null, sign = 1;
  for (const b of out.flatMap(s => s.bars)) {
    if (b.meter !== sign) { was = now; now = sign = b.meter; }
    const lengths = b.beats.map(q => q.length), attempt = (m: number) => { b.beats.forEach((q, i) => { q.length = lengths[i]; }); b.meter = m; count(b, m); return b.counted; };
    if (attempt(now) || was === null || !b.beats.every(q => q.length && (q.might || lengths[b.beats.indexOf(q)]))) continue;
    if (attempt(was)) { now = was; was = null; } else attempt(now);
  }
  settleNumbers(out);
  return { width: raw.width, height: raw.height, staves: out, foot: foot?.foot ?? 0.6 };
}

/** Bars count up by one, so the numbers that agree correct the ones that were misread. */
function settleNumbers(staves: PicStaff[]): void {
  const bars = staves.flatMap(s => s.bars), votes = new Map<number, number>();
  bars.forEach((b, i) => { if (b.number !== null) votes.set(b.number - i, (votes.get(b.number - i) ?? 0) + 1); });
  const [first, n] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  if (n >= 2 && n > bars.length * 0.5) bars.forEach((b, i) => { b.number = first + i; });
}

/** Works out when each beat falls. */
function count(bar: PicBar, meter: number): void {
  const { beats } = bar, known = beats.reduce((a, b) => a + b.length, 0), open = beats.filter(b => !b.length), left = meter - known;
  if (!beats.length) return;
  if (open.length && left > 1e-6) {
    if (open.length === 1) open[0].length = left;
    // Several rests: the lengths their shapes allow that fill the bar.
    else if (open.length < 7 && open.every(b => b.might)) {
      const fill = (i: number, rest: number): number[] | null => { if (i === open.length) return Math.abs(rest) < 1e-6 ? [] : null; for (const l of open[i].might!) { const more = fill(i + 1, rest - l); if (more) return [l, ...more]; } return null; };
      fill(0, left)?.forEach((l, i) => { open[i].length = l; });
    }
  }
  // One dot too few, and only one note it can belong to.
  const lacking = beats.filter(b => b.length > 0 && Math.abs(b.length / 2 - left) < 1e-6);
  if (!open.length && lacking.length === 1) lacking[0].length *= 1.5;
  const total = beats.reduce((a, b) => a + b.length, 0);
  bar.counted = Math.abs(total - meter) < 1e-6 && beats.every(b => b.length > 0);
  let at = 0;
  if (bar.counted) for (const b of beats) { b.at = at; at += b.length; }
  else {
    const first = beats[0].x, room = (bar.x1 - first) || 1, start = first - bar.x0 > room * 0.3 ? 1 : 0;
    const place = (b: Beat, grid: number) => Math.min(meter - 1 / grid, Math.round((b.x - (start ? bar.x0 : first)) / (start ? bar.x1 - bar.x0 : room) * grid * meter) / grid);
    // Fine enough that no two land on the same spot.
    const grid = [16, 32, 64].find(g => new Set(beats.map(b => place(b, g))).size === beats.length) ?? 64;
    for (const b of beats) b.at = place(b, grid);
    beats.forEach((b, i) => { b.length = (beats[i + 1]?.at ?? meter) - b.at; });
  }
}

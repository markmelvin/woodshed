/** Turns what was read from one or more pictures into a text tab, played straight through, and lines of lyrics. */
import type { LyricLine } from '../lyrics';
import type { Beat, PicBar, Reading } from './read';
import type { Word } from './words';

/** One picture: what was read, the words under each staff and the titles above. */
export interface Page { reading: Reading; words: Word[][]; titles: Word[][] }
interface PageBar { bar: PicBar; words: { at: number; text: string }[]; title: string; first: boolean }
export interface Assembled { text: string; lyrics: LyricLine[]; bars: number; notes: number; /** some bars are played more than once */ repeats: boolean; /** things worth a look */ doubts: string[] }

const NAMES: Record<number, string[]> = { 4: ['G', 'D', 'A', 'E'], 5: ['G', 'D', 'A', 'E', 'B'], 6: ['e', 'B', 'G', 'D', 'A', 'E'], 7: ['e', 'B', 'G', 'D', 'A', 'E', 'B'], 8: ['e', 'B', 'G', 'D', 'A', 'E', 'B', 'F#'] };
const TITLE = /\b(?:(?:pre|post)-?\s?)?(?:chorus|verse|intro|bridge|solo|outro|interlude|breakdown|break|hook|refrain|ending|coda|riff|instrumental)\b(?:\s+\d{1,2}\b)?/i;
/** Where in a bar something at `x` falls, 0…1. */
function within(bar: PicBar, x: number): number {
  const known = bar.beats.map(b => ({ x: b.x, at: b.at / bar.meter }));
  const first = known[0] ?? { x: bar.x0 + (bar.x1 - bar.x0) * 0.06, at: 0 }, points = [{ x: Math.min(bar.x0, first.x - 1), at: 0 }, ...(known.length ? known : [first]), { x: Math.max(bar.x1, first.x + 1), at: 1 }];
  const i = Math.max(1, points.findIndex(p => p.x >= x)), a = points[i - 1], b = points[i];
  return Math.min(0.999, Math.max(0, a.at + (b.at - a.at) * Math.min(1, Math.max(0, (x - a.x) / (b.x - a.x)))));
}

function barsOf({ reading, words, titles }: Page, rows: number): PageBar[] {
  return reading.staves.flatMap((s, k) => {
    if (s.lines.length !== rows) return [];
    const out = s.bars.map((bar, i): PageBar => ({ bar, words: [], title: '', first: i === 0 }));
    const at = (x: number) => out.findLast(b => x >= b.bar.x0) ?? out[0];
    for (const w of words[k] ?? []) { const x = w.x0 + Math.min((w.x1 - w.x0) / 2, s.gap * 0.6), b = at(x); b?.words.push({ at: within(b.bar, x), text: w.text }); }
    // Titles stand over the start of their bar.
    let rest = titles[k] ?? [];
    while (rest.length) {
      const line = rest.map(w => w.text).join(' '), m = TITLE.exec(line);
      if (!m) break;
      const start = line.slice(0, m.index).split(' ').length - 1, used = m[0].split(' ').length, near = out.filter(b => b.bar.x0 < rest[start].x0 + s.gap * 1.5).at(-1) ?? out[0];
      if (near) near.title = m[0].replace(/^./, c => c.toUpperCase());
      rest = rest.slice(start + used);
    }
    return out;
  });
}

/** Repeats written out. */
export function playingOrder(bars: { opens: boolean; closes: boolean; ending: boolean }[]): number[] {
  const out: number[] = [];
  let start = 0;
  bars.forEach((b, i) => {
    if (b.opens) start = i;
    out.push(i);
    if (!b.closes) return;
    const ending = bars.findIndex((x, k) => k >= start && k <= i && x.ending), again = b.ending && ending >= 0 ? ending : i + 1;
    // The last bracket has no repeat sign, so whatever closes is followed by another pass.
    for (let k = start; k < again; k++) out.push(k);
    if (!bars[i + 1]?.ending) start = i + 1;
  });
  return out;
}

/** Lines of words out of a stream of syllables. */
export function lyricLines(words: { at: number; text: string }[]): LyricLine[] {
  const joined: { at: number; end: number; text: string }[] = [];
  let glue = false;
  for (const w of words) {
    if (/^-+$/.test(w.text)) { glue = joined.length > 0; continue; }
    const text = w.text.replace(/^-|-$/g, ''), last = joined.at(-1);
    if (last && (glue || w.text.startsWith('-')) && w.at - last.end < 4) { last.text += text === '0' ? 'o' : text; last.end = w.at; }
    else joined.push({ at: w.at, end: w.at, text: text === '0' ? 'o' : text });
    glue = w.text.endsWith('-');
  }
  const gaps = joined.slice(1).map((w, i) => w.at - joined[i].end).sort((a, b) => a - b), usual = gaps[gaps.length >> 1] ?? 0.25, out: LyricLine[] = [];
  joined.forEach((w, i) => {
    const gap = i ? w.at - joined[i - 1].end : Infinity, capital = /^\p{Lu}/u.test(w.text), self = /^I(?:'\p{Ll}+)?$/u.test(w.text);
    // A new line begins with a capital after a breath, or after a long silence.
    if (gap > 1.5 || (capital && gap > usual * (self ? 1.8 : 1.15))) out.push({ t: null, text: w.text, bar: w.at });
    else out.at(-1)!.text += ` ${w.text}`;
  });
  return out;
}

/** Pictures are put in order by their bar numbers; without any, they stay as they came. */
export const firstBar = (p: Page): number => p.reading.staves.flatMap(s => s.bars).find(b => b.number !== null)?.number ?? 0;

export function assemble(pages: Page[]): Assembled {
  const doubts: string[] = [];
  const staves = pages.flatMap(p => p.reading.staves), size = (n: number) => staves.filter(s => s.lines.length === n).reduce((a, s) => a + 1 + s.bars.reduce((c, b) => c + b.beats.length, 0), 0);
  const rows = staves.map(s => s.lines.length).sort((a, b) => size(b) - size(a))[0];
  const other = staves.filter(s => s.lines.length !== rows && s.bars.some(b => b.beats.length)), left = other.map(s => [s.bars[0].number, s.bars.at(-1)!.number]).filter(b => b.every(n => n !== null)).map(([a, b]) => (a === b ? a : `${a} to ${b}`));
  if (other.length) doubts.push(`Only the lines with ${rows} strings were used${left.length ? `, so bars ${left.join(', ')} were left out` : ''}. If they are another instrument, bring it in separately.`);
  const all: PageBar[] = [];
  for (const b of [...pages].sort((a, b) => firstBar(a) - firstBar(b)).flatMap(p => barsOf(p, rows))) {
    // Pictures may overlap: keep the copy that can be seen best.
    const n = b.bar.number, same = n === null ? -1 : all.findIndex(x => x.bar.number === n), last = all.findLast(x => x.bar.number !== null)?.bar.number ?? null;
    if (same >= 0) { if (all[same].bar.covered && !b.bar.covered) all[same] = b; continue; }
    if (n !== null && last !== null && n > last + 1) doubts.push(n === last + 2 ? `Bar ${last + 1} is missing.` : `Bars ${last + 1} to ${n - 1} are missing.`);
    all.push(b);
  }
  if (!all.length) return { text: '', lyrics: [], bars: 0, notes: 0, repeats: false, doubts };
  const names = staves.find(s => s.tuning.length === rows)?.tuning ?? NAMES[rows];
  const label = (b: PicBar, i: number) => b.number ?? i + 1, list = (v: number[]) => v.length > 8 ? `${v.slice(0, 8).join(', ')} and ${v.length - 8} more` : v.join(', ');
  const doubt = (one: string, many: string, test: (b: PicBar) => boolean) => { const v = all.flatMap(({ bar }, i) => (test(bar) ? [label(bar, i)] : [])); if (v.length) doubts.push(v.length === 1 ? `Bar ${v[0]} ${one}` : `Bars ${list(v)} ${many}`); };
  doubt('is partly hidden in the picture.', 'are partly hidden in the picture.', b => b.covered);
  doubt('has notes that were hard to read.', 'have notes that were hard to read.', b => b.beats.some(q => q.notes.some(n => !n.sure)));
  doubt('may be missing a note.', 'may be missing notes.', b => b.unread && !b.covered);
  doubt('has a rhythm that did not add up, so its notes are placed by eye.', 'have a rhythm that did not add up, so their notes are placed by eye.', b => !b.counted);

  const order = playingOrder(all.map(b => b.bar)), wide = names.some(n => n.length > 1);
  // Enough columns for the shortest note, and for a dash between two numbers on a string: "170" could be anything.
  const fits = (bar: PicBar, cols: number) => bar.beats.every((b, i) => { const c = b.at * cols, next = bar.beats[i + 1], need = Math.max(0, ...b.notes.map(n => n.fret.length + (n.held ? 1 : 0) + (next?.notes.some(m => m.row === n.row) ? 1 : 0))); return Math.abs(c - Math.round(c)) < 0.01 && (!next || !need || Math.round((next.at - b.at) * cols) >= need + (next.notes.some(n => n.held) ? 1 : 0)); });
  const cell = (bar: PicBar): string[] => {
    const cols = [16, 32, 48, 64, 96, 128, 192].find(c => fits(bar, c)) ?? 192, width = Math.max(4, Math.round(bar.meter * cols)), lines = Array.from({ length: rows }, () => Array<string>(width + 1).fill('-'));
    bar.beats.forEach((b: Beat, i) => {
      const col = Math.round(b.at * cols) + 1, end = bar.beats[i + 1] ? Math.round(bar.beats[i + 1].at * cols) : width;
      for (const n of b.notes) {
        const line = lines[n.row]; if (!line) continue;
        [...n.fret].forEach((c, k) => { if (col + k <= width) line[col + k] = c; });
        let next = col + n.fret.length;
        if (n.held && next <= width) { line[col - 1] = '('; line[next++] = ')'; }
        if (n.mark && next <= end) line[next] = n.mark;
      }
    });
    return lines.map(l => l.join(''));
  };
  const out: string[] = [];
  let line: string[][] = [];
  const flush = () => { if (!line.length) return; for (let r = 0; r < rows; r++) out.push(`${wide ? names[r].padEnd(2) : names[r]}|${line.map(b => b[r]).join('|')}|`); out.push(''); line = []; };
  order.forEach((k, i) => {
    const { title, bar } = all[k];
    if (title || line.length === 4) flush();
    if (title) out.push(`[${title}]`);
    line.push(cell(bar));
    if (i === order.length - 1) flush();
  });
  const lyrics = lyricLines(order.flatMap((k, i) => all[k].words.map(w => ({ at: i + w.at, text: w.text }))));
  return { text: out.join('\n').trim(), lyrics, bars: order.length, repeats: order.length > all.length, notes: order.reduce((a, k) => a + all[k].bar.beats.reduce((s, b) => s + b.notes.length, 0), 0), doubts };
}

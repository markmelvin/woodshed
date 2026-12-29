/** Turns a text tab, unrolled into playing order, into one straight line measured in bars. */
import type { Step } from './repeats';
import type { System, TextBlock } from './textparse';

/** `row` 0 is the top string. */
interface Mark { col: number; row: number; text: string }
/** Columns `from`…`to` hold one bar, starting `at` bars into its line and lasting `len`. */
export interface Bar { from: number; to: number; at: number; len: number; closed: boolean }
interface Staff { start: number; width: number; names: string[]; notes: Mark[]; marks: Mark[]; bars: Bar[]; len: number }

/** `at` = position in bars; `s` = position in lines as played, which is what sync points are saved in. */
export interface LineNote { at: number; s: number; row: number; rows: number; text: string; /** in brackets after the same note: still ringing, not played again */ held?: boolean; /** where it is written: the step of the playing order, and the column */ step: number; col: number }
export interface LineSection { from: number; to: number; name: string }

/** Most of the dashes before a bar's first note are just layout, so that note counts as landing on the bar line. */
const MAX_LEAD = 3;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** The note itself, without brackets. */
export const digits = (text: string) => text.replace(/[()<>]/g, '');

export function readStaff(b: System): Staff {
  const { start, width } = b, notes: Mark[] = [], marks: Mark[] = [];
  b.staff.forEach((line, row) => {
    for (const m of line.slice(start).matchAll(/\d+|[xX]/g)) {
      const frets = /^\d\d$/.test(m[0]) && Number(m[0]) <= 29 || m[0].length === 1 ? [m[0]] : m[0].match(/[12]\d(?=(?:\d\d)*$)|\d/g)!;
      let col = start + m.index;
      for (const fret of frets) {
        const open = line[col - 1], close = line[col + fret.length];
        notes.push({ col, row, text: open === '(' && close === ')' ? `(${fret})` : open === '<' && close === '>' ? `<${fret}>` : fret });
        col += fret.length;
      }
    }
    for (const m of line.slice(start).matchAll(/[hpbrstv/\\~^]+/gi)) {
      const col = start + m.index, end = col + m[0].length;
      const before = notes.findLast(n => n.row === row && n.col < col), after = notes.find(n => n.row === row && n.col >= end);
      // "12b13": sit midway between the numbers, which are drawn wider than they were typed.
      const joins = before && after && before.col + before.text.length === col && after.col === end;
      marks.push({ col: joins ? (before.col + after.col) / 2 : col, row, text: m[0].slice(0, 2) });
    }
  });
  const bars: Bar[] = [];
  let from = start;
  for (let col = start; col <= width; col++) {
    const line = col < width && b.staff.filter(l => l[col] === '|').length * 2 >= b.staff.length;
    if (!line && col < width) continue;
    if (col - from >= 2) bars.push({ from, to: col, at: 0, len: 1, closed: line });
    from = col + 1;
  }
  return { start, width, names: b.lines.map(l => /^\s*([A-Ga-g][#b♯♭]?)/.exec(l)?.[1] ?? ''), notes: notes.sort((a, b) => a.col - b.col || a.row - b.row), marks, bars, len: 0 };
}

export class TabLine {
  /** Sorted by position. */
  readonly notes: LineNote[] = [];
  readonly marks: LineNote[] = [];
  /** Where each bar starts. */
  readonly bars: number[] = [];
  readonly sections: LineSection[] = [];
  readonly total: number;
  readonly rows: number;
  /** String names, top first. */
  readonly names: string[];
  private readonly staves: Staff[];
  private readonly starts: number[] = [];
  private readonly lead: number;

  /** @param titles section titles by the system they precede; @param replayed title of each replay */
  constructor(blocks: TextBlock[], private readonly steps: Step[], titles: Map<number, string>, replayed: string[]) {
    this.staves = blocks.filter(b => b.kind === 'system').map(readStaff);
    const widths = this.staves.flatMap(s => s.bars.filter(b => b.closed).map(b => b.to - b.from));
    const usual = median(widths.length ? widths : this.staves.map(s => s.width - s.start));
    const leads = this.staves.flatMap(s => s.bars.flatMap(b => { const n = s.notes.find(n => n.col >= b.from && n.col < b.to); return n ? [n.col - b.from] : []; }));
    this.lead = Math.min(MAX_LEAD, ...leads);
    for (const s of this.staves) for (const b of s.bars) {
      // Without a closing bar line all there is to go on is how much was written.
      b.at = s.len; b.len = b.closed ? 1 : Math.max(0.05, (b.to - b.from) / usual); s.len += b.len;
    }
    let at = 0;
    steps.forEach((step, i) => {
      const staff = this.staves[step.system];
      this.starts.push(at);
      for (const b of staff.bars) this.bars.push(at + b.at);
      const place = (m: Mark): LineNote => ({ at: at + this.barAt(staff, m.col), s: i + (m.col - staff.start) / (staff.width - staff.start), row: m.row, rows: staff.names.length, text: m.text, step: i, col: m.col });
      this.notes.push(...staff.notes.map(place));
      this.marks.push(...staff.marks.map(place));
      const before = steps[i - 1], title = titles.get(step.system);
      const name = step.via >= 0 && (step.via !== before?.via || title !== undefined) ? replayed[step.via] : step.via < 0 ? title : undefined;
      if (name !== undefined || i === 0 || (before.via >= 0 && step.via < 0)) this.sections.push({ from: at, to: at, name: name ?? '' });
      at += staff.len;
      this.sections.at(-1)!.to = at;
    });
    const ringing = new Map<number, string>();
    for (const n of this.notes) { if (n.text.startsWith('(') && ringing.get(n.row) === digits(n.text)) n.held = true; ringing.set(n.row, digits(n.text)); }
    this.marks.sort((a, b) => a.at - b.at);
    this.total = at;
    this.rows = Math.max(...this.staves.map(s => s.names.length));
    this.names = this.staves.find(s => s.names.length === this.rows)!.names;
  }

  /** First column that sounds in a bar, and the bar's playing width in columns. */
  private span(b: Bar): [number, number] { const lead = Math.min(this.lead, b.to - b.from - 1); return [b.from + lead, b.to - b.from - lead]; }
  private barAt(staff: Staff, col: number): number {
    const b = staff.bars.findLast(b => col >= b.from) ?? staff.bars[0], [first, cols] = this.span(b);
    return b.at + b.len * Math.min(1, Math.max(0, (col - first) / cols));
  }
  /** Lines as played → bars. Never decreases, but is flat across bar lines and their padding. */
  toBars(s: number): number {
    if (s < 0) return s;
    if (s >= this.steps.length) return this.total + s - this.steps.length;
    const i = Math.floor(s), staff = this.staves[this.steps[i].system];
    return this.starts[i] + this.barAt(staff, staff.start + (s - i) * (staff.width - staff.start));
  }
  /** Bars → lines as played. On a bar line, the start of the later bar. */
  toLines(at: number): number {
    if (at < 0) return at;
    if (at >= this.total) return this.steps.length + at - this.total;
    const i = this.starts.findLastIndex(x => x <= at + 1e-9), staff = this.staves[this.steps[i].system], in_ = at - this.starts[i];
    const b = staff.bars.findLast(b => b.at <= in_ + 1e-9)!, [first, cols] = this.span(b);
    return i + (first + Math.max(0, in_ - b.at) / b.len * cols - staff.start) / (staff.width - staff.start);
  }
  system(step: number): number { return this.steps[step].system; }
  /** How many times the line at a step is played altogether. */
  passes(step: number): number { return this.steps.filter(s => s.system === this.steps[step].system).length; }
  rowsAt(step: number): number { return this.staves[this.steps[step].system].names.length; }
  /** Where a column of the text falls, in bars. */
  position(step: number, col: number): number { return this.starts[step] + this.barAt(this.staves[this.steps[step].system], col); }
  /** The column of the text nearest to a position in bars, never on a bar line. */
  spot(at: number): { step: number; col: number } {
    const s = Math.min(this.steps.length - 1e-6, Math.max(0, this.toLines(at))), step = Math.floor(s), staff = this.staves[this.steps[step].system];
    const col = Math.round(staff.start + (s - step) * (staff.width - staff.start)), bar = staff.bars.findLast(b => col >= b.from) ?? staff.bars[0];
    return { step, col: Math.min(bar.to - 1, Math.max(bar.from, col)) };
  }
  /** The next column to the right (1) or left (−1), passing over bar lines and on to the next line. */
  beside(step: number, col: number, by: number): { step: number; col: number } {
    const inside = (st: number, c: number) => this.staves[this.steps[st].system].bars.some(b => c >= b.from && c < b.to);
    for (let c = col + by; c >= 0 && c < this.staves[this.steps[step].system].width; c += by) if (inside(step, c)) return { step, col: c };
    const next = step + by;
    if (next < 0 || next >= this.steps.length) return { step, col };
    const bars = this.staves[this.steps[next].system].bars;
    return { step: next, col: by > 0 ? bars[0].from : bars.at(-1)!.to - 1 };
  }
  /** One text column at `s`, in lines. */
  column(s: number): number { const staff = this.staves[this.steps[Math.min(this.steps.length - 1, Math.max(0, Math.floor(s)))].system]; return 1 / (staff.width - staff.start); }
  /** Moves a click in the text onto the note it was meant for, if it is right next to one. */
  snap(s: number): number {
    const reach = this.column(s) * 1.3, i = Math.floor(s);
    const near = this.notes.filter(n => Math.floor(n.s) === i && Math.abs(n.s - s) <= reach);
    return near.length ? near.reduce((a, b) => Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a).s : s;
  }
  /** Index of the first note at or after a position. */
  indexAt(at: number, list: readonly { at: number }[] = this.notes): number {
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].at < at) lo = mid + 1; else hi = mid; }
    return lo;
  }
  /** The usual distance between one note and the next, in bars; used to judge how much room the numbers need. */
  readonly spacing = (() => {
    let gap: number | undefined;
    return () => {
      if (gap === undefined) {
        const gaps = this.notes.slice(1).map((n, i) => n.at - this.notes[i].at).filter(g => g > 0.004).sort((a, b) => a - b);
        gap = gaps[gaps.length >> 2] ?? 0.25;
      }
      return gap;
    };
  })();
}

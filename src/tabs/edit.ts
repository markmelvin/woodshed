/** Changes to a text tab, made in the text itself, so that what is played, shown, saved and shared stays one thing. */
import type { Pin } from '../timeline';
import { digits, readStaff, type Bar } from './line';
import { playSteps, type Repeat, type Replay } from './repeats';
import { parseTextTab, tabLines, type System } from './textparse';

export interface TabText { text: string; repeats: Repeat[]; replays: Replay[] }
/** One cell of the tab: `col` is a column of the text. */
export interface Cell { system: number; row: number; col: number }
/** Columns `from`…`to` of the line became `len` columns. */
interface Shift { from: number; to: number; len: number }
export interface Edited { tab: TabText; shifts: Shift[]; /** where the cell that was changed is now */ col: number }

const NO_ROOM = 'There is no room for that in this bar. Add an empty bar next to it instead.';
const isDigit = (c: string | undefined) => c !== undefined && /\d/.test(c);
const dashes = (n: number) => '-'.repeat(Math.max(0, n));
export const systems = (text: string): System[] => parseTextTab(text).filter(b => b.kind === 'system');

/** The strings of one line of tab, all made equally long, being changed together. */
class Staff {
  readonly rows: string[];
  readonly shifts: Shift[] = [];
  constructor(private readonly tab: TabText, private readonly index: number) {
    const s = this.system = systems(tab.text)[index];
    this.rows = s.staff.map(r => (r.endsWith('|') ? `${r.slice(0, -1)}${dashes(s.width - r.length)}|` : r + dashes(s.width - r.length)));
  }
  private readonly system: System;
  get bars(): Bar[] { return readStaff({ ...this.system, staff: this.rows, width: this.rows[0].length }).bars; }
  bar(col: number): Bar { const bars = this.bars; return bars.findLast(b => col >= b.from) ?? bars[0]; }
  /** The fret number at a column, as [start, end). */
  note(row: number, col: number): [number, number] | null {
    const n = readStaff({ ...this.system, staff: this.rows, width: this.rows[0].length }).notes.find(n => n.row === row && col >= n.col && col < n.col + digits(n.text).length);
    return n ? [n.col, n.col + digits(n.text).length] : null;
  }
  put(row: number, from: number, to: number, text: string): void { this.rows[row] = this.rows[row].slice(0, from) + text + this.rows[row].slice(to); }
  /** Makes room in every string, but never in the middle of a number. @param except a string that already has its room */
  widen(at: number, by: number, except = -1): void {
    if (by <= 0) return;
    this.rows.forEach((r, i) => {
      if (i === except) return;
      let k = at;
      while (isDigit(r[k - 1]) && isDigit(r[k])) k++;
      this.put(i, k, k, dashes(by));
    });
    this.shifts.push({ from: at, to: at, len: by });
  }
  done(col: number): Edited {
    const lines = tabLines(this.tab.text), s = this.system;
    this.rows.forEach((r, i) => { lines[s.at + i] = r + lines[s.at + i].slice(s.staff[i].length); });
    const text = lines.join('\n'), before = systems(this.tab.text), after = systems(text);
    if (after.length !== before.length || after[this.index].at !== s.at || after[this.index].staff.length !== s.staff.length) throw new Error(NO_ROOM);
    return { tab: { ...this.tab, text }, shifts: this.shifts, col };
  }
}

/** Writes a fret number (or "x") into a cell, replacing any note there. */
export function setFret(tab: TabText, { system, row, col }: Cell, fret: string): Edited {
  const s = new Staff(tab, system), old = s.note(row, col), line = () => s.rows[row];
  let [a, b] = old ?? [col, col + 1];
  if (line()[a] === '|' || a >= line().length) throw new Error('Notes go between the bar lines.');
  const grow = fret.length - (b - a);
  if (grow <= 0) {
    // Keep brackets and technique marks against the shorter number.
    const kept = /^[^-|\d]*/.exec(old ? line().slice(b) : '')![0];
    s.put(row, a, b + kept.length, fret + kept + dashes(-grow));
  } else {
    let free = 0;
    while (free < grow && line()[b + free] === '-') free++;
    if (free && isDigit(line()[b + free])) free--; // two numbers must not run together
    s.put(row, a, b + free, fret);
    s.widen(b + free, grow - free, row);
  }
  b = a + fret.length;
  if (isDigit(fret) || fret.length > 1) {
    if (isDigit(line()[b])) s.widen(b, 1, row), s.put(row, b, b, '-');
    if (isDigit(line()[a - 1])) { s.widen(a, 1, row); s.put(row, a, a, '-'); a++; }
  }
  return s.done(a);
}

/** Takes a note out, with its brackets and the marks that led on from it. */
export function removeNote(tab: TabText, { system, row, col }: Cell): Edited | null {
  const s = new Staff(tab, system), old = s.note(row, col);
  if (!old) return null;
  let [a, b] = old;
  const line = s.rows[row];
  while (/[)>~hpbrt/\\^]/i.test(line[b] ?? '')) b++;
  while (/[(<hpbrt/\\^]/i.test(line[a - 1] ?? '') && a > 1) a--;
  s.put(row, a, b, dashes(b - a));
  return s.done(old[0]);
}

/** Puts a technique mark (h, p, b, /, \, ~) after a note, or takes the same one away. */
export function toggleMark(tab: TabText, { system, row, col }: Cell, mark: string): Edited | null {
  const s = new Staff(tab, system), old = s.note(row, col);
  if (!old) return null;
  const at = old[1] + (/[)>]/.test(s.rows[row][old[1]] ?? '') ? 1 : 0), now = s.rows[row][at] ?? '';
  if (/[hpbrtsv/\\~^]/i.test(now)) s.put(row, at, at + 1, now === mark ? '-' : mark);
  else if (now === '-') s.put(row, at, at + 1, mark);
  else { s.widen(at, 1, row); s.put(row, at, at, mark); }
  return s.done(old[0]);
}

/** Moves a note to the string above (−1) or below (1), at the same fret. */
export function moveNote(tab: TabText, cell: Cell, by: number): Edited | null {
  const s = new Staff(tab, cell.system), old = s.note(cell.row, cell.col), row = cell.row + by;
  if (!old || row < 0 || row >= s.rows.length) return null;
  const fret = s.rows[cell.row].slice(...old);
  for (let c = old[0]; c < old[1]; c++) if (s.note(row, c)) throw new Error('There is already a note there.');
  const cut = removeNote(tab, cell)!, put = setFret(cut.tab, { system: cell.system, row, col: old[0] }, fret);
  return { ...put, shifts: [...cut.shifts, ...put.shifts] };
}

export function copyBar(text: string, system: number, col: number): string[] {
  const s = new Staff({ text, repeats: [], replays: [] }, system), b = s.bar(col);
  return s.rows.map(r => r.slice(b.from, b.to));
}
/** Replaces the bar at `col`. */
export function pasteBar(tab: TabText, system: number, col: number, bar: string[]): Edited {
  const s = new Staff(tab, system), b = s.bar(col);
  if (bar.length !== s.rows.length) throw new Error(`That bar was copied from a line with ${bar.length} strings, and this one has ${s.rows.length}.`);
  bar.forEach((r, i) => s.put(i, b.from, b.to, r));
  s.shifts.push({ from: b.from, to: b.to, len: bar[0].length });
  return s.done(b.from);
}
/** Adds an empty bar after the one at `col`. */
export function addBar(tab: TabText, system: number, col: number): Edited {
  const s = new Staff(tab, system), b = s.bar(col), at = b.closed ? b.to + 1 : b.to, width = Math.max(8, b.to - b.from);
  s.rows.forEach((_, i) => s.put(i, at, at, b.closed ? `${dashes(width)}|` : `|${dashes(width)}`));
  s.shifts.push({ from: at, to: at, len: width + 1 });
  return s.done(b.closed ? at : at + 1);
}
export function deleteBar(tab: TabText, system: number, col: number): Edited {
  const s = new Staff(tab, system), b = s.bar(col);
  if (s.bars.length < 2) throw new Error('A line needs at least one bar. Delete its notes instead, or set the line to be skipped.');
  const from = b.closed ? b.from : b.from - 1, to = b.closed ? b.to + 1 : b.to;
  s.rows.forEach((_, i) => s.put(i, from, to, ''));
  s.shifts.push({ from, to, len: 0 });
  return s.done(Math.min(from, s.bars.at(-1)!.from));
}

/** Keeps sync points on their notes after a line was changed. @param order the line played at each step */
export function shiftPins(pins: Pin[], order: number[], system: number, before: string, edited: Edited): Pin[] {
  const a = systems(before)[system], b = systems(edited.tab.text)[system], out: Pin[] = [];
  for (const p of pins) {
    const step = Math.floor(p.s);
    let s = p.s;
    if (order[step] === system) {
      let col = a.start + (p.s - step) * (a.width - a.start), cut = false;
      for (const x of edited.shifts) {
        if (col >= x.to) col += x.len - (x.to - x.from);
        else if (col >= x.from) { if (!x.len) cut = true; else col = x.from + (col - x.from) * x.len / (x.to - x.from); }
      }
      if (cut) continue;
      s = step + Math.min(0.9999, (col - b.start) / (b.width - b.start));
    }
    if (!out.length || s > out.at(-1)!.s) out.push({ ...p, s });
  }
  return out;
}

/**
 * Writes out just enough repeats for the line played at `step` to be written only once, so it can be changed on its own.
 * What is played does not change at all, so steps and sync points keep their numbers.
 */
export function isolate(tab: TabText, step: number): TabText {
  for (let guard = 0; guard < 200; guard++) {
    const steps = playSteps(systems(tab.text).length, tab.repeats, tab.replays), { system, via } = steps[step];
    if (steps.filter(s => s.system === system).length < 2) return tab;
    const plays = (r: Replay) => r.times > 0 && system >= r.from && system <= r.to;
    const r = tab.repeats.filter(r => system >= r.from && system <= r.to).reduce<Repeat | null>((a, b) => (a && b.to - b.from <= a.to - a.from ? a : b), null);
    // Replays that play this line, or that half-overlap the repeat about to be split, have to stop referring to it.
    let replay = via >= 0 ? via : tab.replays.findIndex(x => plays(x) || (r && x.times > 0 && x.from <= r.to && x.to > r.to));
    if (replay >= 0) {
      // Writing it out inside a range that another replay plays would add it there too, so that one goes first.
      for (let next = replay; next >= 0;) { replay = next; const at = tab.replays[replay].at; next = tab.replays.findIndex((r, i) => i !== replay && r.times > 0 && at > r.from && at <= r.to); }
      tab = writeOut(tab, replay);
      continue;
    }
    if (!r) return tab;
    const own = (n: number) => (s: { system: number; via: number }) => s.via < 0 && s.system === n;
    const first = steps.findIndex(own(r.from)), length = (steps.findLastIndex(own(r.to)) + 1 - first) / r.times;
    tab = splitRepeat(tab, r, Math.floor((step - first) / length));
  }
  return tab;
}

/** Copies the text of lines `from`…`to` to just before source line `at`, which comes before system `before`. */
function insertCopy(tab: TabText, from: number, to: number, at: number, before: number, inner: (r: Repeat) => boolean, replaysToo: boolean): TabText {
  const lines = tabLines(tab.text), blocks = parseTextTab(tab.text), all = systems(tab.text), count = to - from + 1;
  const start = all[from].at, end = all[to].at + all[to].lines.length, body = lines.slice(start, end);
  const shift = (n: number) => (n >= before ? n + count : n);
  const line = (r: Replay) => blocks[r.block].at + r.line;
  const text = [...lines.slice(0, at), '', ...body, '', ...lines.slice(at)].join('\n'), grown = body.length + 2;
  const placed = parseTextTab(text);
  const locate = (r: Replay, source: number): Replay => { const block = placed.findLastIndex(b => b.at <= source); return { ...r, block, line: source - placed[block].at }; };
  const move = before - from;
  return {
    text,
    repeats: [...tab.repeats.map(r => ({ ...r, from: shift(r.from), to: shift(r.to) })), ...tab.repeats.filter(inner).map(r => ({ ...r, from: r.from + move, to: r.to + move }))],
    replays: [
      ...tab.replays.map(r => { const l = line(r), later = l >= at; return locate({ ...r, at: r.at > before || (r.at === before && later) ? r.at + count : r.at, from: shift(r.from), to: shift(r.to) }, later ? l + grown : l); }),
      ...(replaysToo ? tab.replays.filter(r => r.at > from && r.at <= to).map(r => locate({ ...r, at: r.at + move }, at + 1 + line(r) - start)) : []),
    ].sort((a, b) => a.block - b.block || a.line - b.line),
  };
}
/** Replaces "[Chorus]" with the chorus itself. */
function writeOut(tab: TabText, index: number): TabText {
  const r = tab.replays[index], within = (x: Repeat) => x.from >= r.from && x.to <= r.to && !(x.from === r.from && x.to === r.to);
  const at = parseTextTab(tab.text)[r.block].at + r.line + 1;
  const out = insertCopy({ ...tab, replays: tab.replays.filter((_, i) => i !== index) }, r.from, r.to, at, r.at, within, false);
  return r.times > 1 ? { ...out, repeats: [...out.repeats, { from: r.at, to: r.at + r.to - r.from, times: r.times }] } : out;
}
/** "x4" becomes "x2", once, "x1" around pass `pass`. */
function splitRepeat(tab: TabText, r: Repeat, pass: number): TabText {
  const groups = [pass, 1, r.times - pass - 1].filter(n => n > 0), size = r.to - r.from + 1, lines = tabLines(tab.text);
  // The count written on the line itself would no longer be true.
  if (size === 1) { const s = systems(tab.text)[r.from]; s.staff.forEach((staff, i) => { lines[s.at + i] = staff; }); }
  let out: TabText = { ...tab, text: lines.join('\n'), repeats: tab.repeats.filter(x => x !== r) };
  for (let i = 1; i < groups.length; i++) {
    const s = systems(out.text)[r.to];
    out = insertCopy(out, r.from, r.to, s.at + s.lines.length, r.to + 1, x => x.from >= r.from && x.to <= r.to, true);
  }
  return { ...out, repeats: [...out.repeats, ...groups.flatMap((times, i) => (times > 1 ? [{ from: r.from + i * size, to: r.to + i * size, times }] : []))] };
}

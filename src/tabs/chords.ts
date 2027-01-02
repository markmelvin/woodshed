/** Names the chords that a text tab plays: three or more notes that make a chord people have a name for, struck together or picked from one hand shape. */
import { openStrings } from '../align';
import { digits, type LineNote, type TabLine } from './line';

/** `again` = the chord that was already named, struck again in a later bar. */
export interface ChordName { at: number; name: string; again: boolean; /** worked out from notes picked one after another; its name is in brackets */ guess: boolean }

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** Without a hint from the string names, the spelling most often seen for each root. */
const MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], MINOR = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

/** Songs in sharp keys, where only B flat is still mostly called that. */
const SHARP_KEY = SHARPS.map(n => (n === 'A#' ? 'Bb' : n));
type Spelling = 'sharps' | 'flats' | 'sharp key' | null;

/** Semitones above the root, the simplest names first. Fifths are often left out of the bigger chords. */
const KINDS: [string, ...string[]][] = [
  ['', '0 4 7'], ['m', '0 3 7'], ['5', '0 7'], ['7', '0 4 7 10', '0 4 10'], ['m7', '0 3 7 10', '0 3 10'], ['maj7', '0 4 7 11', '0 4 11'],
  ['sus4', '0 5 7'], ['sus2', '0 2 7'], ['dim', '0 3 6'], ['aug', '0 4 8'], ['add9', '0 2 4 7', '0 2 4'], ['m(add9)', '0 2 3 7', '0 2 3'],
  ['6', '0 4 7 9'], ['m6', '0 3 7 9'], ['7sus4', '0 5 7 10', '0 5 10'], ['m7b5', '0 3 6 10'], ['dim7', '0 3 6 9'], ['m(maj7)', '0 3 7 11', '0 3 11'],
  ['9', '0 2 4 7 10', '0 2 4 10'], ['m9', '0 2 3 7 10', '0 2 3 10'], ['maj9', '0 2 4 7 11', '0 2 4 11'], ['6/9', '0 2 4 7 9', '0 2 4 9'], ['9sus4', '0 2 5 7 10', '0 2 5 10'],
  ['add11', '0 4 5 7'], ['m11', '0 2 3 5 7 10', '0 3 5 7 10', '0 3 5 10'], ['13', '0 2 4 7 9 10', '0 4 7 9 10', '0 4 9 10'], ['7#9', '0 3 4 7 10', '0 3 4 10'], ['7b9', '0 1 4 7 10', '0 1 4 10'],
  ['7b5', '0 4 6 10'], ['7#5', '0 4 8 10'],
];
const NAMES = new Map(KINDS.flatMap(([name, ...shapes], rank) => shapes.map(s => [s, { name, rank }] as const)));

/** @param keys the notes, as MIDI numbers; three or more, though some may be the same note an octave apart */
export function chordName(keys: number[], spelling: Spelling = null): string | null {
  if (keys.length < 3) return null;
  const bass = Math.min(...keys) % 12, tones = [...new Set(keys.map(k => k % 12))];
  if (tones.length < 2) return null;
  const from = (root: number) => NAMES.get(tones.map(t => (t - root + 12) % 12).sort((a, b) => a - b).join(' '));
  // The lowest note is the root if that makes a chord at all; otherwise it is written after a slash.
  const found = [bass].concat(tones.filter(t => t !== bass)).map(root => ({ root, kind: from(root) })).filter(x => x.kind);
  if (!found.length) return null;
  const best = found[0].root === bass ? found[0] : found.reduce((a, b) => (b.kind!.rank < a.kind!.rank ? b : a)), kind = best.kind!.name;
  const names = spelling === 'sharps' ? SHARPS : spelling === 'flats' ? FLATS : spelling === 'sharp key' ? SHARP_KEY : /^(m(?!aj)|dim)/.test(kind) ? MINOR : MAJOR;
  return names[best.root] + kind + (best.root === bass ? '' : `/${names[bass]}`);
}

/** Whether the notes fit a major scale (or its relative minor) written with sharps or one with flats; null for C, or when it is a tie. */
function keySpelling(keys: number[]): Spelling {
  const count = Array(12).fill(0) as number[];
  for (const k of keys) count[k % 12]++;
  const fit = count.map((_, root) => [0, 2, 4, 5, 7, 9, 11].reduce((sum, s) => sum + count[(root + s) % 12], 0)), most = Math.max(...fit);
  const best = fit.flatMap((f, root) => (f === most ? [root] : [])), every = (roots: number[]) => best.every(r => roots.includes(r));
  return every([7, 2, 9, 4, 11, 6]) ? 'sharp key' : every([5, 10, 3, 8, 1]) ? 'flats' : null;
}

/** A note that sounds, and the string and fret it is on. */
interface Picked { at: number; row: number; fret: number; key: number; held: boolean }
/** Guesses keep to everyday chords: a few picked notes can spell almost any of the rarer ones. */
const PLAIN = new Set(KINDS.slice(0, KINDS.findIndex(([name]) => name === '9')).map(([name]) => name));
interface Guess { at: number; name: string; tones: number[] }

/** Notes picked one after another are taken for a chord if one hand could hold them all down: a single fret on each string, and within reach. In a longer pattern a quarter of them may stray, for a tune played over it. The lowest note has to come early, as it does when a chord is picked; in a riff it can come anywhere. */
function heldShape(notes: Picked[], spelling: Spelling): Guess & { whole: boolean } | null {
  const rows = new Map<number, Picked[]>();
  for (const n of notes) rows.set(n.row, [...rows.get(n.row) ?? [], n]);
  if (new Set(notes.filter(n => !n.held).map(n => n.row)).size < 3) return null;
  // The fret each string is on most; the earlier one when it is even.
  const main = [...rows.values()].map(list => list.map(n => ({ n, times: list.filter(m => m.fret === n.fret).length })).reduce((a, b) => (b.times > a.times ? b : a)));
  const named = (shape: typeof main): Guess & { whole: boolean } | null => {
    const frets = shape.map(s => s.n.fret).filter(f => f > 0), fit = shape.reduce((sum, s) => sum + s.times, 0) / notes.length;
    if (shape.length < 3 || fit < (notes.length < 6 ? 1 : 0.75) || (frets.length && Math.max(...frets) - Math.min(...frets) > 4)) return null;
    const keys = shape.map(s => s.n.key), low = shape.reduce((a, b) => (b.n.key < a.n.key ? b : a)).n, first = notes.findIndex(n => n.row === low.row && n.fret === low.fret);
    if (first >= notes.length / 2 || (first > 0 && notes[first].at - notes[0].at > 0.26)) return null;
    const name = chordName(keys, spelling);
    return name && PLAIN.has(name.replace(/^[A-G][#b]?/, '').replace(/\/[A-G][#b]?$/, '')) ? { at: notes[0].at, name, tones: keys.map(k => k % 12), whole: fit === 1 } : null;
  };
  // Or all but one string that is only touched once.
  return named(main) ?? main.filter(s => s.times === 1).map(s => named(main.filter(x => x !== s))).find(Boolean) ?? null;
}
/** The chords picked in a stretch of the line: one for all of it, or else one for each half, down to quarters of a bar. */
function pickedChords(notes: Picked[], struck: number[], from: number, to: number, spelling: Spelling, depth = 0): Guess[] {
  const inside = notes.filter(n => n.at >= from - 1e-6 && n.at < to - 1e-6);
  if (inside.filter(n => !n.held).length < 4) return [];
  const all = struck.some(at => at >= from - 1e-6 && at < to - 1e-6) ? null : heldShape(inside, spelling);
  if (all?.whole || depth === 2) return all ? [all] : [];
  const mid = (from + to) / 2, halves = [[from, mid], [mid, to]].map(([a, b]) => pickedChords(notes, struck, a, b, spelling, depth + 1));
  // A finger that moved half way through means two chords, if both halves make one and not just another colour of the same.
  const root = (g: Guess) => /^[A-G][#b]?/.exec(g.name)![0];
  return all && !(halves.every(h => h.length) && halves.flat().some(g => root(g) !== root(all))) ? [all] : halves.flat();
}

/** The chords along a line of tab. One that is struck over and over is named when it starts, and again in each bar. Where notes are picked singly, the chord they seem to belong to is given in brackets.
 * @param by semitones that the song sounds above what the tab says */
export function chordNames(line: TabLine, by = 0): ChordName[] {
  const open = new Map<number, number[]>(), found: { at: number; name: string | null; tones: number[]; guess: boolean }[] = [];
  const tuning = (rows: number) => open.get(rows) ?? open.set(rows, openStrings(rows === line.rows ? line.names : line.names.slice(0, rows)).map(k => k + by)).get(rows)!;
  // Sharps or flats beside the strings say how to spell the tab as written, not in another key.
  const marks = by % 12 ? '' : line.names.join(' '), spelling = /[#♯]/.test(marks) ? 'sharps' : /[A-Ga-g][b♭]/.test(marks) ? 'flats' : keySpelling(line.notes.flatMap(n => pitch(n, tuning(n.rows)) ?? []));
  for (let i = 0; i < line.notes.length;) {
    // Struck together: in the same column, or under the second digit of "10".
    const first = line.notes[i], end = first.col + digits(first.text).length, group: LineNote[] = [];
    for (; i < line.notes.length; i++) { const n = line.notes[i]; if (n.step !== first.step || n.col >= end || group.some(m => m.row === n.row)) break; group.push(n); }
    if (group.every(n => n.held)) continue;
    const keys = group.flatMap(n => pitch(n, tuning(n.rows)) ?? []);
    if (keys.length > 2) found.push({ at: first.at, name: chordName(keys, spelling), tones: keys.map(k => k % 12), guess: false });
  }
  const struck = found.map(c => c.at);
  const picked = line.notes.flatMap((n): Picked[] => { const key = pitch(n, tuning(n.rows)); return key === null ? [] : [{ at: n.at, row: n.row, fret: Number(digits(n.text)), key, held: !!n.held }]; });
  line.bars.forEach((from, b) => {
    const to = line.bars[b + 1] ?? line.total, notes = picked.slice(line.indexAt(from - 1e-6, picked), line.indexAt(to - 1e-6, picked));
    // One note after another on the same string is a tune, not a held chord; one such step may be a hammer-on.
    if (notes.filter((n, i) => i && !n.held && n.row === notes[i - 1].row && n.fret !== notes[i - 1].fret).length > 1) return;
    for (const g of pickedChords(notes, struck, from, to, spelling)) {
      // Picking on through a chord that was just struck.
      const before = found.findLast(c => !c.guess && c.at < g.at && c.at >= from - 1e-6);
      if (!before || !g.tones.every(t => before.tones.includes(t))) found.push({ ...g, guess: true });
    }
  });
  const out: ChordName[] = [];
  let last = '', bar = -1;
  for (const c of found.sort((a, b) => a.at - b.at)) {
    if (!c.name) { last = ''; continue; }
    const now = line.bars.findLastIndex(b => b <= c.at + 1e-6), name = c.guess ? `(${c.name})` : c.name;
    if (name !== last || now !== bar) out.push({ at: c.at, name, again: name === last, guess: c.guess });
    last = name; bar = now;
  }
  return out;
}
/** Null for a muted string, or a harmonic whose note is not that of its fret. */
function pitch(n: LineNote, open: number[]): number | null {
  const fret = digits(n.text);
  return !/^\d+$/.test(fret) || (n.text.startsWith('<') && fret !== '12' && fret !== '7') ? null : open[n.row] + Number(fret);
}

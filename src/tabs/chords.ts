/** Names the chords that a text tab plays: three or more notes struck together that make a chord people have a name for. */
import { openStrings } from '../align';
import { digits, type LineNote, type TabLine } from './line';

/** `again` = the chord that was already named, struck again in a later bar. */
export interface ChordName { at: number; name: string; again: boolean }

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

/** The chords along a line of tab. One that is struck over and over is named when it starts, and again in each bar. */
export function chordNames(line: TabLine): ChordName[] {
  const open = new Map<number, number[]>(), out: ChordName[] = [];
  const tuning = (rows: number) => open.get(rows) ?? open.set(rows, openStrings(rows === line.rows ? line.names : line.names.slice(0, rows))).get(rows)!;
  const marks = line.names.join(' '), spelling = /[#♯]/.test(marks) ? 'sharps' : /[A-Ga-g][b♭]/.test(marks) ? 'flats' : keySpelling(line.notes.flatMap(n => pitch(n, tuning(n.rows)) ?? []));
  let last = '', bar = -1;
  for (let i = 0; i < line.notes.length;) {
    // Struck together: in the same column, or under the second digit of "10".
    const first = line.notes[i], end = first.col + digits(first.text).length, group: LineNote[] = [];
    for (; i < line.notes.length; i++) { const n = line.notes[i]; if (n.step !== first.step || n.col >= end || group.some(m => m.row === n.row)) break; group.push(n); }
    if (group.every(n => n.held)) continue;
    const keys = group.flatMap(n => { const key = pitch(n, tuning(n.rows)); return key === null ? [] : [key]; }), name = chordName(keys, spelling);
    if (!name) { if (keys.length > 2) last = ''; continue; }
    const now = line.bars.findLastIndex(b => b <= first.at + 1e-6);
    if (name !== last || now !== bar) out.push({ at: first.at, name, again: name === last });
    last = name; bar = now;
  }
  return out;
}
/** Null for a muted string, or a harmonic whose note is not that of its fret. */
function pitch(n: LineNote, open: number[]): number | null {
  const fret = digits(n.text);
  return !/^\d+$/.test(fret) || (n.text.startsWith('<') && fret !== '12' && fret !== '7') ? null : open[n.row] + Number(fret);
}

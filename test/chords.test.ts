import { describe, expect, it } from 'vitest';
import { chordName, chordNames } from '../src/tabs/chords';
import { TabLine } from '../src/tabs/line';
import { parseTextTab } from '../src/tabs/textparse';

const line = (text: string) => { const blocks = parseTextTab(text); return new TabLine(blocks, blocks.filter(b => b.kind === 'system').map((_, system) => ({ system, via: -1 })) as never, new Map(), []); };
const names = (text: string) => chordNames(line(text)).map(c => c.name + (c.again ? '*' : '')).join(' ');
/** Frets from the low string up, as chords are usually written, in standard tuning. */
const shape = (frets: string) => chordName([...frets].flatMap((f, i) => (f === 'x' ? [] : [[40, 45, 50, 55, 59, 64][i] + Number(f)])));

describe('chordName', () => {
  it('knows the everyday shapes', () => {
    const known: Record<string, string> = { x32010: 'C', '022000': 'Em', '320003': 'G', x02210: 'Am', xx0232: 'D', '133211': 'F', '020100': 'E7', x02010: 'Am7', x32000: 'Cmaj7', xx0233: 'Dsus4', xx0230: 'Dsus2',
      '577xxx': 'A5', x13331: 'Bb', x46654: 'C#m', '466444': 'G#m', '466544': 'Ab', x32030: 'Cadd9', xx0101: 'Ddim7', x7678x: 'E7#9', x32310: 'C7', x35343: 'Cm7' };
    for (const [frets, name] of Object.entries(known)) expect(`${frets} ${shape(frets)}`).toBe(`${frets} ${name}`);
  });
  it('writes another lowest note after a slash', () => { expect([shape('332010'), shape('200232'), shape('x33211')]).toEqual(['C/G', 'D/F#', 'F/C']); });
  it('leaves out pairs, octaves and clusters', () => { expect([chordName([40, 47]), chordName([40, 52, 64]), chordName([40, 41, 42]), chordName([])]).toEqual([null, null, null, null]); });
  it('names every chord the same in every key', () => {
    for (let k = 0; k < 12; k++) { expect(chordName([40 + k, 44 + k, 47 + k])).toMatch(/^[A-G][#b]?$/); expect(chordName([40 + k, 43 + k, 47 + k])).toMatch(/^[A-G][#b]?m$/); }
  });
});

describe('chordNames', () => {
  const tab = (rows: string[], tuning = 'eBGDAE') => rows.map((r, i) => `${tuning.match(/[A-Ga-g][#b]?/g)![i]}|${r}`).join('\n');
  it('names a chord when it changes and again in each bar', () => {
    expect(names(tab(['-0---0---3---|-3---------|', '-1---1---0---|-0---------|', '-0---0---0---|-0---------|', '-2---2---0---|-0---------|', '-3---3---2---|-2---------|', '---------3---|-3---------|']))).toBe('C G G*');
  });
  it('lines up two-digit frets, and ignores muted strings and single notes', () => {
    expect(names(tab(['--------------|', '--------------|', '--9----x---5--|', '--9----x------|', '--7----x------|', '--------------|']))).toBe('E5');
    expect(names(tab(['--------------|', '-10-----------|', '-10-----------|', '-10-----------|', '--8-----------|', '--------------|']))).toBe('F');
  });
  it('follows the song when it is retuned', () => {
    const rows = ['-0---3---|', '-1---0---|', '-0---0---|', '-2---0---|', '-3---2---|', '-----3---|'], at = (by: number, tuning?: string) => chordNames(line(tab(rows, tuning)), by).map(c => c.name).join(' ');
    expect([at(0), at(1), at(2), at(-1), at(-2), at(12), at(-12)]).toEqual(['C G', 'Db Ab', 'D A', 'B F#', 'Bb F', 'C G', 'C G']);
    // Tuned half a step down and brought back up: as in standard tuning, whatever the strings are called.
    expect([at(1, 'EbBbGbDbAbEb'), at(1, 'D#A#F#C#G#D#'), at(3, 'D#A#F#C#G#D#')]).toEqual(['C G', 'C G', 'D A']);
    expect(chordNames(line(tab(['-------0-|', '-----1---|', '---0-----|', '-2-------|', '3--------|', '---------|'])), 2).map(c => c.name)).toEqual(['(D)']);
  });
  it('goes by the tuning, and by the way it is spelled', () => {
    const rows = ['-0-------|', '-1-------|', '-0-------|', '-2-------|', '-3-------|', '---------|'];
    expect([names(tab(rows, 'D#A#F#C#G#D#')), names(tab(rows, 'EbBbGbDbAbEb')), names(tab(rows))]).toEqual(['B', 'B', 'C']);
    const f = ['-1-------|', '-1-------|', '-2-------|', '-3-------|', '-3-------|', '-1-------|'];
    expect([names(tab(f, 'D#A#F#C#G#D#')), names(tab(f, 'EbBbGbDbAbEb'))]).toEqual(['E', 'E']);
    const g = f.map(r => r.replace(/\d/, d => String(Number(d) + 2)));
    expect([names(tab(g, 'D#A#F#C#G#D#')), names(tab(g, 'EbBbGbDbAbEb'))]).toEqual(['F#', 'Gb']);
  });
  it('spells by the key when the strings do not say', () => {
    const power = (frets: number[]) => { const row = (f: (n: number) => number) => frets.map(n => `-${f(n)}--`).join('') + '|'; const none = '-'.repeat(4 * frets.length) + '|'; return names(tab([none, none, row(n => n + 2), row(n => n + 2), row(n => n), none])); };
    expect([power([4, 0, 2, 7]), power([4, 6, 1, 3])]).toEqual(['C#5 A5 B5 E5', 'Db5 Eb5 Bb5 C5']);
  });
  it('counts notes that ring on under a new one, but not a chord that only rings', () => {
    expect(names(tab(['---------------|', '---------------|', '--2----(2)-----|', '--2----(2)-----|', '--0----(0)-----|', '---------------|']))).toBe('A5');
    expect(names(tab(['---------------|', '--2-----3------|', '--2----(2)-----|', '--2----(2)-----|', '--0-----0------|', '---------------|'])).split(' ')[0]).toBe('A');
  });
  /** Notes one after another, as string:fret with string 1 at the top; bars split by "|", and "+" joins a pinch. */
  const pick = (music: string) => {
    const rows = ['', '', '', '', '', ''];
    for (const bar of music.split('|')) { for (const beat of bar.trim().split(/\s+/)) for (let r = 0; r < 6; r++) rows[r] += (beat.split('+').find(n => Number(n[0]) === r + 1)?.slice(2) ?? '').padEnd(3, '-'); for (let r = 0; r < 6; r++) rows[r] += '|'; }
    return names(tab(rows));
  };
  it('guesses the chord that picked notes are held in', () => {
    expect(pick('5:3 4:2 3:0 2:1 1:0 2:1 3:0 4:2 | 5:0 4:2 3:2 2:1 1:0 2:1 3:2 4:2 | 6:3+1:3 3:0 4:0 2:0 6:3 3:0 4:0 2:0')).toBe('(C) (Am) (G)');
    expect(pick('5:3 4:2 3:0 2:1 5:0 4:2 3:2 2:1')).toBe('(C) (Am)');
    expect(pick('5:3+1:0 4:2 2:1 3:0 5:3 4:2 2:3 3:0')).toBe('(C)');
  });
  it('does not take riffs, scales and solos for chords', () => {
    expect(pick('6:5 6:8 5:5 5:7 4:5 4:7 3:5 3:7 | 6:0 6:3 6:0 6:5 5:0 5:2 6:0 6:3 | 3:7 2:5 2:8 1:5 1:8 1:5 2:8 2:5 | 6:0 5:0 6:0 5:0 6:0 5:0 6:0 5:0')).toBe('');
    expect(pick('6:1 4:9 1:3 6:1 4:9 1:3')).toBe('');
  });
  it('does not guess while a struck chord is picked on', () => {
    expect(pick('5:3+4:2+3:0+2:1+1:0 4:2 3:0 2:1 1:0 2:1 3:0 4:2')).toBe('C');
    expect(pick('5:3+4:2+3:0+2:1 4:2 3:0 2:1 5:0 4:2 3:2 2:1')).toBe('C (Am)');
  });
});

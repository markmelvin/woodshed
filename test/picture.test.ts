import { describe, expect, it } from 'vitest';
import { keepBars, timeByBars } from '../src/lyrics';
import { assemble, lyricLines, playingOrder, type Page } from '../src/picture/assemble';
import type { PicBar, PicStaff } from '../src/picture/read';
import { TabLine } from '../src/tabs/line';
import { playSteps, titles } from '../src/tabs/repeats';
import { parseTextTab } from '../src/tabs/textparse';

const box = { x: 0, y: 0, w: 5, h: 5 };
/** A bar 100 wide; notes as [start in 16ths, string, fret]. */
const bar = (number: number, notes: [number, number, string][], more: Partial<PicBar> = {}): PicBar => {
  const at = [...new Set(notes.map(n => n[0]))].sort((a, b) => a - b);
  return { unread: false, covered: false, x0: number * 100, x1: number * 100 + 100, number, opens: false, closes: false, ending: false, meter: 1, counted: true, ...more,
    beats: at.map((a, i) => ({ x: number * 100 + 10 + a * 5, at: a / 16, length: ((at[i + 1] ?? 16) - a) / 16, rest: false, notes: notes.filter(n => n[0] === a).map(([, row, fret]) => ({ row, fret: fret.replace(/\W/g, ''), held: fret.startsWith('('), box, sure: true, mark: '' })) })) };
};
const staff = (bars: PicBar[], tuning: string[] = []): PicStaff => ({ lines: [0, 10, 20, 30], gap: 10, x0: bars[0].x0, x1: bars.at(-1)!.x1, bars, tuning, stems: true });
const page = (bars: PicBar[], words: [string, number][] = [], title: [string, number][] = [], tuning?: string[]): Page => {
  const w = (l: [string, number][]) => [l.map(([text, x0]) => ({ text, x0, x1: x0 + 4, sure: 95 }))];
  return { reading: { width: 1000, height: 100, staves: [staff(bars, tuning)], foot: 2.6 }, words: w(words), titles: w(title) };
};
const line = (text: string) => { const b = parseTextTab(text), n = b.filter(x => x.kind === 'system').length; return new TabLine(b, playSteps(n, [], []), titles(b), []); };

describe('tab from pictures', () => {
  it('writes a tab that plays at the right moments', () => {
    const out = assemble([page([bar(1, [[0, 3, '0'], [6, 2, '12'], [8, 2, 'x']]), bar(2, [[0, 0, '(5)'], [4, 0, '7']])], [], [['Verse', 100], ['2', 110]], ['G', 'D', 'A', 'D'])]);
    expect(out.text).toBe(['[Verse 2]', 'G|---------------------------------|(5)--7-----------|', 'D|---------------------------------|-----------------|', 'A|-------------12--x---------------|-----------------|', 'D|-0-------------------------------|-----------------|'].join('\n'));
    expect(line(out.text).notes.map(n => [n.at, n.text])).toEqual([[0, '0'], [0.375, '12'], [0.5, 'x'], [1, '(5)'], [1.25, '7']]);
    expect(out.doubts).toEqual([]);
  });
  it('makes room when two-digit frets follow each other quickly', () => {
    const out = assemble([page([bar(1, [[0, 0, '10'], [1, 0, '12'], [2, 0, '14']])])]);
    expect(line(out.text).notes.map(n => [n.at, n.text])).toEqual([[0, '10'], [1 / 16, '12'], [2 / 16, '14']]);
  });
  it('never lets two numbers on a string touch', () => {
    const out = assemble([page([bar(1, [[0, 0, '17'], [2, 0, '0'], [3, 0, '0'], [4, 0, '16'], [5, 0, '0']]), bar(2, [[0, 0, '3']])])]);
    expect(line(out.text).notes.map(n => [n.at, n.text])).toEqual([[0, '17'], [2 / 16, '0'], [3 / 16, '0'], [4 / 16, '16'], [5 / 16, '0'], [1, '3']]);
  });
  it('says which bars were left out for having other strings', () => {
    const five = { ...staff([bar(3, [[0, 0, '1']]), bar(4, [])]), lines: [0, 10, 20, 30, 40] }, p = page([bar(1, [[0, 0, '1']]), bar(2, [[0, 0, '1']])]);
    p.reading.staves.push(five);
    expect(assemble([p]).doubts).toEqual(['Only the lines with 4 strings were used, so bars 3 to 4 were left out. If they are another instrument, bring it in separately.']);
  });
  it('writes repeats and their endings out', () => {
    const b = (opens = false, closes = false, ending = false) => ({ opens, closes, ending });
    expect(playingOrder([b(), b(true), b(), b(false, true), b()])).toEqual([0, 1, 2, 3, 1, 2, 3, 4]);
    expect(playingOrder([b(true), b(), b(false, true, true), b(false, false, true), b()])).toEqual([0, 1, 2, 0, 1, 3, 4]);
    expect(playingOrder([b(), b(false, true, true), b(false, true, true), b(false, false, true)])).toEqual([0, 1, 0, 2, 0, 3]);
  });
  it('puts pictures in order, drops what overlaps and says what is missing', () => {
    const hidden = bar(2, [], { covered: true }), out = assemble([page([bar(2, [[0, 0, '2']]), bar(3, [[0, 0, '3']])]), page([bar(1, [[0, 0, '1']]), hidden]), page([bar(6, [[0, 0, '6']])])]);
    expect(line(out.text).notes.map(n => n.text)).toEqual(['1', '2', '3', '6']);
    expect(out.doubts).toEqual(['Bars 4 to 5 are missing.']);
  });
  it('says which bars it was unsure about', () => {
    expect(assemble([page([bar(1, [[0, 0, '1']], { counted: false }), bar(2, [[0, 0, '1']], { unread: true })])]).doubts).toEqual(['Bar 2 may be missing a note.', 'Bar 1 has a rhythm that did not add up, so its notes are placed by eye.']);
  });
  it('joins syllables and starts a line at a capital after a breath', () => {
    const at = (t: string, a: number) => ({ text: t, at: a });
    expect(lyricLines([at('Ri', 0), at('-', 0.1), at('ver', 0.25), at('runs', 0.5), at('and', 0.75), at('I', 1), at('go', 1.25), at('Morn-', 2), at('ing', 2.25), at('comes', 2.5), at('slow', 5)]))
      .toEqual([{ t: null, text: 'River runs and I go', bar: 0 }, { t: null, text: 'Morning comes', bar: 2 }, { t: null, text: 'slow', bar: 5 }]);
  });
  it('places words by the notes over them', () => {
    expect(assemble([page([bar(1, [[0, 0, '1'], [8, 0, '2']])], [['Hey', 148]])]).lyrics).toEqual([{ t: null, text: 'Hey', bar: 0.5 }]);
  });
});
describe('lyrics that go by bars', () => {
  const lines = [{ t: null, text: 'a', bar: 1 }, { t: 9, text: 'b', bar: 2 }, { t: null, text: 'c', bar: 3 }, { t: null, text: 'd' }];
  it('get their time from the tab, but never pass a line that was placed', () => expect(timeByBars(lines, b => b * 2).map(l => l.t)).toEqual([2, 9, null, null]));
  it('keep their bars when words are edited', () => {
    expect(keepBars(lines, [{ t: null, text: 'A' }, { t: null, text: 'b' }, { t: null, text: 'c' }, { t: null, text: 'd' }]).map(l => l.bar)).toEqual([1, 2, 3, undefined]);
    expect(keepBars(lines, [{ t: null, text: 'new' }, { t: null, text: 'a' }, { t: null, text: 'c' }]).map(l => l.bar)).toEqual([undefined, 1, 3]);
  });
});
describe('notes in brackets', () => {
  it('are still ringing only after the same note', () => expect(line('e|--3--(3)--(5)--|\nB|---------------|\nG|---------------|\nD|---------------|').notes.map(n => !!n.held)).toEqual([false, true, false]));
});

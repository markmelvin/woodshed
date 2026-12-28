import { describe, expect, it } from 'vitest';
import { formatLyrics, lineTimes, parseLyrics, placeLine, tapLine } from '../src/lyrics';

const at = (...t: (number | null)[]) => t.map((t, i) => ({ t, text: `line ${i}` }));
describe('lyrics', () => {
  it('reads plain words, leaving out titles and blank lines', () => {
    expect(parseLyrics('[Verse 1]\r\nOne  two\n\n  three\n[Chorus]\nfour')).toEqual([{ t: null, text: 'One two' }, { t: null, text: 'three' }, { t: null, text: 'four' }]);
  });
  it('reads LRC files: details, offsets, repeated lines and word times', () => {
    expect(parseLyrics('[ar:Someone]\n[offset:500]\n[00:12.50]One\n[01:02.5][00:20.250]Two\n[00:30.00]\n[00:40]<00:40.00>Three <00:41.00>four')).toEqual([
      { t: 12, text: 'One' }, { t: 19.75, text: 'Two' }, { t: 29.5, text: '' }, { t: 39.5, text: 'Three four' }, { t: 62, text: 'Two' }]);
  });
  it('writes what it reads', () => { const l = [{ t: 61.25, text: 'One' }, { t: null, text: 'Two' }, { t: 125, text: '' }]; expect(parseLyrics(formatLyrics(l))).toEqual(l); });
  it('guesses the lines in between', () => {
    expect(lineTimes(at(10, null, null, 16, null), 100)).toEqual([10, 12, 14, 16, 18]);
    expect(lineTimes(at(null, 10, 14), 100)).toEqual([6, 10, 14]);
    for (const l of [at(null, null, null), at(null, null, 0.3, null), at(9.9, null, null, null), at(null, 5, null, 5.1, null)]) {
      const t = lineTimes(l, 10); for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1]); expect(t[0]).toBeGreaterThanOrEqual(0); expect(t.at(-1)!).toBeLessThanOrEqual(10);
    }
  });
  it('keeps lines in order when they are dragged or tapped', () => {
    expect(placeLine(at(1, null, 5), 1, 9)[1].t).toBeCloseTo(4.95, 6);
    expect(placeLine(at(1, null, 5), 0, -3)[0].t).toBe(0);
    expect(tapLine(at(1, 2, 5, 9), 1, 6).map(l => l.t)).toEqual([1, 6, null, 9]);
  });
});

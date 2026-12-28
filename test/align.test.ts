import { describe, expect, it } from 'vitest';
import { align, listen, openStrings, type AlignInput } from '../src/align';

const RATE = 22050, RIFF = [[40, 0], [43, 0.25], [45, 0.5], [47, 0.875], [52, 0], [50, 0.375], [47, 0.5], [45, 0.75], [43, 0], [55, 0.125], [59, 0.5], [57, 0.75], [40, 0], [52, 0.25], [54, 0.5], [56, 0.625]];
const bars = 12, notes = Array.from({ length: bars }, (_, b) => RIFF.filter((_, i) => i >> 2 === (b * 5 + (b >> 2)) % 4).map(([key, at]) => ({ at: b + at, key: key + (b % 3) * 2 }))).flat();
/** Decaying strings with overtones, over noise, played where `when` says. */
function play(when: (at: number) => number, seconds: number, up = 0): Float32Array {
  let r = 7; const x = Float32Array.from({ length: seconds * RATE }, () => 0.01 * ((r = (r * 16807) % 2147483647) / 2147483647 - 0.5));
  for (const n of notes) { const s = Math.round(when(n.at) * RATE), hz = 440 * 2 ** ((n.key + up - 69) / 12); for (let i = 0; i < RATE * 0.5 && s + i < x.length; i++) for (const h of [1, 2, 3, 4]) x[s + i] += 0.2 / h * Math.exp(-i / RATE * 6) * Math.sin(2 * Math.PI * hz * h * i / RATE); }
  return x;
}
const input = (extra: Partial<AlignInput> = {}): AlignInput => ({ notes, bars: Array.from({ length: bars }, (_, i) => i), total: bars, fixed: [], ...extra });
const at = (pins: { t: number; at: number }[], v: number) => { let i = 0; while (i < pins.length - 2 && v >= pins[i + 1].at) i++; const a = pins[i], b = pins[i + 1]; return a.t + (v - a.at) * (b.t - a.t) / (b.at - a.at); };

describe('auto-align', () => {
  it('finds the start and follows a band that drifts', () => {
    const when = (v: number) => 5 + 2 * v + 0.02 * v * v, a = align(listen(play(when, 38), RATE), input())!;
    for (const n of notes) expect(Math.abs(at(a.pins, n.at) - when(n.at))).toBeLessThan(0.06);
    expect(a.shift).toBe(0); expect(a.found).toBeGreaterThan(0.9); expect(a.pins.every(p => p.sure)).toBe(true);
  });
  it('passes over music the tab leaves out, and hears another tuning', () => {
    const when = (v: number) => 1 + 2 * v + (v >= 6 ? 7 : 0), a = align(listen(play(when, 36, -1), RATE), input())!;
    expect(a.shift).toBe(-1);
    for (const n of notes) expect(Math.abs(at(a.pins, n.at) - when(n.at))).toBeLessThan(0.08);
    for (let i = 1; i < a.pins.length; i++) { expect(a.pins[i].at).toBeGreaterThan(a.pins[i - 1].at); expect(a.pins[i].t).toBeGreaterThan(a.pins[i - 1].t); }
  });
  it('keeps to sync points placed by hand', () => {
    const a = align(listen(play(v => 5 + 2 * v, 40), RATE), input({ fixed: [{ t: 8, at: 0 }] }))!;
    expect(at(a.pins, 0)).toBeCloseTo(8, 1);
  });
  it('says so when the tab is of something else', () => {
    let r = 3; const other = notes.map(n => ({ at: n.at, key: 40 + (r = (r * 16807) % 2147483647) % 25 }));
    expect(align(listen(play(v => 2 + 2 * v, 30), RATE), input({ notes: other }))!.found).toBe(0);
    expect(align(listen(new Float32Array(RATE * 20), RATE), input())?.found ?? 0).toBe(0);
  });
  it('reads tunings from the string names', () => {
    expect(openStrings(['e', 'B', 'G', 'D', 'A', 'E'])).toEqual([64, 59, 55, 50, 45, 40]);
    expect(openStrings(['e', 'B', 'G', 'D', 'A', 'D'])[5]).toBe(38);
    expect(openStrings(['Eb', 'Bb', 'Gb', 'Db', 'Ab', 'Eb'])).toEqual([63, 58, 54, 49, 44, 39]);
    expect(openStrings(['G', 'D', 'A', 'E'])).toEqual([43, 38, 33, 28]);
    expect(openStrings(['', '', '', '', '', ''])).toEqual([64, 59, 55, 50, 45, 40]);
  });
});

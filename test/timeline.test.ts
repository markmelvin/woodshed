import { describe, expect, it } from 'vitest';
import { addPin, formatTime, placePin, TimeMap, trainerSpeed, upcoming, wrapLoop } from '../src/timeline';

describe('TimeMap', () => {
  it('uses the default slope until two pins exist', () => {
    expect(new TimeMap([], 1).toTab(5)).toBe(5);
    expect(new TimeMap([{ t: 12, s: 0 }], 1).toTab(15)).toBe(3);
    expect(new TimeMap([{ t: 12, s: 0 }], 1).toTab(10)).toBe(-2);
  });
  it('follows tempo changes between pins, extrapolates outside, and inverts', () => {
    const map = new TimeMap([{ t: 10, s: 0 }, { t: 20, s: 20 }, { t: 40, s: 30 }], 1);
    expect(map.toTab(15)).toBe(10);
    expect(map.toTab(30)).toBe(25);
    expect(map.toTab(50)).toBe(35);
    expect(map.toTab(5)).toBe(-10);
    expect(map.slopeAt(12)).toBe(2);
    for (const t of [0, 10, 13, 20, 33, 60]) expect(map.toAudio(map.toTab(t))).toBeCloseTo(t, 9);
  });
});
describe('addPin', () => {
  it('drops pins that would make time run backwards', () => {
    const pins = [{ t: 10, s: 0 }, { t: 20, s: 20 }, { t: 40, s: 30 }];
    expect(addPin(pins, { t: 30, s: 15 })).toEqual([{ t: 10, s: 0 }, { t: 30, s: 15 }, { t: 40, s: 30 }]);
    expect(addPin(pins, { t: 20.01, s: 19 })).toEqual([{ t: 10, s: 0 }, { t: 20.01, s: 19 }, { t: 40, s: 30 }]);
  });
});
describe('loops', () => {
  const loop = { a: 10, b: 14 };
  it('wraps', () => {
    expect(wrapLoop(5, loop)).toBe(5);
    expect(wrapLoop(14, loop)).toBe(10);
    expect(wrapLoop(23, loop)).toBe(11);
    expect(wrapLoop(99, null)).toBe(99);
  });
  it('looks ahead across the loop point', () => {
    expect(upcoming(13, 2, loop)).toEqual([{ from: 13, to: 14, delay: 0 }, { from: 10, to: 11, delay: 1 }]);
    expect(upcoming(11, 1, loop)).toEqual([{ from: 11, to: 12, delay: 0 }]);
  });
});
it('trainer steps up and stops at the target', () => {
  const tr = { from: 60, to: 72, step: 5, every: 2 };
  expect([0, 1, 2, 4, 6, 20].map(n => trainerSpeed(tr, n))).toEqual([60, 60, 65, 70, 72, 72]);
});
it('formats times without rounding to 60 seconds', () => {
  expect(formatTime(59.97)).toBe('1:00.0');
  expect(formatTime(83.44)).toBe('1:23.4');
});
it('addPin keeps one pin per moment', () => expect(addPin([{ t: 0, s: 0.1 }], { t: 1.3, s: 0.1 + 1e-12 })).toEqual([{ t: 1.3, s: 0.1 + 1e-12 }]));
describe('placePin', () => {
  const pins = [{ t: 10, s: 1 }, { t: 20, s: 2 }, { t: 30, s: 3 }];
  it('moves a pin, but not past its neighbours', () => {
    expect(placePin(pins, 2, 22)).toEqual([pins[0], { t: 22, s: 2 }, pins[2]]);
    expect(placePin(pins, 2, 99)[1].t).toBeCloseTo(29.97, 6);
    expect(placePin(pins, 2, 0)[1].t).toBeCloseTo(10.03, 6);
  });
  it('adds one, taking over a pin that was meant for the same note', () => {
    expect(placePin(pins, 1.5, 14).map(p => p.t)).toEqual([10, 14, 20, 30]);
    expect(placePin(pins, 2.01, 21, 0.02)).toEqual([pins[0], { t: 21, s: 2.01 }, pins[2]]);
  });
});

describe('a point placed by auto-align', () => {
  it('counts as placed by hand once it is moved', () => expect(placePin([{ t: 1, s: 0, auto: 'sure' }, { t: 3, s: 1, auto: 'unsure' }], 1, 4, 1e-6)).toEqual([{ t: 1, s: 0, auto: 'sure' }, { t: 4, s: 1 }]));
});

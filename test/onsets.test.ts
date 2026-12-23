import { expect, it } from 'vitest';
import { findOnsets, nearest } from '../src/onsets';

it('finds each pluck within a few milliseconds, over a steady drone', () => {
  const rate = 44100, hits = [0.5, 0.8, 1.1, 1.35, 2.2], data = new Float32Array(rate * 3);
  for (let i = 0; i < data.length; i++) {
    const t = i / rate, last = hits.findLast(h => h <= t);
    data[i] = 0.05 * Math.sin(2 * Math.PI * 82 * t) + (last === undefined ? 0 : 0.5 * Math.exp(-(t - last) * 9) * Math.sin(2 * Math.PI * 330 * (t - last)));
  }
  const found = findOnsets({ length: data.length, sampleRate: rate, numberOfChannels: 1, getChannelData: () => data as Float32Array<ArrayBuffer> });
  for (const h of hits) expect(Math.abs(nearest(found, h, 1)! - h)).toBeLessThan(0.012);
  expect(found.length).toBeLessThanOrEqual(hits.length + 1); // the drone starting counts too
});
it('picks the closest within reach', () => {
  expect(nearest([1, 2, 3], 2.2, 0.5)).toBe(2);
  expect(nearest([1, 2, 3], 2.5, 0.1)).toBeNull();
  expect(nearest([], 1, 9)).toBeNull();
});

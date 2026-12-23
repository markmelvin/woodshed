import { expect, it } from 'vitest';
import { computeWave, waveBetween } from '../src/peaks';

/** 4 s at 48 kHz: silence, a quiet tone, one full-scale click at 2.5 s, a lopsided signal. */
const rate = 48000, data = Float32Array.from({ length: rate * 4 }, (_, i) => {
  const t = i / rate;
  if (i === rate * 2.5) return 0.8;
  return t < 1 ? 0 : t < 2 ? 0.4 * Math.sin(2 * Math.PI * 440 * t) : t < 3 ? 0 : i % 4 ? 0 : -0.2;
});
const wave = computeWave({ length: data.length, sampleRate: rate, numberOfChannels: 1, getChannelData: () => data as Float32Array<ArrayBuffer> });

it('matches the audio at any zoom, scaled to the loudest moment', () => {
  for (const width of [0.002, 0.02, 0.5]) {
    expect(waveBetween(wave, 0.3, 0.3 + width)).toEqual([0, 0, 0]);
    const [lo, hi, rms] = waveBetween(wave, 1.3, 1.3 + Math.max(width, 0.01));
    expect(lo).toBeCloseTo(-0.5, 1); expect(hi).toBeCloseTo(0.5, 1); expect(rms).toBeCloseTo(0.5 / Math.SQRT2, 1);
  }
});
it('never loses a single-sample peak, however far out', () => {
  expect(waveBetween(wave, 0, 4)[1]).toBeCloseTo(1, 5);
  expect(waveBetween(wave, 2.4995, 2.501)[1]).toBeCloseTo(1, 5);
  expect(waveBetween(wave, 2.51, 2.6)[1]).toBe(0);
});
it('keeps the two halves separate', () => {
  const [lo, hi] = waveBetween(wave, 3.2, 3.8);
  expect(lo).toBeCloseTo(-0.25, 5); expect(hi).toBe(0);
});
it('is quiet past the end', () => expect(waveBetween(wave, 5, 6)).toEqual([0, 0, 0]));

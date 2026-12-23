import { expect, it } from 'vitest';
import { audibleRange, wavBlob } from '../src/engine/pcm';

const frames = (n: number, loudFrom = n, loudTo = n) => Int16Array.from({ length: n * 2 }, (_, i) => (i >> 1 >= loudFrom && i >> 1 < loudTo ? 5000 : 3));
it('trims silence but keeps 0.3 s either side', () => {
  expect(audibleRange(frames(10000, 4000, 6000), 1000)).toEqual({ from: 3700, to: 6300 });
  expect(audibleRange(frames(100, 10, 90), 1000)).toEqual({ from: 0, to: 100 });
  expect(audibleRange(frames(100), 1000)).toBeNull();
  expect(audibleRange(new Int16Array(0), 1000)).toBeNull();
});
it('writes only the trimmed samples to the WAV', async () => {
  const blob = wavBlob(frames(100, 0, 100).subarray(20, 60), 48000);
  const view = new DataView(await blob.arrayBuffer());
  expect([blob.size, view.getUint32(40, true), view.getUint32(24, true), view.getUint16(22, true), view.getInt16(44, true)]).toEqual([124, 80, 48000, 2, 5000]);
});

/** Interleaved 16-bit stereo helpers for recordings. */

/** The frames between the first and last audible sound (above about −54 dB), with a little room either side. Null if all silent. */
export function audibleRange(pcm: Int16Array, rate: number): { from: number; to: number } | null {
  const loud = (i: number) => Math.abs(pcm[i]) > 65;
  let a = 0, b = pcm.length - 1;
  while (a < pcm.length && !loud(a)) a++;
  if (a === pcm.length) return null;
  while (!loud(b)) b--;
  const pad = Math.round(rate * 0.3);
  return { from: Math.max(0, (a >> 1) - pad), to: Math.min(pcm.length >> 1, (b >> 1) + 1 + pad) };
}

export function wavBlob(pcm: Int16Array<ArrayBuffer>, rate: number): Blob {
  const head = new DataView(new ArrayBuffer(44)), bytes = pcm.byteLength;
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) head.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); head.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 2, true);
  head.setUint32(24, rate, true); head.setUint32(28, rate * 4, true); head.setUint16(32, 4, true); head.setUint16(34, 16, true);
  text(36, 'data'); head.setUint32(40, bytes, true);
  return new Blob([head, pcm], { type: 'audio/wav' });
}

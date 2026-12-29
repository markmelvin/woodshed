import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { pack, retime, unpack } from '../src/bundle';
import { fingerprint, matchRecordings } from '../src/match';
import { newSong } from '../src/store';

/** Irregular decaying bursts over noise, the way a drum part would look. */
function recording(seconds: number, { rate = 22050, start = 0, k = 1, gain = 1, noise = 0.01, seed = 1 } = {}) {
  let r = seed; const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const hits: number[] = []; for (let t = 0.3; t < 60; t += 0.12 + Math.floor(rand() * 4) * 0.13) hits.push(t);
  const data = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < data.length; i++) data[i] = noise * (Math.random() - 0.5);
  for (const h of hits) { const at = Math.round((h * k + start) * rate); for (let i = Math.max(0, -at); i < rate * 0.1 && at + i < data.length; i++) data[at + i] += gain * Math.exp(-i / rate * 40) * Math.sin(i * 0.3); }
  return { length: data.length, sampleRate: rate, numberOfChannels: 1, getChannelData: () => data } as unknown as AudioBuffer;
}
const print = (...a: Parameters<typeof recording>) => fingerprint(recording(...a));

describe('matchRecordings', () => {
  const original = print(50);
  it('finds the offset of another copy, louder, noisier and at another sample rate', () => {
    for (const start of [2.37, -1.8]) expect(matchRecordings(original, print(48, { start, rate: 24000, gain: 0.3, noise: 0.03 }))!.offset).toBeCloseTo(start, 1);
  });
  it('follows a copy that runs slightly fast', () => {
    const fit = matchRecordings(original, print(52, { start: 1, k: 1.004 }))!;
    expect(20 * fit.k + fit.offset).toBeCloseTo(21.08, 1);
    expect(45 * fit.k + fit.offset).toBeCloseTo(46.18, 1);
  });
  it('rejects a different song', () => { for (const seed of [7, 99, 1234]) expect(matchRecordings(original, print(50, { seed }))).toBeNull(); });
});

const TAB = Array(6).fill('e|--0--2--3--5--|').join('\n');
const song = () => newSong({ id: 'x', origin: 'o1', title: 'Ünï "song"', kind: 'file', speed: 80, semitones: -2, loop: { a: 1, b: 2 }, sections: [{ a: 3, b: 5, name: 'Solo' }],
  lyrics: [{ t: 2, text: 'First' }, { t: null, text: 'Second' }],
  tab: { kind: 'text', name: 'Pasted tab', data: TAB, track: -1, pins: [{ t: 1, s: 0 }, { t: 9, s: 0.5, auto: 'unsure' }], repeats: [{ from: 0, to: 0, times: 2 }], replays: [] } });

describe('song files', () => {
  it('carry everything there and back', async () => {
    const sound = new File([new Uint8Array([1, 2, 3, 4])], 'take.mp3', { type: 'audio/mpeg' }), out = await unpack(await pack(song(), new Uint8Array([5, 6]), sound));
    const { id, opened, ...rest } = out.song, { id: _i, opened: _o, ...sent } = song();
    expect(rest).toEqual({ ...sent, videoId: undefined });
    expect(id).not.toBe('x'); expect(opened).toBeGreaterThan(0);
    expect([out.audio!.name, out.audio!.type, [...new Uint8Array(await out.audio!.arrayBuffer())], [...out.print!]]).toEqual(['take.mp3', 'audio/mpeg', [1, 2, 3, 4], [5, 6]]);
    const bare = await unpack(await pack(song(), new Uint8Array([5]), null)); expect(bare.audio).toBeNull();
    const score = song(); score.tab = { kind: 'score', name: 'a.gp', data: new Uint8Array([9, 8]), track: 2, pins: [] }; score.tabs = [score.tab];
    expect((await unpack(await pack(score, null, null))).song.tab).toEqual(score.tab);
  });
  it('carry several parts and which one was open', async () => {
    const s = song(), bass = { ...s.tab!, part: 'Bass', heard: true, own: true, chords: true, shift: -1, data: Array(4).fill('G|--0--2--3--5--|').join('\n') };
    s.tabs = [{ ...s.tab!, part: 'Guitar' }, { kind: 'score', name: 'b.gp', data: new Uint8Array([1, 2]), track: 1, pins: [] }, bass]; s.tab = bass;
    const out = (await unpack(await pack(s, null, null))).song;
    expect(out.tabs).toEqual(s.tabs); expect(out.tab).toBe(out.tabs[2]);
    retime(out, { k: 1, offset: 2 }); expect(out.tabs[0].pins[0].t).toBe(3); expect(out.tab!.pins[0].t).toBe(3);
  });
  it('refuse nonsense and tame bad values', async () => {
    await expect(unpack(new Blob(['hello']))).rejects.toThrow('not a Woodshed');
    const make = (info: unknown, extra = {}) => new Blob([zipSync({ 'song.json': strToU8(JSON.stringify(info)), ...extra }) as Uint8Array<ArrayBuffer>]);
    await expect(unpack(make({ format: 'other' }))).rejects.toThrow('not a Woodshed');
    await expect(unpack(make({ format: 'woodshed', version: 9, song: {} }))).rejects.toThrow('newer');
    const { song: s } = await unpack(make({ format: 'woodshed', version: 1, song: { speed: 9e9, semitones: 'x', loop: { a: 5, b: 1 }, sections: [3, { a: 0, b: 1 }], title: {} },
      tab: { pins: [{ t: 2, s: 1 }, { t: 1, s: 2 }, { t: 'a', s: 3 }], repeats: [{ from: 0, to: 40, times: 3 }], replays: [] } }, { 'tab.txt': strToU8(TAB) }));
    expect([s.speed, s.semitones, s.loop, s.title, s.sections.length, s.tab!.pins.length, s.tab!.repeats!.length]).toEqual([150, 0, null, 'Shared song', 1, 1, 0]);
  });
  it('move onto another recording', () => {
    const s = song(); retime(s, { k: 1, offset: -1.5 });
    expect([s.loop, s.sections[0].a, s.tab!.pins.map(p => p.t), s.lyrics!.map(l => l.t)]).toEqual([{ a: 0, b: 0.5 }, 1.5, [-0.5, 7.5], [0.5, null]]);
  });
});

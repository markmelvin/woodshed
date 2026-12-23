import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { YTCore } from '../src/engine/yt-core';

/** Stand-in for YouTube's player, so ads can be played on demand. */
const yt = { state: 5, time: 0, seeks: [] as number[], events: {} as Record<string, (e?: unknown) => void> };
class FakePlayer {
  constructor(_el: unknown, opts: { events: typeof yt.events }) { yt.events = opts.events; queueMicrotask(() => opts.events.onReady()); }
  playVideo() {} pauseVideo() {} setPlaybackRate() {} getPlaybackRate() { return 1; }
  seekTo(t: number) { yt.seeks.push(t); yt.time = t; }
  getCurrentTime() { return yt.time; } getDuration() { return 200; } getPlayerState() { return yt.state; }
}
const enter = (state: number, time: number) => { yt.state = state; yt.time = time; yt.events.onStateChange(); };

let core: YTCore;
beforeEach(async () => {
  Object.assign(yt, { state: 5, time: 0, seeks: [] });
  const win = { YT: { Player: FakePlayer } } as unknown as Window;
  vi.stubGlobal('window', win);
  vi.stubGlobal('location', { origin: 'http://localhost' });
  vi.stubGlobal('document', { createElement: () => ({}), head: { append: () => queueMicrotask(() => win.onYouTubeIframeAPIReady?.()) } });
  core = await YTCore.create({ replaceChildren() {} } as unknown as HTMLElement, 'x');
});
afterEach(() => vi.unstubAllGlobals());

it('holds a jump made before Play, then starts there', () => {
  core.seek(42);
  expect(yt.seeks).toEqual([]);
  expect(core.position()).toBe(42);
  enter(1, 0);
  expect(yt.seeks).toEqual([42]);
});
it('keeps the song position through an ad before the song', () => {
  core.seek(42);
  enter(-1, 7);
  expect([core.ad, core.playing, core.position()]).toEqual([true, false, 42]);
  enter(1, 0);
  expect(core.ad).toBe(false);
  expect(yt.seeks).toEqual([42]);
});
it('keeps the song position through an ad in the middle', () => {
  enter(1, 0);
  yt.time = 90;
  expect(core.position()).toBeCloseTo(90, 1);
  enter(-1, 3);
  expect(core.position()).toBeCloseTo(90, 1);
  enter(1, 0);
  expect(yt.seeks[0]).toBeCloseTo(90, 1);
});

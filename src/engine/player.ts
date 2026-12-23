import type { Loop } from '../timeline';

/** What the UI drives, whether the sound comes from a file or from YouTube. Times are seconds in the recording. */
export interface Player {
  readonly duration: number;
  readonly playing: boolean;
  readonly speed: number;
  /** An ad is playing instead of the song. */
  readonly ad?: boolean;
  /** The position being heard right now. */
  position(): number;
  play(): void;
  pause(): void;
  seek(t: number): void;
  /** 1 = original speed */
  setSpeed(rate: number): void;
  setPitch(semitones: number): void;
  setLoop(loop: Loop | null): void;
  setVolume(v: number): void;
  /** Called whenever playing/duration/speed may have changed. */
  onchange: () => void;
  destroy(): void;
}

let ctx: AudioContext | undefined;
export function audioContext(): AudioContext {
  ctx ??= new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

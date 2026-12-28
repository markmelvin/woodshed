import { audioContext } from '../engine/player';
import type { Player } from '../engine/player';
import { upcoming, type Loop, type TimeMap } from '../timeline';
import type { GuideNote } from './tabview';

/** Index of the first note at or after a position. */
function firstAt(notes: GuideNote[], s: number): number {
  let lo = 0, hi = notes.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (notes[mid].s < s) lo = mid + 1; else hi = mid; }
  return lo;
}

/** Plucks the tab's notes in time with the recording, at whatever speed and pitch it is playing. */
export class Guide {
  enabled = false;
  volume = 0.5;
  private readonly plucks = new Map<number, AudioBuffer>();
  private voices: { src: AudioBufferSourceNode; gain: GainNode }[] = [];
  /** Recorded time already scheduled, measured along playback rather than song position. */
  private scheduled = 0;
  private lastPos = 0;
  private played = 0;

  /** Drops queued notes; call on seek, pause, speed, pitch, loop or sync changes. */
  reset(): void {
    const now = audioContext().currentTime;
    for (const v of this.voices) { v.gain.gain.cancelScheduledValues(now); v.gain.gain.setTargetAtTime(0, now, 0.01); v.src.stop(now + 0.06); }
    this.voices = [];
    this.scheduled = this.played = 0;
  }

  tick(player: Player, notes: GuideNote[], map: TimeMap, loop: Loop | null, pitch: number): void {
    if (!this.enabled || !player.playing || !notes.length) return;
    const ctx = audioContext(), pos = player.position(), speed = player.speed;
    let moved = pos - this.lastPos;
    if (moved < 0 && loop) moved += loop.b - loop.a;
    this.lastPos = pos;
    if (this.scheduled === 0) moved = 0;
    if (moved < -0.1 || moved > 1) { this.reset(); return; }
    this.played += moved;
    const ahead = 0.25 * speed;
    for (const w of upcoming(pos, ahead, loop)) {
      for (let i = firstAt(notes, map.toTab(w.from) - 0.001); i < notes.length; i++) {
        const n = notes[i], t = map.toAudio(n.s);
        if (t >= w.to) break;
        if (t < w.from) continue;
        const wait = w.delay + t - w.from;
        if (this.played + wait < this.scheduled) continue;
        this.pluck(ctx, n, ctx.currentTime - (ctx.outputLatency || 0) + wait / speed, n.len / map.slopeAt(t) / speed, pitch);
      }
    }
    this.scheduled = Math.max(this.scheduled, this.played + ahead);
  }

  private pluck(ctx: AudioContext, n: GuideNote, when: number, length: number, pitch: number): void {
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = this.buffer(ctx, n.key);
    src.playbackRate.value = 2 ** (pitch / 12);
    const start = Math.max(ctx.currentTime, when), end = start + Math.min(2, Math.max(0.08, length));
    gain.gain.setValueAtTime(this.volume * (0.5 + n.velocity / 254), start);
    gain.gain.setTargetAtTime(0, end, 0.04);
    src.connect(gain).connect(ctx.destination);
    src.start(start);
    src.stop(end + 0.3);
    const voice = { src, gain };
    this.voices.push(voice);
    src.onended = () => { gain.disconnect(); this.voices = this.voices.filter(v => v !== voice); };
  }

  /** Karplus-Strong string, rendered once per key. The fractional delay keeps high notes in tune. */
  private buffer(ctx: AudioContext, key: number): AudioBuffer {
    let buf = this.plucks.get(key);
    if (buf) return buf;
    const rate = ctx.sampleRate, period = rate / (440 * 2 ** ((key - 69) / 12)) - 0.5;
    const n = Math.floor(period), frac = period - n;
    buf = ctx.createBuffer(1, rate * 2.4, rate);
    const out = buf.getChannelData(0);
    let low = 0;
    for (let i = 0; i < out.length; i++) {
      if (i <= n + 1) { low += 0.5 * (Math.random() * 2 - 1 - low); out[i] = low; continue; }
      const a = out[i - n] * (1 - frac) + out[i - n - 1] * frac;
      const b = out[i - n - 1] * (1 - frac) + (i - n - 2 >= 0 ? out[i - n - 2] : 0) * frac;
      out[i] = 0.498 * (a + b);
    }
    this.plucks.set(key, buf);
    return buf;
  }
}

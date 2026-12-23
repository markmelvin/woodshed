import { wrapLoop, type Loop } from '../timeline';
import { audioContext, type Player } from './player';
import { createStretch, type StretchNode } from './stretch';

/** From context time `out`, the recording plays from `input` at `rate`. Mirrors the stretch node's own schedule. */
interface Segment { out: number; input: number; rate: number; active: boolean }

/** Changes are scheduled slightly ahead so the stretcher can compensate for its own latency. */
const LEAD = 0.08;

/** Plays a decoded file with independent speed and pitch, looping sample-accurately in the audio thread. */
export class FilePlayer implements Player {
  onchange = () => {};
  playing = false;
  speed = 1;
  private semitones = 0;
  private loop: Loop | null = null;
  private segments: Segment[] = [{ out: 0, input: 0, rate: 1, active: false }];
  private readonly gain: GainNode;
  private readonly endTimer: number;

  static async create(buffer: AudioBuffer): Promise<FilePlayer> {
    const ctx = audioContext();
    const node = await createStretch(ctx);
    const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c).slice());
    await node.addBuffers(channels, channels.map(c => c.buffer));
    return new FilePlayer(ctx, node, buffer.duration);
  }

  private constructor(private readonly ctx: AudioContext, private readonly node: StretchNode, readonly duration: number) {
    this.gain = ctx.createGain();
    node.connect(this.gain).connect(ctx.destination);
    this.endTimer = window.setInterval(() => { if (this.playing && this.position() >= this.duration) this.pause(); }, 50);
  }

  private at(time: number): number {
    const seg = this.segments.findLast(s => s.out <= time) ?? this.segments[0];
    if (!seg.active) return seg.input;
    return Math.min(this.duration, wrapLoop(seg.input + Math.max(0, time - seg.out) * seg.rate, this.loop));
  }

  position(): number { return this.at(this.ctx.currentTime - (this.ctx.outputLatency || 0)); }

  /** Where playback stands for a new command: the queued seek if one has not landed yet, else what is being heard. */
  private standing(): number {
    const last = this.segments[this.segments.length - 1];
    return last.out > this.ctx.currentTime ? last.input : this.position();
  }

  private apply(input?: number): void {
    const now = this.ctx.currentTime, out = now + LEAD;
    const from = Math.min(this.duration, Math.max(0, input ?? this.at(out)));
    const seg: Segment = { out, input: from, rate: this.speed, active: this.playing };
    const heard = this.segments.findLast(s => s.out <= now - 0.5);
    this.segments = [...this.segments.filter(s => s.out < now && (!heard || s.out >= heard.out)), seg];
    void this.node.schedule({
      output: out, input: from, rate: this.speed, active: this.playing, semitones: this.semitones,
      loopStart: this.loop?.a ?? 0, loopEnd: this.loop?.b ?? 0,
    });
  }

  play(): void {
    void this.ctx.resume();
    const pos = this.standing();
    this.playing = true;
    this.apply(pos >= this.duration - 0.05 ? (this.loop?.a ?? 0) : pos);
    this.onchange();
  }
  pause(): void {
    const pos = this.standing();
    this.playing = false;
    this.apply(pos);
    this.onchange();
  }
  seek(t: number): void { this.apply(this.loop && t >= this.loop.b ? this.loop.a : t); }
  setSpeed(rate: number): void { const pos = this.at(this.ctx.currentTime + LEAD); this.speed = rate; this.apply(pos); this.onchange(); }
  setPitch(semitones: number): void { this.semitones = semitones; this.apply(); }
  setLoop(loop: Loop | null): void {
    const pos = this.at(this.ctx.currentTime + LEAD);
    this.loop = loop;
    this.apply(loop && pos >= loop.b ? loop.a : pos);
  }
  setVolume(v: number): void { this.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
  destroy(): void {
    clearInterval(this.endTimer);
    this.playing = false;
    this.node.disconnect();
    this.gain.disconnect();
    this.node.port.close();
  }
}

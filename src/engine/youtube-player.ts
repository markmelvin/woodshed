import type { Loop } from '../timeline';
import { audioContext, type Player } from './player';
import { createStretch, type StretchNode } from './stretch';
import { YTCore } from './yt-core';

export interface PlayerWindow extends Window { woodshedCore?: Promise<YTCore> }

export const canRetune = (): boolean =>
  !!navigator.mediaDevices?.getDisplayMedia &&
  'suppressLocalAudioPlayback' in navigator.mediaDevices.getSupportedConstraints();

/**
 * Plays through YouTube's own player, which handles speed. A page cannot read that audio, so to
 * change pitch the video moves to its own window, the user shares that tab's sound, and the
 * (locally muted) capture is pitch-shifted here. Nothing is downloaded or stored.
 */
export class YouTubePlayer implements Player {
  onchange = () => {};
  onerror = (_message: string) => {};
  /** Fired when retuning ends because the window closed or sharing stopped. */
  onretuneend = () => {};
  private semitones = 0;
  private loop: Loop | null = null;
  private volume = 1;
  private wanted = 1;
  private popup: PlayerWindow | null = null;
  private live: { stream: MediaStream; source: MediaStreamAudioSourceNode; node: StretchNode; gain: GainNode; latency: number } | null = null;
  private readonly timer: number;
  private loopHold = 0;

  static async create(host: HTMLElement, videoId: string): Promise<YouTubePlayer> {
    return new YouTubePlayer(host, videoId, await YTCore.create(host, videoId));
  }
  private constructor(private readonly host: HTMLElement, private readonly videoId: string, private core: YTCore) {
    this.adopt(core);
    this.timer = window.setInterval(() => this.tick(), 25);
  }

  private adopt(core: YTCore): void {
    this.core = core;
    core.onchange = () => this.onchange();
    core.onerror = m => this.onerror(m);
    core.setRate(this.wanted);
    core.setVolume(this.live ? 1 : this.volume);
  }
  private tick(): void {
    if (this.popup?.closed) { void this.endRetune(); return; }
    if (this.loop && this.playing && performance.now() > this.loopHold && this.core.position() >= this.loop.b) {
      this.loopHold = performance.now() + 300;
      this.core.seek(this.loop.a);
    }
  }

  get duration(): number { return this.core.duration; }
  get playing(): boolean { return this.core.playing; }
  get ad(): boolean { return this.core.ad; }
  get speed(): number { return this.core.rate; }
  get retuning(): boolean { return !!this.live; }
  position(): number { return Math.max(0, this.core.position() - (this.live?.latency ?? 0) * this.speed); }
  play(): void { if (this.live) void audioContext().resume(); this.core.play(); }
  pause(): void { this.core.pause(); }
  seek(t: number): void { this.core.seek(t); }
  setSpeed(rate: number): void {
    // The API lists only 25% steps, but the player honours 5% ones.
    this.wanted = Math.round(rate * 20) / 20;
    this.core.setRate(this.wanted);
  }
  setPitch(semitones: number): void {
    this.semitones = semitones;
    void this.live?.node.schedule({ active: true, semitones });
  }
  setLoop(loop: Loop | null): void {
    this.loop = loop;
    if (loop && this.core.position() >= loop.b) this.core.seek(loop.a);
  }
  setVolume(v: number): void {
    this.volume = v;
    if (this.live) this.live.gain.gain.setTargetAtTime(v, audioContext().currentTime, 0.02);
    else this.core.setVolume(v);
  }

  /** Step 1 of retuning (needs a click: opens a window). */
  async openWindow(): Promise<void> {
    if (this.popup && !this.popup.closed) { this.popup.focus(); return; }
    const popup = window.open(`./player.html?v=${this.videoId}`, 'woodshed-player', 'popup,width=560,height=400') as PlayerWindow | null;
    if (!popup) throw new Error('Your browser blocked the player window. Allow pop-ups for this site and try again.');
    const at = this.core.position();
    this.core.pause();
    for (let i = 0; i < 150 && !popup.woodshedCore; i++) {
      if (popup.closed) throw new Error('The player window was closed.');
      await new Promise(r => setTimeout(r, 100));
    }
    if (!popup.woodshedCore) throw new Error('The player window did not load.');
    const core = await popup.woodshedCore;
    this.popup = popup;
    this.core.onchange = () => {};
    this.core.destroy();
    this.adopt(core);
    core.seek(at);
    core.pause();
    this.onchange();
  }

  /** Step 2 (needs its own click: asks to share the tab's sound). */
  async capture(): Promise<void> {
    const options = {
      video: { width: 160, height: 90, frameRate: 1 },
      audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      selfBrowserSurface: 'exclude', systemAudio: 'exclude', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude',
    };
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions); }
    catch { throw new Error('Sharing was cancelled, so the pitch is unchanged.'); }
    const track = stream.getAudioTracks()[0];
    if (!track) {
      stream.getTracks().forEach(t => t.stop());
      throw new Error('That share had no sound. Pick the “Woodshed player” tab and leave “Also share tab audio” on.');
    }
    const ctx = audioContext();
    await ctx.resume();
    const node = await createStretch(ctx), gain = ctx.createGain();
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    source.connect(node).connect(gain).connect(ctx.destination);
    gain.gain.value = this.volume;
    await node.schedule({ active: true, semitones: this.semitones });
    this.live = { stream, source, node, gain, latency: await node.latency() + (ctx.outputLatency || 0) };
    this.core.setVolume(1);
    track.addEventListener('ended', () => void this.endRetune());
    this.onchange();
  }

  /** Puts the video back in the page at its original pitch. */
  async endRetune(): Promise<void> {
    if (!this.popup) return;
    const popup = this.popup;
    this.popup = null;
    this.stopLive();
    let at = 0;
    if (!popup.closed) { at = this.core.position(); popup.close(); }
    this.onretuneend();
    try {
      this.adopt(await YTCore.create(this.host, this.videoId));
      if (at) { this.core.seek(at); this.core.pause(); }
    } catch (e) { this.onerror((e as Error).message); }
    this.onchange();
  }
  private stopLive(): void {
    if (!this.live) return;
    this.live.stream.getTracks().forEach(t => t.stop());
    this.live.source.disconnect();
    this.live.node.disconnect();
    this.live.gain.disconnect();
    this.live = null;
  }
  destroy(): void {
    clearInterval(this.timer);
    this.stopLive();
    if (this.popup) this.popup.close(); else this.core.destroy();
    this.popup = null;
    this.host.replaceChildren();
  }
}

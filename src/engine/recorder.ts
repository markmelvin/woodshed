import { audioContext } from './player';
import { audibleRange, wavBlob } from './pcm';

/** A 16-bit stereo recording this long is about 220 MB, near what a browser can comfortably decode and keep. */
export const MAX_MINUTES = 20;

export const canRecord = (): boolean => !!navigator.mediaDevices?.getDisplayMedia;

/** Records whatever a shared tab, window or screen is playing. The browser shares sound only alongside a picture, which is ignored. */
export class Recorder {
  /** Loudest sample since last read, 0–1. */
  private peak = 0;
  private frames = 0;
  private readonly chunks: Int16Array[] = [];
  /** Sharing was stopped from the browser's own bar, or the time limit was reached. */
  onend = () => {};

  static async start(): Promise<Recorder> {
    const ctx = audioContext();
    const options = {
      video: { width: 160, height: 90, frameRate: 1 },
      audio: { channelCount: 2, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include', windowAudio: 'window', monitorTypeSurfaces: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude',
    };
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions); }
    catch { throw new Error('Nothing was shared, so there is nothing to record.'); }
    const track = stream.getAudioTracks()[0];
    try {
      if (!track) throw new Error('That share had no sound. Choose “Entire screen” and switch on “Share with system audio”, or choose a browser tab with its audio on.');
      await ctx.resume();
      await ctx.audioWorklet.addModule(new URL('./recorder-worklet.js', document.baseURI));
      return new Recorder(ctx, stream, track);
    } catch (e) { stream.getTracks().forEach(t => t.stop()); throw e; }
  }

  private readonly source: MediaStreamAudioSourceNode;
  private readonly node: AudioWorkletNode;
  private constructor(private readonly ctx: AudioContext, private readonly stream: MediaStream, track: MediaStreamTrack) {
    this.source = ctx.createMediaStreamSource(new MediaStream([track]));
    this.node = new AudioWorkletNode(ctx, 'woodshed-recorder', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
    this.node.port.onmessage = e => this.receive(e.data as Int16Array);
    this.source.connect(this.node);
    track.addEventListener('ended', () => this.onend());
  }
  private receive(chunk: Int16Array): void {
    this.chunks.push(chunk);
    this.frames += chunk.length / 2;
    for (const v of chunk) { const a = Math.abs(v) / 32767; if (a > this.peak) this.peak = a; }
    if (this.seconds >= MAX_MINUTES * 60) this.onend();
  }
  get seconds(): number { return this.frames / this.ctx.sampleRate; }
  takePeak(): number { const p = this.peak; this.peak = 0; return p; }

  cancel(): void {
    this.onend = () => {};
    this.source.disconnect();
    this.node.port.onmessage = null;
    this.node.port.close();
    this.stream.getTracks().forEach(t => t.stop());
  }
  /** Ends the recording and trims the silence around it. */
  async finish(): Promise<Blob> {
    this.onend = () => {};
    await new Promise<void>(resolve => {
      this.node.port.onmessage = e => { if (e.data === 'end') resolve(); else this.receive(e.data as Int16Array); };
      this.node.port.postMessage('flush');
    });
    this.cancel();
    const pcm = new Int16Array(this.frames * 2);
    let at = 0;
    for (const c of this.chunks) { pcm.set(c, at); at += c.length; }
    this.chunks.length = 0;
    const range = audibleRange(pcm, this.ctx.sampleRate);
    if (!range) throw new Error('The recording was silent. Check that the music was playing, and that “Share with system audio” (or tab audio) was on.');
    return wavBlob(pcm.subarray(range.from * 2, range.to * 2), this.ctx.sampleRate);
  }
}

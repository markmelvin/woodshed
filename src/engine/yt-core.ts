/** Thin wrapper over the YouTube IFrame player. Also runs inside the separate player window (player.html). */
interface YTApi {
  playVideo(): void; pauseVideo(): void; seekTo(t: number, allowAhead: boolean): void;
  setPlaybackRate(r: number): void; getPlaybackRate(): number;
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number; setVolume(v: number): void; unMute(): void;
  destroy(): void;
}
declare global {
  interface Window { YT?: { Player: new (el: HTMLElement, opts: unknown) => YTApi }; onYouTubeIframeAPIReady?: () => void }
}

let apiPromise: Promise<void> | undefined;
function loadApi(): Promise<void> {
  apiPromise ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve();
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { apiPromise = undefined; reject(new Error('Could not load the YouTube player. Check your connection or ad blocker.')); };
    document.head.append(s);
  });
  return apiPromise;
}

const ERRORS: Record<number, string> = {
  2: 'That YouTube link is not valid.',
  100: 'That video was removed or is private.',
  101: 'The owner of that video does not allow it to play on other sites.',
  150: 'The owner of that video does not allow it to play on other sites.',
};

export class YTCore {
  onchange = () => {};
  onerror = (_message: string) => {};
  private anchor = { raw: 0, at: 0 };
  /** Where the song should be. The player loses this if it has not started yet or an ad runs, so it is put back afterwards. */
  private held = 0;
  private restore = false;
  private started = false;
  private pendingSeek: { t: number; until: number } | null = null;

  static async create(host: HTMLElement, videoId: string): Promise<YTCore> {
    await loadApi();
    const slot = document.createElement('div');
    host.replaceChildren(slot);
    return new Promise((resolve, reject) => {
      let core: YTCore | undefined;
      const api: YTApi = new window.YT!.Player(slot, {
        videoId, width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => { core = new YTCore(api); resolve(core); },
          onStateChange: () => { core?.stateChanged(); core?.onchange(); },
          onPlaybackRateChange: () => { core?.reanchor(); core?.onchange(); },
          onError: (e: { data: number }) => {
            const message = ERRORS[e.data] ?? `YouTube could not play this video (error ${e.data}).`;
            if (core) core.onerror(message); else reject(new Error(message));
          },
        },
      });
    });
  }
  private constructor(private readonly api: YTApi) {}

  get duration(): number { return this.api.getDuration() || 0; }
  get playing(): boolean { const s = this.api.getPlayerState(); return s === 1 || s === 3; }
  get rate(): number { return this.api.getPlaybackRate(); }

  /** During an ad the player stays "unstarted" while its clock runs, and that clock is the ad's, not the song's. */
  get ad(): boolean {
    const ad = this.api.getPlayerState() === -1 && this.api.getCurrentTime() > 0.05;
    if (ad) this.restore = true;
    return ad;
  }
  private stateChanged(): void {
    if (this.api.getPlayerState() !== 1) return;
    this.started = true; // also covers a click on the video itself
    if (!this.restore) return;
    this.restore = false;
    if (Math.abs(this.api.getCurrentTime() - this.held) > 1) this.seek(this.held);
  }

  private reanchor(): void { this.anchor = { raw: this.api.getCurrentTime(), at: performance.now() }; }

  /** YouTube only refreshes its clock a few times a second, so interpolate in between. */
  position(): number {
    if (this.ad || this.restore || !this.started) return this.held;
    return this.held = this.contentPosition();
  }
  private contentPosition(): number {
    const now = performance.now(), raw = this.api.getCurrentTime();
    if (this.pendingSeek) {
      if (Math.abs(raw - this.pendingSeek.t) > 0.6 && now < this.pendingSeek.until) return this.pendingSeek.t;
      this.pendingSeek = null;
      this.anchor = { raw, at: now };
    }
    if (raw !== this.anchor.raw) this.anchor = { raw, at: now };
    if (this.api.getPlayerState() !== 1) return raw;
    return raw + Math.min(0.5, (now - this.anchor.at) / 1000) * this.rate;
  }
  play(): void { this.api.playVideo(); }
  pause(): void { this.api.pauseVideo(); }
  seek(t: number): void {
    this.held = t;
    // Seeking a video that has never played would start it, so wait for Play.
    if (!this.started) { this.restore = true; return; }
    this.pendingSeek = { t, until: performance.now() + 1500 };
    this.api.seekTo(t, true);
  }
  setRate(r: number): void { this.api.setPlaybackRate(r); }
  setVolume(v: number): void { this.api.unMute(); this.api.setVolume(Math.round(v * 100)); }
  destroy(): void { this.api.destroy(); }
}

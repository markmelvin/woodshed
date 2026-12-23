import * as alphaTab from '@coderline/alphatab';
import type { GuideNote, TabView } from './tabview';

const TICKS_PER_QUARTER = 960;

/** Collects the unrolled performance (repeats expanded) that alphaTab generates from a score. */
class Performance {
  readonly tempos: { tick: number; tempo: number; ms: number }[] = [];
  readonly raw: { track: number; tick: number; len: number; key: number; velocity: number }[] = [];
  addNote(track: number, tick: number, len: number, key: number, velocity: number): void { this.raw.push({ track, tick, len, key, velocity }); }
  addTempo(tick: number, tempo: number): void { this.tempos.push({ tick, tempo, ms: 0 }); }
  addTimeSignature(): void {} addRest(): void {} addControlChange(): void {} addProgramChange(): void {}
  addNoteBend(): void {} addBend(): void {} finishTrack(): void {} addTickShift(): void {} addMetronome(): void {}
  finish(): void {
    this.tempos.sort((a, b) => a.tick - b.tick);
    if (!this.tempos.length || this.tempos[0].tick > 0) this.tempos.unshift({ tick: 0, tempo: this.tempos[0]?.tempo ?? 120, ms: 0 });
    for (let i = 1; i < this.tempos.length; i++) {
      const p = this.tempos[i - 1];
      this.tempos[i].ms = p.ms + (this.tempos[i].tick - p.tick) * 60000 / (p.tempo * TICKS_PER_QUARTER);
    }
  }
  ms(tick: number): number {
    const t = this.tempos.findLast(x => x.tick <= tick) ?? this.tempos[0];
    return t.ms + (tick - t.tick) * 60000 / (t.tempo * TICKS_PER_QUARTER);
  }
}

/** Guitar Pro / MusicXML score. One unit = one second at the score's own tempo. */
export class ScoreTab implements TabView {
  onpick = (_s: number) => {};
  notes: GuideNote[] = [];
  shown = 0;
  readonly tracks: { index: number; name: string }[];
  private readonly api: alphaTab.AlphaTabApi;
  private readonly score;
  private readonly perf = new Performance();
  private readonly lookup;
  private seconds = 0;
  private playing = false;

  constructor(host: HTMLElement, scroller: HTMLElement, data: Uint8Array, track: number) {
    const settings = new alphaTab.Settings();
    try { this.score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, settings); }
    catch { throw new Error('That file could not be read. Use a Guitar Pro (.gp, .gpx, .gp3–.gp5) or MusicXML file.'); }
    this.tracks = this.score.tracks.map((t, index) => ({ index, name: t.name || `Track ${index + 1}` }));
    const gen = new alphaTab.midi.MidiFileGenerator(this.score, settings, this.perf);
    gen.generate();
    this.perf.finish();
    this.lookup = gen.tickLookup;

    const el = document.createElement('div');
    host.replaceChildren(el);
    this.api = new alphaTab.AlphaTabApi(el, {
      core: { fontDirectory: new URL('./font/', document.baseURI).href },
      display: { staveProfile: 'ScoreTab', scale: 0.9 },
      player: {
        playerMode: alphaTab.PlayerMode.EnabledExternalMedia, enableUserInteraction: true, enableSeekToClick: false,
        enablePlaybackRangeSelection: false, scrollElement: scroller, scrollOffsetY: -30, useSyncPoints: false,
      },
    } as alphaTab.json.SettingsJson);
    this.api.beatMouseUp.on(beat => { if (beat) this.pick(beat); });
    this.api.playerReady.on(() => {
      const output = this.api.player!.output as alphaTab.synth.IExternalMediaSynthOutput;
      const last = this.perf.raw.reduce((m, n) => Math.max(m, n.tick + n.len), 0);
      output.handler = {
        backingTrackDuration: this.perf.ms(last), playbackRate: 1, masterVolume: 1,
        seekTo() {}, play() {}, pause() {},
      };
    });
    this.showTrack(this.score.tracks[track] ? track : this.firstFretted());
  }
  private firstFretted(): number {
    const i = this.score.tracks.findIndex(t => t.staves.some(s => s.isStringed && !s.isPercussion));
    return Math.max(0, i);
  }
  /** A bar inside a repeat is played several times; choose the pass nearest to where the tab is now. */
  private pick(beat: alphaTab.model.Beat): void {
    const bar = beat.voice.bar.masterBar;
    const options = this.lookup.masterBars.filter(m => m.masterBar === bar).map(m => this.perf.ms(m.start + beat.playbackStart) / 1000);
    if (options.length) this.onpick(options.reduce((a, b) => Math.abs(b - this.seconds) < Math.abs(a - this.seconds) ? b : a));
  }
  defaultSlope(): number { return 1; }
  showTrack(index: number): void {
    this.shown = index;
    this.api.renderScore(this.score, [index]);
    this.notes = this.perf.raw.filter(n => n.track === index && !this.score.tracks[index].staves.every(s => s.isPercussion))
      .map(n => ({ s: this.perf.ms(n.tick) / 1000, len: (this.perf.ms(n.tick + n.len) - this.perf.ms(n.tick)) / 1000, key: n.key, velocity: n.velocity }))
      .sort((a, b) => a.s - b.s);
  }
  setPosition(s: number, playing: boolean, unitsPerSecond: number): void {
    this.seconds = Math.max(0, s);
    if (!this.api.isReadyForPlayback) return;
    if (playing !== this.playing) { this.playing = playing; if (playing) this.api.play(); else this.api.pause(); }
    if (Math.abs(this.api.playbackSpeed - unitsPerSecond) > 0.01) this.api.playbackSpeed = unitsPerSecond;
    (this.api.player!.output as alphaTab.synth.IExternalMediaSynthOutput).updatePosition(this.seconds * 1000);
  }
  destroy(): void { this.api.destroy(); }
}

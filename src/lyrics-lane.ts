import { lineTimes, type LyricLine } from './lyrics';
import type { Waveform } from './waveform';

/** The words on the song's time axis. Click a line to hear it, drag it to where it is sung. */
export class LyricsLane {
  onpick = (_t: number) => {};
  ondrag = (_index: number, _t: number) => {};
  ondrop = (_commit: boolean) => {};
  snap = (t: number, _reach: number) => t;
  private lines: LyricLine[] = [];
  private times: number[] = [];
  private held: { index: number; x: number; offset: number; moved: boolean } | null = null;
  private readonly g: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly wave: Waveform) {
    this.g = canvas.getContext('2d')!;
    canvas.addEventListener('pointerdown', e => {
      const index = e.button === 0 ? this.lineAt(e.offsetX) : -1;
      if (index < 0) return;
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      this.held = { index, x: e.offsetX, offset: wave.x(this.times[index]) - e.offsetX, moved: false };
    });
    canvas.addEventListener('pointermove', e => {
      const h = this.held;
      if (!h) { if (!e.buttons && this.lineAt(e.offsetX) >= 0) { e.stopImmediatePropagation(); canvas.style.cursor = 'grab'; } return; }
      e.stopImmediatePropagation();
      if (!h.moved && Math.abs(e.offsetX - h.x) < 5) return;
      h.moved = true; wave.held = true; canvas.style.cursor = 'grabbing';
      const t = wave.time(e.offsetX + h.offset), to = e.altKey ? t : this.snap(t, wave.time(e.offsetX + h.offset + 9) - t);
      this.ondrag(h.index, to);
      wave.guide = this.times[h.index];
    });
    canvas.addEventListener('pointerup', e => {
      const h = this.held;
      if (!h) return;
      e.stopImmediatePropagation();
      if (h.moved) this.end(true); else { this.held = null; this.onpick(this.times[h.index]); }
    });
    canvas.addEventListener('pointercancel', () => { if (this.held) this.end(false); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && this.held?.moved) this.end(false); });
    wave.listen(canvas);
  }
  private end(commit: boolean): void { this.held = null; this.wave.held = false; this.wave.guide = null; this.canvas.style.cursor = ''; this.ondrop(commit); }
  show(lines: LyricLine[]): void { this.lines = lines; this.times = lineTimes(lines, this.wave.duration); }
  get starts(): readonly number[] { return this.times; }
  /** The line being sung, or −1. */
  current(pos: number): number { return this.times.findLastIndex(t => t <= pos + 0.02); }
  private lineAt(x: number): number {
    const i = this.times.findLastIndex(t => this.wave.x(t) <= x + 4);
    if (i < 0 || !this.lines[i].text) return -1;
    this.font(i);
    return x <= this.wave.x(this.times[i]) + this.g.measureText(this.lines[i].text).width + 14 ? i : -1;
  }
  private font(i: number, now = -1): void { this.g.font = `${this.lines[i].t === null ? 'italic ' : ''}${i === now ? 700 : 500} 15px system-ui, sans-serif`; }

  draw(pos: number): void {
    const { canvas, g, wave } = this, dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#1d2420'; g.fillRect(0, 0, w, h);
    if (!wave.duration || !w) return;
    if (wave.loop) { g.fillStyle = 'rgba(224,165,38,.16)'; g.fillRect(wave.x(wave.loop.a), 0, wave.x(wave.loop.b) - wave.x(wave.loop.a), h); }
    const now = this.current(pos);
    g.textBaseline = 'middle';
    for (let i = 0; i < this.lines.length; i++) {
      const x = wave.x(this.times[i]), next = i + 1 < this.lines.length ? wave.x(this.times[i + 1]) : Infinity, { text, t } = this.lines[i];
      if (x > w || next < 0 || !text) continue;
      const room = Math.min(next, w) - x;
      if (i === now) { g.fillStyle = '#35423b'; g.fillRect(x, 0, Math.max(2, room), h); }
      g.fillStyle = t === null ? '#5c6b63' : '#e0a526'; g.fillRect(x, 0, 2, h);
      if (room < 14) continue;
      this.font(i, now);
      // A line stays readable while it scrolls out on the left.
      const width = g.measureText(text).width, left = Math.max(x + 8, Math.min(8, next - width - 8));
      g.save(); g.beginPath(); g.rect(x + 3, 0, next - x - 6, h); g.clip();
      g.fillStyle = i === now ? '#fff' : t === null ? '#8a978f' : i < now ? '#a5e3c6' : '#dfe6e1';
      g.fillText(text, left, h / 2 + 1);
      g.restore();
    }
    if (wave.guide !== null) { g.fillStyle = '#fff'; g.fillRect(wave.x(wave.guide) - 0.5, 0, 1, h); }
    g.fillStyle = '#fff'; g.fillRect(wave.x(pos) - 1, 0, 2, h);
  }
}

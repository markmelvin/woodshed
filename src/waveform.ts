import { waveBetween, type Wave } from './peaks';
import { formatTime, type Loop } from './timeline';

const RULER = 18;
const PLAYED = { peak: '#4f9476', body: '#a5e3c6' }, AHEAD = { peak: '#56655d', body: '#9aaaa1' };
const MIN_SECONDS = 1;
/** Where the playhead stays while the zoomed view scrolls past it. */
const HEAD = 0.3;

/** Zoomable song timeline with a whole-song overview. Click to seek, drag to loop, drag a loop edge to adjust it. */
export class Waveform {
  onseek = (_t: number) => {};
  onloop = (_loop: Loop) => {};
  onzoom = () => {};
  duration = 0;
  wave: Wave | null = null;
  loop: Loop | null = null;
  pins: number[] = [];
  /** A time to line up against, marked while a tab note is dragged. */
  guide: number | null = null;
  /** Something else is being dragged, so keep the view still. */
  held = false;
  private view = { a: 0, b: 0 };
  private drag: { x: number; t: number; edge: 'a' | 'b' | null; moved: boolean } | null = null;
  private playhead = 0;
  private drawnAt = 0;
  /** Looking elsewhere while the song plays should not be yanked straight back. */
  private browsingUntil = 0;
  private readonly main: Layer;
  private readonly whole: Layer;

  constructor(private readonly canvas: HTMLCanvasElement, overview: HTMLCanvasElement) {
    this.main = new Layer(canvas, RULER);
    this.whole = new Layer(overview, 0);
    this.listen(canvas);

    let from: number | null = null, moved = false;
    const at = (e: PointerEvent) => e.offsetX / overview.clientWidth * this.duration;
    overview.addEventListener('pointerdown', e => { if (this.duration && e.button === 0) { overview.setPointerCapture(e.pointerId); from = e.offsetX; moved = false; } });
    overview.addEventListener('pointermove', e => {
      if (from === null) return;
      if (Math.abs(e.offsetX - from) > 4) moved = true;
      if (moved) { this.browse(); this.centre(at(e)); }
    });
    overview.addEventListener('pointerup', e => {
      if (from !== null && !moved) { const t = e.offsetX < 8 ? 0 : at(e); this.centre(t); this.onseek(t); }
      from = null;
    });
    overview.addEventListener('pointercancel', () => { from = null; });
  }
  /** Click, drag and wheel on a canvas that shows this time range. */
  listen(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', e => {
      if (!this.duration || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      this.drag = { x: e.offsetX, t: this.time(e.offsetX), edge: this.edgeAt(e.offsetX), moved: false };
    });
    canvas.addEventListener('pointermove', e => {
      if (!this.drag) { canvas.style.cursor = this.edgeAt(e.offsetX) ? 'ew-resize' : 'text'; return; }
      if (Math.abs(e.offsetX - this.drag.x) > 5) this.drag.moved = true;
      if (this.drag.moved) this.loop = this.dragged(e.offsetX);
    });
    canvas.addEventListener('pointerup', e => {
      const d = this.drag;
      if (!d) return;
      // The first few pixels mean the very start, which is otherwise hard to hit.
      if (!d.moved) this.onseek(this.x(d.t) - this.x(0) < 8 ? 0 : d.t);
      else { const l = this.dragged(e.offsetX); if (l.b - l.a >= 0.1) this.onloop(l); }
      this.drag = null;
    });
    canvas.addEventListener('pointercancel', () => { this.drag = null; });
    canvas.addEventListener('wheel', e => {
      if (!this.duration) return;
      e.preventDefault();
      this.browse();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.pan(e.deltaX / canvas.clientWidth * this.span);
      else this.zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), this.time(e.offsetX)); // ctrl = trackpad pinch
    }, { passive: false });
  }

  get range(): Readonly<Loop> { return this.view; }
  private get span(): number { return this.view.b - this.view.a; }
  get zoomed(): boolean { return this.span < this.duration - 0.01; }
  get atClosest(): boolean { return this.span <= Math.min(MIN_SECONDS, this.duration) + 0.001; }
  private browse(): void { this.browsingUntil = performance.now() + 4000; }

  setDuration(d: number): void { if (Math.abs(d - this.duration) > 0.01) { this.duration = d; this.view = { a: 0, b: d }; this.onzoom(); } }
  /** factor below 1 zooms in. Without `around`, keeps the playhead where it is, or the middle if it is out of view. */
  zoom(factor: number, around = this.playhead >= this.view.a && this.playhead <= this.view.b ? this.playhead : (this.view.a + this.view.b) / 2): void {
    if (!this.duration) return;
    const len = Math.min(this.duration, Math.max(MIN_SECONDS, this.span * factor));
    const a = around - (around - this.view.a) / this.span * len;
    this.view = { a, b: a + len };
    this.pan(0);
    this.onzoom();
  }
  /** Zooms in far enough to show about `seconds`, unless already closer. */
  zoomTo(seconds: number): void { if (this.span > seconds) this.zoom(seconds / this.span); }
  fit(range: Loop | null): void {
    const pad = range ? Math.max((range.b - range.a) * 0.15, (MIN_SECONDS - range.b + range.a) / 2) : 0;
    this.view = range ? { a: range.a - pad, b: range.b + pad } : { a: 0, b: this.duration };
    this.pan(0);
    this.onzoom();
  }
  /** Brings a time into view after a jump. */
  reveal(t: number): void { this.browsingUntil = 0; if (t < this.view.a || t > this.view.b) this.pan(t - this.span * 0.1 - this.view.a); }
  private centre(t: number): void { this.pan(t - this.span / 2 - this.view.a); }
  private pan(dt: number): void {
    const len = Math.min(this.duration, this.span);
    const a = Math.min(this.duration - len, Math.max(0, this.view.a + dt));
    this.view = { a, b: a + len };
  }
  time(x: number): number { return Math.min(this.duration, Math.max(0, this.view.a + x / this.canvas.clientWidth * this.span)); }
  x(t: number): number { return (t - this.view.a) / this.span * this.canvas.clientWidth; }
  private edgeAt(x: number): 'a' | 'b' | null {
    if (!this.loop) return null;
    const da = Math.abs(x - this.x(this.loop.a)), db = Math.abs(x - this.x(this.loop.b));
    return Math.min(da, db) > 7 ? null : da < db ? 'a' : 'b';
  }
  private dragged(x: number): Loop {
    const t = this.time(x), d = this.drag!;
    const fixed = d.edge && this.loop ? (d.edge === 'a' ? this.loop.b : this.loop.a) : d.t;
    // Crossing over the fixed edge swaps which edge is being held.
    if (d.edge) d.edge = t < fixed ? 'a' : 'b';
    return { a: Math.min(t, fixed), b: Math.max(t, fixed) };
  }

  draw(pos: number, playing: boolean): void {
    this.playhead = pos;
    // Catches up equally fast however often the screen is redrawn.
    const now = performance.now(), ease = 1 - Math.exp((this.drawnAt - now) / 75);
    this.drawnAt = now;
    const { g, w, h } = this.main.begin();
    const o = this.whole.begin();
    if (!this.duration || !w) return;
    const len = this.span;
    if (playing && !this.drag && !this.held && this.zoomed && performance.now() > this.browsingUntil) {
      const l = this.loop, inLoop = l && l.b - l.a <= len && pos >= l.a && pos <= l.b;
      // A loop that fits stands still, so the phrase does not jump back on every pass. Otherwise the song glides past a fixed playhead.
      const target = !inLoop ? pos - len * HEAD : l.a >= this.view.a && l.b <= this.view.b ? this.view.a : l.a - (len - l.b + l.a) / 2;
      const off = Math.min(this.duration - len, Math.max(0, target)) - this.view.a;
      this.pan(Math.abs(off) > len ? off : off * ease);
    }
    if (this.loop) {
      g.fillStyle = 'rgba(224,165,38,.22)';
      g.fillRect(this.x(this.loop.a), RULER, this.x(this.loop.b) - this.x(this.loop.a), h - RULER);
    }
    this.main.paint(this.wave, this.view.a, this.view.b, this.x(pos));
    const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find(s => s / len * w > 70) ?? 600;
    g.fillStyle = '#a9b5ae'; g.font = '11px system-ui, sans-serif'; g.textBaseline = 'middle';
    for (let k = Math.ceil(this.view.a / step); k * step < this.view.b; k++) {
      const t = k * step;
      g.fillRect(this.x(t), RULER - 5, 1, 5);
      g.fillText(step < 1 ? formatTime(t) : formatTime(t).slice(0, -2), this.x(t) + 4, 8);
    }
    g.fillStyle = '#8fb8e8';
    if (this.guide !== null) g.fillRect(this.x(this.guide) - 1, RULER, 2, h);
    for (const p of this.pins) { const x = this.x(p); g.beginPath(); g.moveTo(x - 5, RULER); g.lineTo(x + 5, RULER); g.lineTo(x, RULER + 8); g.fill(); }
    if (this.loop) { g.fillStyle = '#e0a526'; for (const t of [this.loop.a, this.loop.b]) g.fillRect(this.x(t) - 1.5, RULER, 3, h - RULER); }
    g.fillStyle = '#fff';
    g.fillRect(this.x(pos) - 1, RULER - 4, 2, h);

    const ox = (t: number) => t / this.duration * o.w;
    if (this.loop) { o.g.fillStyle = 'rgba(224,165,38,.45)'; o.g.fillRect(ox(this.loop.a), 0, Math.max(2, ox(this.loop.b) - ox(this.loop.a)), o.h); }
    this.whole.paint(this.wave, 0, this.duration, ox(pos));
    if (this.zoomed) {
      const a = ox(this.view.a), b = Math.max(a + 4, ox(this.view.b));
      o.g.fillStyle = 'rgba(16,20,18,.6)';
      o.g.fillRect(0, 0, a, o.h); o.g.fillRect(b, 0, o.w - b, o.h);
      o.g.strokeStyle = '#fff'; o.g.lineWidth = 1.5;
      o.g.strokeRect(a + 1, 1, b - a - 2, o.h - 2);
    }
    o.g.fillStyle = '#fff';
    o.g.fillRect(ox(pos) - 1, 0, 2, o.h);
  }
}

/** A canvas whose waveform is kept as two finished pictures. Scrolling shifts them and draws only the newly exposed columns. */
class Layer {
  private readonly g: CanvasRenderingContext2D;
  private readonly pictures = [PLAYED, AHEAD].map(colours => ({ colours, canvas: document.createElement('canvas') }));
  private drawn: { wave: Wave | null; step: number; first: number; w: number; h: number } | null = null;
  constructor(private readonly canvas: HTMLCanvasElement, private readonly top: number) { this.g = canvas.getContext('2d')!; }

  begin(): { g: CanvasRenderingContext2D; w: number; h: number } {
    const { canvas, g } = this, dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    return { g, w, h };
  }
  /** Draws a–b seconds across the canvas, in the played colours up to `split` (CSS pixels). */
  paint(wave: Wave | null, a: number, b: number, split: number): void {
    const { width: w, height: h } = this.canvas, step = (b - a) / w, first = Math.round(a / step), old = this.drawn;
    // Columns sit on a grid fixed to the song, so they do not shimmer as it scrolls.
    if (!old || old.wave !== wave || old.w !== w || old.h !== h || Math.abs(old.step / step - 1) > 1e-9 || Math.abs(old.first - first) >= w) {
      for (const { canvas } of this.pictures) { canvas.width = w; canvas.height = h; }
      this.render(wave, step, first, 0, w);
      this.drawn = { wave, step, first, w, h };
    } else if (old.first !== first) {
      const by = first - old.first;
      for (const { canvas } of this.pictures) {
        const g = canvas.getContext('2d')!;
        g.globalCompositeOperation = 'copy';
        g.drawImage(canvas, -by, 0);
        g.globalCompositeOperation = 'source-over';
      }
      if (by > 0) this.render(wave, old.step, first, w - by, w); else this.render(wave, old.step, first, 0, -by);
      old.first = first;
    }
    const at = Math.round(Math.min(w, Math.max(0, split * w / (this.canvas.clientWidth || 1))));
    this.g.save();
    this.g.resetTransform();
    if (at > 0) this.g.drawImage(this.pictures[0].canvas, 0, 0, at, h, 0, 0, at, h);
    if (at < w) this.g.drawImage(this.pictures[1].canvas, at, 0, w - at, h, at, 0, w - at, h);
    this.g.restore();
  }
  private render(wave: Wave | null, step: number, first: number, from: number, to: number): void {
    const { width: w, height: h } = this.pictures[0].canvas;
    const top = this.top * h / (this.canvas.clientHeight || 1), mid = top + (h - top) / 2, amp = (h - top) / 2 - 2;
    const columns = wave && Array.from({ length: to - from }, (_, i) => waveBetween(wave, (first + from + i) * step, (first + from + i + 1) * step));
    for (const { canvas, colours } of this.pictures) {
      const g = canvas.getContext('2d')!;
      g.fillStyle = colours.peak;
      if (!columns) { g.fillRect(0, mid - 1, w, 2); continue; }
      columns.forEach(([lo, hi], i) => g.fillRect(from + i, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp)));
      g.fillStyle = colours.body;
      columns.forEach(([lo, hi, rms], i) => { const up = Math.min(rms, hi), down = Math.min(rms, -lo); g.fillRect(from + i, mid - up * amp, 1, (up + down) * amp); });
    }
  }
}

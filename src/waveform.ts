import { formatTime, type Loop } from './timeline';

const PEAKS_PER_SECOND = 200;

export function computePeaks(buffer: AudioBuffer): Float32Array {
  const step = buffer.sampleRate / PEAKS_PER_SECOND;
  const peaks = new Float32Array(Math.ceil(buffer.length / step));
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]), p = (i / step) | 0;
      if (v > peaks[p]) peaks[p] = v;
    }
  }
  const max = peaks.reduce((m, v) => Math.max(m, v), 0.01);
  return peaks.map(v => v / max);
}

/** Zoomable song timeline: click to seek, drag to loop, drag a loop edge to adjust it. */
export class Waveform {
  onseek = (_t: number) => {};
  onloop = (_loop: Loop) => {};
  duration = 0;
  peaks: Float32Array | null = null;
  loop: Loop | null = null;
  pins: number[] = [];
  private view = { a: 0, b: 0 };
  private drag: { x: number; t: number; edge: 'a' | 'b' | null; moved: boolean } | null = null;
  private readonly g: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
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
      if (!d.moved) this.onseek(d.t);
      else { const l = this.dragged(e.offsetX); if (l.b - l.a >= 0.1) this.onloop(l); }
      this.drag = null;
    });
    canvas.addEventListener('pointercancel', () => { this.drag = null; });
    canvas.addEventListener('wheel', e => {
      if (!this.duration) return;
      e.preventDefault();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.pan(e.deltaX / canvas.clientWidth * (this.view.b - this.view.a));
      else this.zoom(Math.exp(e.deltaY * 0.0015), this.time(e.offsetX));
    }, { passive: false });
  }

  setDuration(d: number): void { if (Math.abs(d - this.duration) > 0.01) { this.duration = d; this.view = { a: 0, b: d }; } }
  zoom(factor: number, around: number): void {
    const len = Math.min(this.duration, Math.max(1, (this.view.b - this.view.a) * factor));
    const frac = (around - this.view.a) / (this.view.b - this.view.a);
    this.view = { a: around - frac * len, b: around + (1 - frac) * len };
    this.pan(0);
  }
  fit(range: Loop | null): void {
    const pad = range ? (range.b - range.a) * 0.15 : 0;
    this.view = range ? { a: range.a - pad, b: range.b + pad } : { a: 0, b: this.duration };
    this.pan(0);
  }
  private pan(dt: number): void {
    const len = Math.min(this.duration, this.view.b - this.view.a);
    const a = Math.min(this.duration - len, Math.max(0, this.view.a + dt));
    this.view = { a, b: a + len };
  }
  private time(x: number): number {
    return Math.min(this.duration, Math.max(0, this.view.a + x / this.canvas.clientWidth * (this.view.b - this.view.a)));
  }
  private x(t: number): number { return (t - this.view.a) / (this.view.b - this.view.a) * this.canvas.clientWidth; }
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
    const { canvas, g } = this, dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!this.duration || !w) return;
    const len = this.view.b - this.view.a;
    if (playing && !this.drag && len < this.duration - 0.01 && (pos > this.view.b - len * 0.05 || pos < this.view.a)) {
      const inLoop = this.loop && this.loop.b - this.loop.a <= len && pos >= this.loop.a && pos <= this.loop.b;
      this.pan((inLoop ? this.loop!.a : pos) - len * 0.1 - this.view.a);
    }
    const ruler = 18, mid = ruler + (h - ruler) / 2, amp = (h - ruler) / 2 - 3;
    if (this.loop) {
      g.fillStyle = 'rgba(224,165,38,.22)';
      g.fillRect(this.x(this.loop.a), ruler, this.x(this.loop.b) - this.x(this.loop.a), h - ruler);
    }
    for (let x = 0; x < w; x += 3) {
      const t0 = this.view.a + x / w * len, t1 = this.view.a + (x + 3) / w * len;
      let v = 0.06;
      if (this.peaks) for (let i = Math.floor(t0 * PEAKS_PER_SECOND); i <= t1 * PEAKS_PER_SECOND; i++) v = Math.max(v, this.peaks[i] ?? 0);
      g.fillStyle = t0 < pos ? '#7fc6a4' : '#5c6b63';
      g.fillRect(x, mid - v * amp, 2, v * amp * 2);
    }
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find(s => s / len * w > 70) ?? 600;
    g.fillStyle = '#a9b5ae'; g.font = '11px system-ui, sans-serif'; g.textBaseline = 'middle';
    for (let t = Math.ceil(this.view.a / step) * step; t < this.view.b; t += step) {
      g.fillRect(this.x(t), ruler - 5, 1, 5);
      g.fillText(step < 1 ? formatTime(t) : formatTime(t).slice(0, -2), this.x(t) + 4, 8);
    }
    g.fillStyle = '#8fb8e8';
    for (const p of this.pins) { const x = this.x(p); g.beginPath(); g.moveTo(x - 5, ruler); g.lineTo(x + 5, ruler); g.lineTo(x, ruler + 8); g.fill(); }
    if (this.loop) { g.fillStyle = '#e0a526'; for (const t of [this.loop.a, this.loop.b]) g.fillRect(this.x(t) - 1.5, ruler, 3, h - ruler); }
    g.fillStyle = '#fff';
    g.fillRect(this.x(pos) - 1, ruler - 4, 2, h);
  }
}

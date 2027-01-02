import type { Pin, TimeMap } from '../timeline';
import type { Waveform } from '../waveform';
import { chordNames, type ChordName } from './chords';
import type { LineNote, TabLine } from './line';

/** The band with section names, then a row of bar numbers down to TOP. Chord names, if wanted, take another row under those. */
const BAND = 17, TOP = 28, CHORDS = 19, ROW = 21, BOTTOM = 8, GUTTER = 24, PIN = '#8fb8e8', DOUBT = '#f0936b';
const colour = (p: Pin) => (p.auto === 'unsure' ? DOUBT : PIN);

/** A place in the tab: a string, and a column of the line played at a step. */
export interface Cursor { step: number; row: number; col: number }

/** What can be dragged: a note, or a sync point's line (`pin`). */
export interface Grip { at: number; s: number; pin?: boolean }

/** The tab as one line under the waveform, on the same time axis. Click a note to use it, drag it to where it sounds. */
export class TabStrip {
  onpick = (_s: number) => {};
  /** A click on a sync point's line. */
  ongrip = (_s: number) => {};
  /** Any press, before it is acted on. */
  ontouch = () => {};
  /** A note is being dragged to a time; `near` = how close a sync point must be to count as the same note. */
  ondrag = (_note: Grip, _t: number, _near: number) => {};
  ondrop = (_commit: boolean) => {};
  /** Double click on a sync point, or on the note that holds it. */
  onrelease = (_note: Grip, _near: number) => {};
  /** While editing, a click chooses a place in the tab instead. */
  editing = false;
  cursor: Cursor | null = null;
  onplace = (_c: Cursor) => {};
  /** Moves a dragged time onto a sound. */
  snap = (t: number, _reach: number) => t;
  /** Sync points, in the tab's own units. */
  pins: Pin[] = [];
  private line: TabLine | null = null;
  /** Names shown above the strings, or null when they are switched off. */
  private chords: ChordName[] | null = null;
  private by = 0;
  private get top(): number { return this.chords ? TOP + CHORDS : TOP; }
  private map: TimeMap | null = null;
  private held: { note: Grip; x: number; offset: number; moved: boolean } | null = null;
  private readonly g: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly wave: Waveform) {
    this.g = canvas.getContext('2d')!;
    // Registered before the waveform's own gestures, which then handle everything that is not a note.
    canvas.addEventListener('pointerdown', () => this.ontouch());
    canvas.addEventListener('pointerdown', e => {
      if (this.editing && e.button === 0) {
        const c = this.cellAt(e.offsetX, e.offsetY);
        if (c) { e.stopImmediatePropagation(); this.onplace(c); }
        return;
      }
      const note = e.button === 0 ? this.gripAt(e.offsetX, e.offsetY) : null;
      if (!note) return;
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      this.held = { note, x: e.offsetX, offset: this.x(note) - e.offsetX, moved: false };
    });
    canvas.addEventListener('pointermove', e => {
      const h = this.held;
      if (!h) {
        if (this.editing) { if (!e.buttons && this.cellAt(e.offsetX, e.offsetY)) { e.stopImmediatePropagation(); canvas.style.cursor = 'cell'; } return; }
        const grip = e.buttons ? null : this.gripAt(e.offsetX, e.offsetY);
        this.over = grip?.pin ? grip.s : null;
        if (grip) { e.stopImmediatePropagation(); canvas.style.cursor = grip.pin ? 'ew-resize' : 'grab'; }
        return;
      }
      e.stopImmediatePropagation();
      if (!h.moved && Math.abs(e.offsetX - h.x) < 5) return;
      if (!h.moved) { h.moved = true; this.wave.held = true; canvas.style.cursor = 'grabbing'; }
      const t = this.wave.time(e.offsetX + h.offset), reach = this.wave.time(e.offsetX + h.offset + 9) - t;
      const to = e.altKey ? t : this.snap(t, reach);
      this.ondrag(h.note, to, this.near(h.note));
      this.wave.guide = this.map!.toAudio(h.note.at);
    });
    canvas.addEventListener('pointerup', e => {
      const h = this.held;
      if (!h) return;
      e.stopImmediatePropagation();
      if (h.moved) this.end(true); else { this.held = null; (h.note.pin ? this.ongrip : this.onpick)(h.note.s); }
    });
    canvas.addEventListener('pointerleave', () => { this.over = null; });
    canvas.addEventListener('pointercancel', () => { if (this.held) this.end(false); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && this.held?.moved) this.end(false); }, { signal: this.gone.signal });
    canvas.addEventListener('dblclick', e => { if (this.editing) return; const n = this.gripAt(e.offsetX, e.offsetY); if (n && (n.pin || this.pinned(n))) this.onrelease(n, this.near(n)); });
    wave.listen(canvas);
  }
  private readonly gone = new AbortController();
  destroy(): void { this.gone.abort(); this.canvas.remove(); }
  private end(commit: boolean): void { this.held = null; this.wave.held = false; this.wave.guide = null; this.canvas.style.cursor = ''; this.ondrop(commit); }

  /** @param by semitones that the song sounds above the tab, for the chord names */
  show(line: TabLine | null, chords = false, by = 0): void {
    this.line = line; this.by = by;
    this.chords = line && chords ? chordNames(line, by) : null;
    if (line) this.canvas.style.height = `${this.top + line.rows * ROW + BOTTOM}px`;
  }
  /** Names the chords again after the song was retuned. */
  retune(by: number): void { if (by === this.by) return; this.by = by; if (this.chords && this.line) this.chords = chordNames(this.line, by); }
  setMap(map: TimeMap, pins: Pin[]): void { this.map = map; this.pins = pins; }
  get width(): number { return this.canvas.clientWidth; }
  /** Seconds that fit on screen with the numbers comfortably apart. */
  readableSpan(at: number): number {
    if (!this.line || !this.map) return 10;
    const width = this.canvas.clientWidth, perNote = this.line.spacing() / this.map.slopeAt(at);
    return Math.min(16, Math.max(3, width / 20 * perNote));
  }
  private near(n: Grip): number { return n.pin ? 1e-6 : this.line!.column(n.s) * 1.3; }
  private pinned(n: Grip): Pin | undefined { const near = this.near(n); return this.pins.find(p => Math.abs(p.s - n.s) <= near); }
  private x(n: { at: number }): number { return this.wave.x(this.map!.toAudio(n.at)); }
  private y(n: { row: number; rows: number }): number { return this.top + ROW * (n.row + 0.5 + (this.line!.rows - n.rows) / 2); }
  private readable(): boolean {
    const { a, b } = this.wave.range;
    return this.line!.spacing() / this.map!.slopeAt((a + b) / 2) / (b - a) * this.canvas.clientWidth >= 7;
  }
  private noteAt(x: number, y: number): LineNote | null {
    if (!this.line || !this.map || !this.wave.duration || !this.readable()) return null;
    let best: LineNote | null = null, score = 14;
    for (const n of this.visible(this.line.notes)) {
      const dx = Math.abs(this.x(n) - x), dy = Math.abs(this.y(n) - y);
      if (dx <= 11 && dy <= ROW / 2 + 1 && dx + dy / 4 < score) { best = n; score = dx + dy / 4; }
    }
    return best;
  }
  /** The sync point whose line is being pointed at. */
  private over: number | null = null;
  /** A note, or else the line of a sync point close by. Lines that crowd together when zoomed out are left alone, so that a loop can still be dragged there. */
  private gripAt(x: number, y: number): Grip | null {
    const note = this.noteAt(x, y);
    if (note || !this.line || !this.map || !this.wave.duration) return note;
    const lines = this.pins.map(p => { const at = this.line!.toBars(p.s); return { at, s: p.s, pin: true, x: this.x({ at }) }; }).filter(l => Math.abs(l.x - x) < 26).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
    return lines[0] && Math.abs(lines[0].x - x) <= 6 && !(lines[1] && Math.abs(lines[1].x - lines[0].x) < 20) ? lines[0] : null;
  }
  /** The place to edit nearest to a point: in line with a note close by, or else any column. */
  private cellAt(x: number, y: number): Cursor | null {
    const l = this.line;
    if (!l || !this.map || !this.wave.duration || y < this.top - 2 || !this.readable()) return null;
    const at = this.map.toTab(this.wave.time(x));
    if (at < -0.05 || at > l.total + 0.05) return null;
    const hit = this.noteAt(x, y);
    if (hit) return { step: hit.step, row: hit.row, col: hit.col };
    const near = this.visible(l.notes).map(n => ({ n, d: Math.abs(this.x(n) - x) })).reduce<{ n: LineNote; d: number } | null>((a, b) => (a && a.d <= b.d ? a : b), null);
    const { step, col } = near && near.d < 8 ? near.n : l.spot(at), rows = l.rowsAt(step);
    return { step, col, row: Math.min(rows - 1, Math.max(0, Math.round((y - this.top) / ROW - 0.5 - (l.rows - rows) / 2))) };
  }
  private visible(list: LineNote[]): LineNote[] {
    const { a, b } = this.wave.range, pad = (b - a) * 0.02, l = this.line!;
    return list.slice(l.indexAt(this.map!.toTab(a - pad), list), l.indexAt(this.map!.toTab(b + pad), list));
  }

  /** Where names would run into each other, a new chord wins over one that is only named again, and a chord that was struck over a guess. Worked out over the whole song, so that names do not come and go while it scrolls. */
  private drawChords(chords: ChordName[], tab: number, left: number, w: number): void {
    const { g } = this, shown: { c: ChordName; x: number; end: number }[] = [];
    g.font = '700 13px system-ui, sans-serif'; g.textAlign = 'left';
    const weight = (c: ChordName) => (c.again ? 0 : c.guess ? 1 : 2);
    for (const c of chords) {
      const x = this.x(c) - 5;
      while (shown.length && weight(shown.at(-1)!.c) < weight(c) && shown.at(-1)!.end > x) shown.pop();
      if (!shown.length || shown.at(-1)!.end <= x) shown.push({ c, x, end: x + g.measureText(c.name).width + 7 });
    }
    const now = chords.findLast(c => c.at <= tab + 0.002)?.name, current = shown.findLast(s => s.c.at <= tab + 0.002);
    for (const [i, s] of shown.entries()) {
      // A name stays in view at the left edge until the next one gets there.
      const x = Math.max(s.x, Math.min(left + 4, (shown[i + 1]?.x ?? Infinity) - (s.end - s.x)));
      if (x + s.end - s.x < left || x > w) continue;
      g.fillStyle = s === current && s.c.name === now ? '#e0a526' : s.c.guess ? '#c2b595' : '#f3d9a0';
      g.fillText(s.c.name, x, TOP + CHORDS / 2);
    }
  }

  draw(pos: number): void {
    const { canvas, g, line, map, wave } = this;
    if (!line || !map) return;
    const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#27302b'; g.fillRect(0, 0, w, h);
    if (!wave.duration || !w) return;
    const readable = this.readable(), font = (px: number, weight = 600) => { g.font = `${weight} ${px}px system-ui, sans-serif`; };
    const from = Math.max(0, this.x({ at: 0 })), to = Math.min(w, this.x({ at: line.total }));
    g.textBaseline = 'middle'; g.textAlign = 'left';

    line.sections.forEach((s, i) => {
      const a = this.x({ at: s.from }), b = this.x({ at: s.to });
      if (b < 0 || a > w) return;
      g.fillStyle = i % 2 ? '#35423b' : '#2e3933';
      g.fillRect(a, 0, b - a, readable ? BAND : h);
      g.fillStyle = '#5c6b63'; g.fillRect(a, 0, 1, readable ? BAND : h);
      // The name stays in view while its section scrolls past.
      font(12);
      const left = Math.max(a + 6, readable ? GUTTER + 6 : 6), room = b - left - 4;
      if (s.name && room > 14) { g.save(); g.beginPath(); g.rect(left, 0, room, BAND); g.clip(); g.fillStyle = '#dfe6e1'; g.fillText(s.name, left, BAND / 2 + 1); g.restore(); }
    });
    if (wave.loop) { g.fillStyle = 'rgba(224,165,38,.16)'; g.fillRect(wave.x(wave.loop.a), 0, wave.x(wave.loop.b) - wave.x(wave.loop.a), h); }

    g.fillStyle = '#55635b';
    const shown = this.visible(line.notes);
    if (readable) {
      for (let r = 0; r < line.rows; r++) g.fillRect(from, Math.round(this.top + ROW * (r + 0.5)), to - from, 1);
      g.fillStyle = '#7c8b82';
      for (const at of [...line.bars, line.total]) { const x = this.x({ at }); if (x > -2 && x < w + 2) g.fillRect(Math.round(x) - 7, this.top + ROW / 2, 1, (line.rows - 1) * ROW + 1); }
    }
    // Bar numbers, as many as there is room for.
    const near = line.bars.map((at, i) => ({ n: i + 1, x: this.x({ at }) })), pitch = (this.x({ at: line.total }) - this.x({ at: 0 })) / near.length, every = [1, 2, 4, 8, 16, 32].find(k => k * pitch >= 30) ?? 64;
    font(10, 500); g.fillStyle = '#8fa097';
    for (const { n, x } of near) if ((n - 1) % every === 0 && x > (readable ? GUTTER : 0) && x < w) g.fillText(String(n), Math.round(x) - (readable ? 5 : -3), BAND + 7);
    if (this.chords) this.drawChords(this.chords, map.toTab(pos), readable ? GUTTER : 0, w);
    const now = line.notes[line.indexAt(map.toTab(pos) + 0.002) - 1]?.at ?? -1;
    if (!readable) {
      for (const n of shown) { g.fillStyle = n.at <= now ? '#6fae90' : '#a9b5ae'; g.fillRect(this.x(n) - 0.75, this.y(n) - 2, 1.5, 4); }
    } else {
      g.textAlign = 'center';
      font(11, 500);
      for (const m of this.visible(line.marks)) {
        const x = this.x(m), y = this.y(m);
        g.fillStyle = '#27302b'; g.fillRect(x - 4, y - 6, 8, 12);
        g.fillStyle = '#a9b5ae'; g.fillText(m.text, x, y + 0.5);
      }
      font(14, 700);
      for (const n of shown) {
        const x = this.x(n), y = this.y(n), half = g.measureText(n.text).width / 2 + 2, pinned = this.pinned(n), held = this.held?.moved && this.held.note === n;
        g.fillStyle = held ? PIN : pinned ? colour(pinned) : n.at === now ? '#e0a526' : '#27302b';
        g.beginPath(); g.roundRect(x - half - 1, y - 9, half * 2 + 2, 18, 4); g.fill();
        g.fillStyle = held || pinned || n.at === now ? '#1d2420' : n.at < now ? '#a5e3c6' : '#fff';
        g.fillText(n.text, x, y + 0.5);
      }
    }
    const c = this.cursor;
    if (this.editing && c && readable) {
      const at = line.position(c.step, c.col), y = this.y({ row: c.row, rows: line.rowsAt(c.step) }), note = line.notes.find(n => n.step === c.step && n.row === c.row && n.col === c.col);
      font(14, 700);
      const half = note ? g.measureText(note.text).width / 2 + 5 : 7;
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.roundRect(this.x({ at }) - half, y - 10.5, half * 2, 21, 4); g.stroke();
    }
    for (const p of this.pins) {
      const x = this.x({ at: line.toBars(p.s) }), thick = p.s === (this.held?.note.pin ? this.held.note.s : this.over) ? 3 : 1;
      if (x < -5 || x > w + 5) continue;
      g.fillStyle = colour(p); g.fillRect(x - thick / 2, 0, thick, h);
      if (readable && !this.editing) { g.beginPath(); g.roundRect(x - 4, h - 9, 8, 9, 2); g.fill(); }
    }
    if (wave.guide !== null) { g.fillStyle = '#fff'; g.fillRect(wave.x(wave.guide) - 0.5, 0, 1, h); }
    if (wave.loop) { g.fillStyle = '#e0a526'; for (const t of [wave.loop.a, wave.loop.b]) g.fillRect(wave.x(t) - 1.5, 0, 3, h); }
    g.fillStyle = '#fff'; g.fillRect(wave.x(pos) - 1, 0, 2, h);
    if (readable && line.names.some(Boolean)) {
      g.fillStyle = 'rgba(29,36,32,.92)'; g.fillRect(0, BAND, GUTTER, h);
      font(12); g.textAlign = 'center'; g.fillStyle = '#a9b5ae';
      line.names.forEach((n, r) => g.fillText(n, GUTTER / 2, this.top + ROW * (r + 0.5) + 0.5));
    }
  }
}

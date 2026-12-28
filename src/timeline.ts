/** Maps positions in the recording to positions in a tab, and pure loop / tempo helpers. */

/** "At `t` seconds into the recording, the tab is at `s`" (`s` = tab units; seconds for scores, systems for text tabs). */
export interface Pin { t: number; s: number; /** Placed by auto-align rather than by hand, and how sure it was. */ auto?: 'sure' | 'unsure' }

/** Adds a pin, dropping any existing ones it contradicts (both axes must keep increasing). */
export function addPin(pins: Pin[], pin: Pin): Pin[] {
  const kept = pins.filter(p => (p.t < pin.t - 0.05 && p.s < pin.s - 1e-6) || (p.t > pin.t + 0.05 && p.s > pin.s + 1e-6));
  return [...kept, pin].sort((a, b) => a.t - b.t);
}

/** Moves the pin on the tab position `s` to `t`, or adds one. It cannot be dragged past its neighbours. @param near pins this close to `s` are the same note */
export function placePin(pins: Pin[], s: number, t: number, near = 0): Pin[] {
  const others = pins.filter(p => Math.abs(p.s - s) > near + 1e-9), GAP = 0.03;
  const before = others.filter(p => p.s < s).at(-1), after = others.find(p => p.s > s);
  const at = Math.max((before?.t ?? -Infinity) + GAP, Math.min((after?.t ?? Infinity) - GAP, t));
  return [...others, { t: at, s }].sort((a, b) => a.s - b.s);
}

export class TimeMap {
  /** @param slope tab units per recorded second, used until two pins establish the real one */
  constructor(private readonly pins: Pin[], private readonly slope: number) {}

  /** The straight line in force at an audio time or tab position. */
  private line(value: number, axis: 't' | 's'): { t: number; s: number; k: number } {
    const p = this.pins;
    if (p.length === 0) return { t: 0, s: 0, k: this.slope };
    if (p.length === 1) return { ...p[0], k: this.slope };
    let i = 0;
    while (i < p.length - 2 && value >= p[i + 1][axis]) i++;
    return { ...p[i], k: (p[i + 1].s - p[i].s) / (p[i + 1].t - p[i].t) };
  }
  toTab(t: number): number { const l = this.line(t, 't'); return l.s + (t - l.t) * l.k; }
  toAudio(s: number): number { const l = this.line(s, 's'); return l.t + (s - l.s) / l.k; }
  /** Tab units per recorded second around `t`. */
  slopeAt(t: number): number { return this.line(t, 't').k; }
}

export interface Loop { a: number; b: number }

/** Wraps a free-running position into a loop. Positions before the loop play into it. */
export function wrapLoop(pos: number, loop: Loop | null): number {
  if (!loop || pos < loop.b || loop.b <= loop.a) return pos;
  return loop.a + (pos - loop.a) % (loop.b - loop.a);
}

/** The stretches of recording that will play in the next `ahead` recorded seconds, each with its delay in recorded seconds. */
export function upcoming(pos: number, ahead: number, loop: Loop | null): { from: number; to: number; delay: number }[] {
  if (!loop || pos >= loop.b || pos + ahead <= loop.b) return [{ from: pos, to: pos + ahead, delay: 0 }];
  const out = [{ from: pos, to: loop.b, delay: 0 }];
  let used = loop.b - pos;
  const len = loop.b - loop.a;
  while (used < ahead && len > 0.01) {
    const take = Math.min(len, ahead - used);
    out.push({ from: loop.a, to: loop.a + take, delay: used });
    used += take;
  }
  return out;
}

export interface Trainer { from: number; to: number; step: number; every: number }

/** Speed (percent) after `loops` completed passes. */
export function trainerSpeed(tr: Trainer, loops: number): number {
  return Math.min(Math.max(tr.from, tr.to), tr.from + tr.step * Math.floor(loops / Math.max(1, tr.every)));
}

export function formatTime(t: number): string {
  const tenths = Math.max(0, Math.round(t * 10));
  const m = Math.floor(tenths / 600);
  return `${m}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}

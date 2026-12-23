import { changeRepeat, detectRepeats, MAX_TIMES, playOrder, type Repeat } from './repeats';
import type { TabView } from './tabview';
import { parseTextTab } from './textparse';

/** Plain-text tab. One unit = one staff system as played, repeats included; the cursor sweeps each between sync points. */
export class TextTab implements TabView {
  onpick = (_s: number) => {};
  /** The user corrected a repeat. */
  onrepeats = (_repeats: Repeat[]) => {};
  readonly tracks = [];
  readonly shown = 0;
  readonly notes = [];
  repeats: Repeat[];
  order: number[] = [];
  private readonly systems: { el: HTMLElement; cursor: HTMLElement; controls: HTMLElement; start: number; width: number }[] = [];
  private current = -1;
  private step = -1;
  private position = 0;

  /** @param repeats as saved, or undefined to work them out from the text */
  constructor(host: HTMLElement, private readonly scroller: HTMLElement, source: string, repeats?: Repeat[]) {
    const root = document.createElement('div');
    root.className = 'text-tab';
    const blocks = parseTextTab(source);
    for (const block of blocks) {
      const el = document.createElement('pre');
      el.textContent = block.lines.join('\n');
      root.append(el);
      if (block.kind !== 'system') continue;
      el.className = 'system';
      const cursor = document.createElement('span'), controls = document.createElement('div');
      cursor.className = 'text-cursor';
      controls.className = 'repeats';
      el.append(cursor);
      const columns = Math.max(...block.lines.map(l => l.trimEnd().length));
      el.addEventListener('click', e => {
        const col = (e.clientX - el.getBoundingClientRect().left) / (el.scrollWidth / columns);
        const frac = (col - block.start) / Math.max(1, block.width - block.start);
        this.pick(block.index, Math.min(0.999, Math.max(0, frac)));
      });
      root.append(controls);
      this.systems.push({ el, cursor, controls, start: block.start, width: block.width });
    }
    host.replaceChildren(root);
    if (!this.systems.length) throw new Error('No tab staves found in that text. Paste the lines that look like e|--0--2--| for every string.');
    this.repeats = repeats ?? detectRepeats(blocks);
    this.arrange();
  }

  /** A repeated line is played several times; choose the pass nearest to where the tab is now. */
  private pick(system: number, frac: number): void {
    const passes = this.order.flatMap((s, i) => (s === system ? [i + frac] : []));
    this.onpick(passes.reduce((a, b) => Math.abs(b - this.position) < Math.abs(a - this.position) ? b : a));
  }
  private arrange(): void {
    this.order = playOrder(this.systems.length, this.repeats);
    this.step = -1;
    this.systems.forEach((sys, i) => {
      sys.el.classList.toggle('repeated', this.repeats.some(r => i >= r.from && i <= r.to));
      const ending = this.repeats.filter(r => r.to === i);
      sys.controls.replaceChildren(...(ending.length ? ending.map(r => this.editor(r)) : [this.adder(i)]));
    });
  }
  private edit(old: Repeat | null, next: Repeat | null): void {
    this.repeats = changeRepeat(this.repeats, old, next);
    this.arrange();
    this.onrepeats(this.repeats);
  }
  private adder(i: number): HTMLElement {
    const b = document.createElement('button');
    b.textContent = 'Repeat';
    b.title = 'This line is played more than once';
    b.onclick = () => this.edit(null, { from: i, to: i, times: 2 });
    return b;
  }
  private editor(r: Repeat): HTMLElement {
    const row = document.createElement('span'), lines = document.createElement('select'), times = document.createElement('select'), pass = document.createElement('b');
    const span = r.to - r.from + 1;
    for (let n = 1; n <= Math.min(r.to + 1, Math.max(12, span)); n++) lines.append(new Option(n === 1 ? 'this line' : `these ${n} lines`, String(n), false, n === span));
    for (let n = 1; n <= MAX_TIMES; n++) times.append(new Option(n === 1 ? 'once' : `${n} times`, String(n), false, n === r.times));
    lines.setAttribute('aria-label', 'Lines to repeat');
    times.setAttribute('aria-label', 'Times played');
    lines.onchange = () => this.edit(r, { ...r, from: r.to - Number(lines.value) + 1 });
    times.onchange = () => this.edit(r, { ...r, times: Number(times.value) });
    pass.className = 'pass';
    row.append('Play ', lines, ' ', times, ' ', pass);
    return row;
  }

  defaultSlope(duration: number): number { return this.order.length / Math.max(1, duration); }
  showTrack(): void {}
  setPosition(s: number): void {
    this.position = s;
    const step = Math.min(this.order.length - 1, Math.max(0, Math.floor(s)));
    const i = this.order[step], sys = this.systems[i];
    if (step !== this.step) {
      this.step = step;
      for (const el of this.scroller.querySelectorAll('.pass')) el.textContent = '';
      const total = this.order.filter(x => x === i).length, now = this.order.slice(0, step + 1).filter(x => x === i).length;
      const inside = this.repeats.findLast(r => i >= r.from && i <= r.to);
      const badge = inside && this.systems[inside.to].controls.querySelector('.pass');
      if (badge) badge.textContent = `now ${now} of ${total}`;
    }
    if (i !== this.current) {
      this.systems[this.current]?.el.classList.remove('active');
      sys.el.classList.add('active');
      if (this.current >= 0) {
        const delta = sys.el.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top;
        this.scroller.scrollBy({ top: delta - 40, behavior: 'smooth' });
      }
      this.current = i;
    }
    const frac = Math.min(1, Math.max(0, s - step));
    sys.cursor.style.left = `${sys.start + frac * (sys.width - sys.start)}ch`;
  }
  destroy(): void {}
}

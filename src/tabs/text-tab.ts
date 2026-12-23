import { TabLine } from './line';
import { changeRepeat, detectRepeats, detectReplays, MAX_TIMES, playSteps, titles, titleText, type Repeat, type Replay, type Step } from './repeats';
import type { TabView } from './tabview';
import { parseTextTab, type TextBlock } from './textparse';

/** Plain-text tab. One unit = one staff system as played, repeats included; `line` says how long each part of it lasts. */
export class TextTab implements TabView {
  onpick = (_s: number) => {};
  /** The user corrected a repeat or replay. */
  onarranged = () => {};
  readonly tracks = [];
  readonly shown = 0;
  readonly notes = [];
  line!: TabLine;
  private readonly blocks: TextBlock[];
  repeats: Repeat[];
  replays: Replay[];
  private steps: Step[] = [];
  private readonly replayRows: { row: HTMLElement; now: HTMLElement }[] = [];
  private readonly systems: { el: HTMLElement; cursor: HTMLElement; controls: HTMLElement; start: number; width: number }[] = [];
  private current = -1;
  private step = -1;
  private position = 0;

  /** @param repeats and replays as saved, or undefined to work them out from the text */
  constructor(host: HTMLElement, private readonly scroller: HTMLElement, source: string, repeats?: Repeat[], replays?: Replay[]) {
    const root = document.createElement('div');
    root.className = 'text-tab';
    const blocks = this.blocks = parseTextTab(source);
    this.repeats = repeats ?? detectRepeats(blocks);
    this.replays = replays ?? detectReplays(blocks, this.repeats);
    blocks.forEach((block, at) => {
      if (block.kind !== 'system') { root.append(...this.words(block.lines, at)); return; }
      const el = document.createElement('pre');
      el.textContent = block.lines.join('\n');
      root.append(el);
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
    });
    host.replaceChildren(root);
    if (!this.systems.length) throw new Error('No tab staves found in that text. Paste the lines that look like e|--0--2--| for every string.');
    this.arrange();
  }

  /** A repeated line is played several times; choose the pass nearest to where the tab is now. */
  private pick(system: number, frac: number): void {
    const passes = this.steps.flatMap((s, i) => (s.system === system ? [i + frac] : []));
    this.onpick(this.line.snap(passes.reduce((a, b) => Math.abs(b - this.position) < Math.abs(a - this.position) ? b : a)));
  }
  /** Words between staves, with a control under each title that replays an earlier section. */
  private words(lines: string[], block: number): HTMLElement[] {
    const out: HTMLElement[] = [];
    let from = 0;
    const text = (to: number) => { if (to <= from) return; const el = document.createElement('pre'); el.textContent = lines.slice(from, to).join('\n'); out.push(el); from = to; };
    this.replays.forEach((r, k) => {
      if (r.block !== block) return;
      text(r.line + 1);
      const row = document.createElement('div'), go = document.createElement('button'), times = document.createElement('select'), now = document.createElement('b');
      row.className = 'repeats replay';
      go.textContent = `Plays the ${r.name} above`;
      go.title = 'Jump to this point in the song';
      go.onclick = () => { const step = this.steps.findIndex(s => s.via === k); if (step >= 0) this.onpick(step); };
      for (let n = 0; n <= MAX_TIMES; n++) times.append(new Option(n === 0 ? 'skip' : n === 1 ? 'once' : `${n} times`, String(n), false, n === r.times));
      times.setAttribute('aria-label', `Times the ${r.name} is played here`);
      times.onchange = () => {
        this.replays = this.replays.map((x, i) => (i === k ? { ...x, times: Number(times.value) } : x));
        this.arrange();
        this.onarranged();
      };
      now.className = 'pass';
      row.append(go, times, now);
      this.replayRows[k] = { row, now };
      out.push(row);
    });
    text(lines.length);
    return out;
  }
  get order(): number[] { return this.steps.map(s => s.system); }
  private arrange(): void {
    this.steps = playSteps(this.systems.length, this.repeats, this.replays);
    this.step = -1;
    this.line = new TabLine(this.blocks, this.steps, titles(this.blocks), this.replays.map(r => {
      const b = this.blocks[r.block];
      return (b?.kind === 'text' && titleText(b.lines[r.line] ?? '')) || r.name;
    }));
    this.systems.forEach((sys, i) => {
      sys.el.classList.toggle('repeated', this.repeats.some(r => i >= r.from && i <= r.to));
      const ending = this.repeats.filter(r => r.to === i);
      sys.controls.replaceChildren(...(ending.length ? ending.map(r => this.editor(r)) : [this.adder(i)]));
    });
  }
  private edit(old: Repeat | null, next: Repeat | null): void {
    this.repeats = changeRepeat(this.repeats, old, next);
    this.arrange();
    this.onarranged();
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

  defaultSlope(duration: number): number { return this.line.total / Math.max(1, duration); }
  showTrack(): void {}
  setPosition(s: number): void {
    this.position = s;
    const step = Math.min(this.steps.length - 1, Math.max(0, Math.floor(s)));
    const { system: i, via } = this.steps[step], sys = this.systems[i];
    if (step !== this.step) {
      this.step = step;
      for (const el of this.scroller.querySelectorAll('.pass')) el.textContent = '';
      const same = (x: Step) => x.system === i && x.via === via;
      const total = this.steps.filter(same).length, now = this.steps.slice(0, step + 1).filter(same).length;
      this.replayRows.forEach(({ row, now: label }, k) => { row.classList.toggle('playing', k === via); if (k === via) label.textContent = 'playing now'; });
      const inside = this.repeats.findLast(r => i >= r.from && i <= r.to);
      const badge = inside && this.systems[inside.to].controls.querySelector('.pass');
      if (badge && total > 1) badge.textContent = `now ${now} of ${total}`;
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
  /** Scrolls to the line being played, after the text has been hidden. */
  show(): void { this.scroller.scrollTop += this.systems[Math.max(0, this.current)].el.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top - 40; }
  destroy(): void {}
}

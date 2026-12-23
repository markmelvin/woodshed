import type { TabView } from './tabview';
import { parseTextTab } from './textparse';

/** Plain-text tab. One unit = one staff system; the cursor sweeps each system between sync points. */
export class TextTab implements TabView {
  onpick = (_s: number) => {};
  readonly tracks = [];
  readonly shown = 0;
  readonly notes = [];
  private readonly systems: { el: HTMLElement; cursor: HTMLElement; start: number; width: number }[] = [];
  private current = -1;

  constructor(host: HTMLElement, private readonly scroller: HTMLElement, source: string) {
    const root = document.createElement('div');
    root.className = 'text-tab';
    for (const block of parseTextTab(source)) {
      const el = document.createElement('pre');
      el.textContent = block.lines.join('\n');
      if (block.kind === 'system') {
        el.className = 'system';
        const cursor = document.createElement('span');
        cursor.className = 'text-cursor';
        el.append(cursor);
        el.addEventListener('click', e => {
          const col = (e.clientX - el.getBoundingClientRect().left) / this.charWidth(el, block.width);
          const frac = (col - block.start) / Math.max(1, block.width - block.start);
          this.onpick(block.index + Math.min(0.999, Math.max(0, frac)));
        });
        this.systems.push({ el, cursor, start: block.start, width: block.width });
      }
      root.append(el);
    }
    host.replaceChildren(root);
    if (!this.systems.length) throw new Error('No tab staves found in that text. Paste the lines that look like e|--0--2--| for every string.');
  }
  private charWidth(el: HTMLElement, columns: number): number { return el.scrollWidth / columns; }
  defaultSlope(duration: number): number { return this.systems.length / Math.max(1, duration); }
  showTrack(): void {}
  setPosition(s: number): void {
    const i = Math.min(this.systems.length - 1, Math.max(0, Math.floor(s)));
    const sys = this.systems[i];
    if (i !== this.current) {
      this.systems[this.current]?.el.classList.remove('active');
      sys.el.classList.add('active');
      if (this.current >= 0) {
        const delta = sys.el.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top;
        this.scroller.scrollBy({ top: delta - 40, behavior: 'smooth' });
      }
      this.current = i;
    }
    const frac = Math.min(1, Math.max(0, s - i));
    sys.cursor.style.left = `${sys.start + frac * (sys.width - sys.start)}ch`;
  }
  destroy(): void {}
}

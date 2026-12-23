/** Repeats in text tabs: finding them ("x2", "2x", "|: :|") and unrolling the lines into playing order. */
import type { Pin } from '../timeline';
import type { TextBlock } from './textparse';

/** Systems `from`…`to` (inclusive) are played `times` times. Repeats may sit inside one another. */
export interface Repeat { from: number; to: number; times: number }
export const MAX_TIMES = 16;

const WORDS: Record<string, number> = { twice: 2, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 };

/** The count in "x2", "(2x)", "repeat 3 times", "twice"… or 0. */
export function repeatCount(text: string): number {
  const m = /(?:^|[^\w-])(?:x\s?(\d{1,2})|(\d{1,2})\s?x|(\d{1,2}|two|three|four|five|six|eight)\s+times|(twice))(?![\w-])/i.exec(text);
  if (!m) return /^\W*repeat\W*$/i.test(text) ? 2 : 0;
  const word = (m[1] ?? m[2] ?? m[3] ?? m[4]).toLowerCase(), n = WORDS[word] ?? Number(word);
  return n >= 2 && n <= MAX_TIMES ? n : 0;
}
/** Nothing on the line but the marker, so it belongs to the music next to it rather than to a heading. */
const markerOnly = (line: string) =>
  repeatCount(line) > 0 && !/[a-z]/i.test(line.replace(/\b(x\s?\d+|\d+\s?x|repeat(ed)?|play(ed)?|times|twice|two|three|four|five|six|eight|this|that|the|line|riff|part|phrase|all|above)\b/gi, ''));
const isHeading = (line: string) =>
  /^\s*\[[^\]]+\]/.test(line) || /^\W*(intro|verse|pre-?chorus|chorus|bridge|solo|outro|riff|interlude|break(down)?|main|hook|refrain|ending|coda|part|section|fill)\b.{0,30}$/i.test(line);

export function detectRepeats(blocks: TextBlock[]): Repeat[] {
  const found: Repeat[] = [];
  const add = (from: number, to: number, times: number) => {
    if (times > 1 && !found.some(r => r.from === from && r.to === to)) found.push({ from, to, times });
  };
  /** Last system before the next heading. */
  const sectionEnd = (at: number): number => {
    let last = -1;
    for (const b of blocks.slice(at)) {
      if (b.kind === 'system') last = b.index;
      else if (last >= 0 && b.lines.some(isHeading)) break;
    }
    return last;
  };
  let opened = -1;
  blocks.forEach((b, i) => {
    if (b.kind === 'system') {
      const music = b.lines.map(l => l.slice(0, b.width).trimEnd());
      const count = b.tails.map(repeatCount).find(n => n > 0) ?? 0;
      // Repeat signs, but only at the ends of a line: part of a line cannot be repeated on its own.
      if (music.filter(l => /^\s*(?:[A-Ga-g][#b]?)?\s*\|{1,2}\s*[:o*]/.test(l)).length >= 2) opened = b.index;
      if (music.filter(l => /[:o*]\s*\|{1,2}$/.test(l)).length >= 2) { add(opened < 0 ? b.index : opened, b.index, count || 2); opened = -1; }
      else add(b.index, b.index, count);
      return;
    }
    const before = blocks[i - 1], after = blocks[i + 1];
    const lines = b.lines.map((text, at) => ({ text, at })).filter(l => l.text.trim());
    let rest = lines;
    // A bare marker belongs to whichever staff it is written closest to; on a tie, the one above.
    if (before?.kind === 'system' && markerOnly(lines[0].text) &&
        !(after?.kind === 'system' && lines.length === 1 && b.lines.length - 1 - lines[0].at < lines[0].at)) {
      add(before.index, before.index, repeatCount(lines[0].text));
      rest = lines.slice(1);
    }
    if (after?.kind !== 'system' || !rest.length) return;
    const heading = rest.findLastIndex(l => isHeading(l.text));
    if (heading >= 0) {
      const mark = rest.slice(heading).find((l, k) => (k === 0 || markerOnly(l.text)) && repeatCount(l.text));
      if (mark) add(after.index, sectionEnd(i + 1), repeatCount(mark.text));
    } else if (markerOnly(rest.at(-1)!.text)) add(after.index, after.index, repeatCount(rest.at(-1)!.text));
  });
  return found.sort(outerFirst);
}
const outerFirst = (a: Repeat, b: Repeat) => a.from - b.from || b.to - a.to;

/** Replaces `old` with `next` (either may be null), dropping any repeat that would half-overlap it. */
export function changeRepeat(all: Repeat[], old: Repeat | null, next: Repeat | null): Repeat[] {
  const kept = all.filter(r => r !== old);
  if (!next || next.times < 2) return kept;
  const crosses = (r: Repeat) => r.from <= next.to && next.from <= r.to &&
    !(r.from >= next.from && r.to <= next.to) && !(next.from >= r.from && next.to <= r.to);
  return [...kept.filter(r => !crosses(r) && !(r.from === next.from && r.to === next.to)), next].sort(outerFirst);
}

/** System numbers in the order they are played. */
export function playOrder(systems: number, repeats: Repeat[]): number[] {
  const expand = (from: number, to: number, list: Repeat[]): number[] => {
    const out: number[] = [];
    for (let i = from; i <= to;) {
      const r = list.find(x => x.from === i && x.to <= to);
      if (!r) { out.push(i++); continue; }
      const body = expand(r.from, r.to, list.filter(x => x !== r && x.from >= r.from && x.to <= r.to));
      for (let k = 0; k < r.times && out.length < 5000; k++) out.push(...body);
      i = r.to + 1;
    }
    return out;
  };
  return expand(0, systems - 1, [...repeats].sort(outerFirst));
}

/** Keeps sync points on the same notes (and pass, where it still exists) when the playing order changes. */
export function movePins(pins: Pin[], from: number[], to: number[]): Pin[] {
  const moved: Pin[] = [];
  for (const p of pins) {
    const at = Math.min(from.length - 1, Math.max(0, Math.floor(p.s))), system = from[at];
    const pass = from.slice(0, at).filter(s => s === system).length;
    const places = to.flatMap((s, i) => (s === system ? [i] : []));
    if (!places.length) continue;
    const s = places[Math.min(pass, places.length - 1)] + (p.s - at);
    if (!moved.length || s > moved.at(-1)!.s) moved.push({ t: p.t, s });
  }
  return moved;
}

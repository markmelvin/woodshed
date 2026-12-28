/** Repeats in text tabs: finding them ("x2", "2x", "|: :|") and unrolling the lines into playing order. */
import type { Pin } from '../timeline';
import type { TextBlock } from './textparse';

/** Systems `from`…`to` (inclusive) are played `times` times. Repeats may sit inside one another. */
export interface Repeat { from: number; to: number; times: number }
export const MAX_TIMES = 16;
/** A bare "[Chorus]": before system `at`, systems `from`…`to` are played again `times` times (0 = ignored). Written at `line` of `block`. */
export interface Replay { at: number; from: number; to: number; times: number; name: string; block: number; line: number }

const WORDS: Record<string, number> = { twice: 2, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 };

const COUNT = /(?:^|[^\w-])(?:x\s?(\d{1,2})|(\d{1,2})\s?x|(\d{1,2}|two|three|four|five|six|eight)\s+times|(twice))(?![\w-])/i;

/** The count in "x2", "(2x)", "repeat 3 times", "twice"… or 0. */
export function repeatCount(text: string): number {
  const m = COUNT.exec(text);
  if (!m) return /^\W*repeat\W*$/i.test(text) ? 2 : 0;
  const word = (m[1] ?? m[2] ?? m[3] ?? m[4]).toLowerCase(), n = WORDS[word] ?? Number(word);
  return n >= 2 && n <= MAX_TIMES ? n : 0;
}
/** Nothing on the line but the marker, so it belongs to the music next to it rather than to a heading. */
const markerOnly = (line: string) =>
  repeatCount(line) > 0 && !/[a-z]/i.test(line.replace(/\b(x\s?\d+|\d+\s?x|repeat(ed)?|play(ed)?|times|twice|two|three|four|five|six|eight|this|that|the|line|riff|part|phrase|all|above)\b/gi, ''));
export const isHeading = (line: string) => heading(line) !== null;

const PARTS = 'pre-?\\s?chorus|chorus|verse|intro|bridge|solo|outro|interlude|breakdown|break|hook|refrain|ending|coda';
const PHRASES = 'riff|main|part|section|fill';
const LOOSE = new RegExp(`^\\W*(?:${PARTS}|${PHRASES})\\b.{0,30}$`, 'i');
const EXACT = new RegExp(`^(?:(?:repeat|back to|play)\\s+(?:the\\s+)?)?((?:(?:final|last|first|second|third)\\s+)?(?:${PARTS}|${PHRASES})(?:\\s+(?:\\d{1,2}|[a-d]|[ivx]{1,4}|riff))?)$`, 'i');

/** A section title. `name` is empty when the line only resembles one, so it can end a section but not refer to one. */
interface Heading { name: string; level: number }
function heading(line: string): Heading | null {
  const bracket = /^\s*\[([^\]]+)\]/.exec(line);
  const plain = (bracket ? bracket[1] : line).replace(/\([^)]*\)/g, ' ').replace(COUNT, ' ').replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const exact = EXACT.exec(plain);
  if (bracket) {
    // Ultimate Guitar wraps tabs and chords in [tab] and [ch] tags; "[x2]" is a marker.
    if (!plain || /^(tab|ch)$/.test(plain) || /^\s*\[\//.test(line)) return null;
  } else if (!LOOSE.test(line) && !exact) return null;
  const phrase = new RegExp(`^(?:${PHRASES})\\b`).test(plain);
  return { name: (exact?.[1] ?? (bracket ? plain : '')).replace(/pre-?\s?chorus/, 'prechorus'), level: (phrase ? 0 : 2) + (bracket ? 1 : 0) };
}

/** The section title written just above each system, and the wording of a title line without brackets or counts. */
export const titleText = (line: string) => line.replace(COUNT, ' ').replace(/[[\]:]|\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
export function titles(blocks: TextBlock[]): Map<number, string> {
  const found = new Map<number, string>();
  blocks.forEach((b, i) => {
    const after = blocks[i + 1], line = b.kind === 'text' && after?.kind === 'system' ? b.lines.findLast(isHeading) : undefined;
    if (line !== undefined && after.kind === 'system') found.set(after.index, titleText(line));
  });
  return found;
}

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
    const title = rest.findLastIndex(l => isHeading(l.text));
    if (title >= 0) {
      const mark = rest.slice(title).find((l, k) => (k === 0 || markerOnly(l.text)) && repeatCount(l.text));
      if (mark) add(after.index, sectionEnd(i + 1), repeatCount(mark.text));
    } else if (markerOnly(rest.at(-1)!.text)) add(after.index, after.index, repeatCount(rest.at(-1)!.text));
  });
  return found.sort(outerFirst);
}
/** Finds section titles with no notes of their own that name an earlier section. */
export function detectReplays(blocks: TextBlock[], repeats: Repeat[]): Replay[] {
  interface Section extends Heading { text: string; block: number; line: number; from: number; to: number; filled: boolean; refersTo?: Section }
  const sections: Section[] = [];
  let systems = 0;
  blocks.forEach((b, block) => {
    if (b.kind === 'system') { systems++; return; }
    b.lines.forEach((text, line) => { const h = heading(text); if (h) sections.push({ ...h, text, block, line, from: systems, to: -1, filled: false }); });
  });
  sections.forEach((s, i) => {
    // "[Verse]" may contain a "Riff 1" title, so only a title of the same rank or higher ends a section.
    s.to = (sections.slice(i + 1).find(n => n.level >= s.level)?.from ?? systems) - 1;
    s.filled = s.to >= s.from;
  });
  /** Later verses and choruses usually repeat the first one; "Solo 2" or "Riff B" would not. */
  const base = (name: string) => /^(?:(?:final|last|first|second|third)\s+)?(verse|chorus|prechorus)(?:\s+(?:\d+|[ivx]+))?$/.exec(name)?.[1] ?? name;
  for (const rank of [0, 1, 2, 3]) sections.forEach((s, i) => {
    if (s.level !== rank || s.filled || !s.name) return;
    const next = sections.slice(i + 1).findIndex(n => n.level >= s.level), end = next < 0 ? sections.length : i + 1 + next;
    if (sections.slice(i + 1, end).some(c => c.refersTo)) return; // spelled out as riffs named elsewhere
    const earlier = sections.slice(0, i).filter(e => e.filled && e.name);
    s.refersTo = earlier.findLast(e => e.name === s.name) ?? earlier.findLast(e => base(e.name) === base(s.name));
  });
  return sections.flatMap(s => {
    const e = s.refersTo;
    if (!e) return [];
    const whole = repeats.find(r => r.from === e.from && r.to === e.to);
    return [{ at: s.from, from: e.from, to: e.to, times: repeatCount(s.text) || whole?.times || 1, name: e.name, block: s.block, line: s.line }];
  });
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

/** One system being played; `via` is the replay it belongs to, or -1 where it is written. */
export interface Step { system: number; via: number }

/** The whole song, one system at a time, in the order it is played. */
export function playSteps(systems: number, repeats: Repeat[], replays: Replay[] = []): Step[] {
  const LIMIT = 5000;
  const expand = (from: number, to: number, list: Repeat[], via: number, outermost: boolean): Step[] => {
    const out: Step[] = [];
    const replay = (at: number) => {
      if (via < 0) replays.forEach((r, k) => {
        if (r.at !== at) return;
        const body = expand(r.from, r.to, repeats.filter(x => x.from >= r.from && x.to <= r.to && !(x.from === r.from && x.to === r.to)), k, false);
        for (let n = 0; n < r.times && out.length < LIMIT; n++) out.push(...body);
      });
    };
    for (let i = from; i <= to;) {
      if (i > from || outermost) replay(i);
      const r = list.find(x => x.from === i && x.to <= to);
      if (!r) { out.push({ system: i++, via }); continue; }
      const body = expand(r.from, r.to, list.filter(x => x !== r && x.from >= r.from && x.to <= r.to), via, false);
      for (let k = 0; k < r.times && out.length < LIMIT; k++) out.push(...body);
      i = r.to + 1;
    }
    if (outermost) replay(to + 1);
    return out;
  };
  return expand(0, systems - 1, [...repeats].sort(outerFirst), -1, true);
}
export const playOrder = (systems: number, repeats: Repeat[], replays: Replay[] = []): number[] => playSteps(systems, repeats, replays).map(s => s.system);

/** Keeps sync points on the same notes (and pass, where it still exists) when the playing order changes. */
export function movePins(pins: Pin[], from: number[], to: number[]): Pin[] {
  const moved: Pin[] = [];
  for (const p of pins) {
    const at = Math.min(from.length - 1, Math.max(0, Math.floor(p.s))), system = from[at];
    const pass = from.slice(0, at).filter(s => s === system).length;
    const places = to.flatMap((s, i) => (s === system ? [i] : []));
    if (!places.length) continue;
    const s = places[Math.min(pass, places.length - 1)] + (p.s - at);
    if (!moved.length || s > moved.at(-1)!.s) moved.push({ ...p, s });
  }
  return moved;
}

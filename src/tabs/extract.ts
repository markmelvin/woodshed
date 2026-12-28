/** Picks the tab out of everything on a web page that was copied whole: menus, adverts, ratings, comments. */
import { isHeading } from './repeats';
import { parseTextTab, tabLines } from './textparse';

/** Lines that are part of a site rather than of a tab. */
const FURNITURE = /^\W*(?:advert(?:isement)?s?|sponsored|remove ads|autoscroll|auto-scroll|print|download( pdf)?|save|share|edit|report( bad)?( tab)?|favou?rites?|add to .*|transpose|font( size)?|simplify|play(back)?|tuner|metronome|chords?|sign ?(up|in)|log ?(in|out)|register|menu|search|home|next|previous|close|x|cookies?.*|accept( all)?|loading\W*|views?|[\d,. ]+[km]? views.*|rating.*|rate this.*|[\d,.]+ ?(votes?|ratings?|comments?|likes?)|you may also like|try .* pro\b.*|get .* pro\b.*|all rights reserved.*|terms.*|privacy.*|https?:\S+)\W*$/i;
/** From here on it is the site again. */
const OVER = /^\W*(?:(?:[\d,]+ )?comments?|(?:add|write|leave|post) (?:a|your) (?:comment|reply|review)|related (?:tabs|songs|artists).*|more (?:tabs|songs|versions|by)\b.*|other versions.*|similar .*|last (?:update|edit).*|please,? rate.*|rate this tab.*|welcome offer.*|©.*|copyright.*|about (?:us|this site)|you (?:may|might) also like.*|(?:all )?artists:?(?: [a-z0-9]){3,}.*)\W*$/i;
/** What a tab's author writes above it. */
const PREAMBLE = /\b(?:tuning|tuned|capo|tempo|bpm|key|tabbed|transcribed|artist|song|album|title|legend|intro|standard|half[- ]step|drop[- ]?d)\b|^\s*[|:]?\s*(?:h|p|b|r|\/|\\|~|x)\s*[|:=-]\s*\w/i;

/** The tab on its own, or null when there is none in the text. */
export function extractTab(source: string): string | null {
  const blocks = parseTextTab(source), first = blocks.find(b => b.kind === 'system'), last = blocks.findLast(b => b.kind === 'system');
  if (!first || !last) return null;
  const lines = tabLines(source), staff = new Set(blocks.flatMap(b => (b.kind === 'system' ? b.lines.map((_, i) => b.at + i) : [])));
  // Up from the first staff, as far as the lines still talk about the tab.
  let start = first.at;
  for (let i = first.at - 1, idle = 0; i >= 0 && idle < 4; i--) {
    const l = lines[i];
    if (FURNITURE.test(l) || OVER.test(l)) break;
    if (!l.trim()) continue;
    if (isHeading(l) || PREAMBLE.test(l)) { start = i; idle = 0; } else idle++;
  }
  // Down from there until the site takes over. A staff in a comment does not count.
  let end = last.at + last.lines.length;
  for (let i = first.at; i < lines.length; i++) if (!staff.has(i) && OVER.test(lines[i])) { end = Math.min(end, i); break; }
  // Section titles after the last staff still matter: they can replay earlier parts.
  if (end === last.at + last.lines.length) for (let i = end, idle = 0; i < lines.length && idle < 4; i++) {
    const l = lines[i];
    if (FURNITURE.test(l) || OVER.test(l)) break;
    if (!l.trim()) continue;
    if (isHeading(l) || /^\W*(?:x\s?\d+|\d+\s?x|repeat\b.*)\W*$/i.test(l)) { end = i + 1; idle = 0; } else idle++;
  }
  const kept = lines.slice(start, end).filter((l, i) => staff.has(start + i) || !FURNITURE.test(l));
  return kept.join('\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

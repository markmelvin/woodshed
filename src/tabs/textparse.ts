/** Finds the staff systems in a plain-text (ASCII) tab. */
export type TextBlock = { kind: 'text'; /** line of the source it starts on */ at: number; lines: string[] } | System;
export type System =
  { kind: 'system'; at: number; lines: string[]; index: number; /** first column of music */ start: number; /** column just past the music */ width: number;
      /** `lines` without the words after them */ staff: string[];
      /** words written after the staff, such as "x2" */ tails: string[] };

const LABEL = /^\s*(?:[A-Ga-g][#b♯♭]?\d?)?\s*[|:‖]?/;

/** Splits "e|--0--2--| x2" into the staff and what is written after it. */
function splitTail(line: string): { staff: string; tail: string } {
  const end = line.lastIndexOf('|') + 1;
  if (end > 6 && !/[-–—]/.test(line.slice(end))) return { staff: line.slice(0, end), tail: line.slice(end).trim() };
  const open = /^(.*[-–—\d])\s+(\(?(?:x\s*\d+|\d+\s*x)\)?)\s*$/i.exec(line);
  return open ? { staff: open[1], tail: open[2] } : { staff: line.trimEnd(), tail: '' };
}

function isStaffLine(line: string): boolean {
  const body = splitTail(line).staff.replace(LABEL, '');
  if (body.length < 6) return false;
  const dashes = (body.match(/[-–—]/g) ?? []).length;
  const allowed = (body.match(/[-–—\d|xXhpbrtsvgoPMHTS/\\~()<>=*.^:\s]/g) ?? []).length;
  return dashes >= 4 && dashes / body.length > 0.25 && allowed / body.length > 0.9;
}

export const tabLines = (source: string): string[] => source.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');

export function parseTextTab(source: string): TextBlock[] {
  const lines = tabLines(source);
  const blocks: TextBlock[] = [];
  let text: string[] = [];
  let count = 0;
  const flush = (end: number) => { if (text.some(l => l.trim())) blocks.push({ kind: 'text', at: end - text.length, lines: text }); text = []; };
  for (let i = 0; i < lines.length;) {
    let end = i;
    while (end < lines.length && isStaffLine(lines[end])) end++;
    if (end - i >= 4 && end - i <= 8) {
      flush(i);
      const system = lines.slice(i, end), split = system.map(splitTail);
      blocks.push({
        kind: 'system', at: i, lines: system, index: count++,
        start: Math.min(...system.map(l => LABEL.exec(l)![0].length)),
        width: Math.max(...split.map(s => s.staff.length)),
        staff: split.map(s => s.staff),
        tails: split.map(s => s.tail).filter(Boolean),
      });
      i = end;
    } else { text.push(lines[i]); i++; }
  }
  flush(lines.length);
  return blocks;
}

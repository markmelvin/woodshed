/** Finds the staff systems in a plain-text (ASCII) tab. */
export type TextBlock =
  | { kind: 'text'; lines: string[] }
  | { kind: 'system'; lines: string[]; index: number; /** columns before the first bar */ start: number; width: number };

const LABEL = /^\s*(?:[A-Ga-g][#b♯♭]?\d?)?\s*[|:‖]?/;

function isStaffLine(line: string): boolean {
  const body = line.replace(LABEL, '');
  if (body.length < 6) return false;
  const dashes = (body.match(/[-–—]/g) ?? []).length;
  const allowed = (body.match(/[-–—\d|xXhpbrtsvgPMHTS/\\~()<>=*.^:\s]/g) ?? []).length;
  return dashes >= 4 && dashes / body.length > 0.25 && allowed / body.length > 0.9;
}

export function parseTextTab(source: string): TextBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const blocks: TextBlock[] = [];
  let text: string[] = [];
  let count = 0;
  const flush = () => { if (text.some(l => l.trim())) blocks.push({ kind: 'text', lines: text }); text = []; };
  for (let i = 0; i < lines.length;) {
    let end = i;
    while (end < lines.length && isStaffLine(lines[end])) end++;
    if (end - i >= 4 && end - i <= 8) {
      flush();
      const system = lines.slice(i, end);
      blocks.push({
        kind: 'system', lines: system, index: count++,
        start: Math.min(...system.map(l => LABEL.exec(l)![0].length)),
        width: Math.max(...system.map(l => l.trimEnd().length)),
      });
      i = end;
    } else { text.push(lines[i]); i++; }
  }
  flush();
  return blocks;
}

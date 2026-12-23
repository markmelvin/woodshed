import { describe, expect, it } from 'vitest';
import { TabLine } from '../src/tabs/line';
import { detectRepeats, detectReplays, playSteps, titles } from '../src/tabs/repeats';
import { parseTextTab } from '../src/tabs/textparse';

function build(text: string): TabLine {
  const blocks = parseTextTab(text), repeats = detectRepeats(blocks), replays = detectReplays(blocks, repeats);
  return new TabLine(blocks, playSteps(blocks.filter(b => b.kind === 'system').length, repeats, replays), titles(blocks), replays.map(r => r.name));
}
const bass = (a: string, tail = '') => [a.replace(/[^|]/g, '-'), a.replace(/[^|]/g, '-'), a, a.replace(/[^|]/g, '-')].map((l, i) => 'GDAE'[i] + '|' + l + (i ? '' : tail)).join('\n');
const at = (l: TabLine) => l.notes.map(n => Number(n.at.toFixed(3)));

describe('TabLine', () => {
  it('spreads notes evenly through bars, ignoring the padding after bar lines', () => {
    expect(at(build(bass('--0--2--3--5--|--7-----8-----|')))).toEqual([0, 0.25, 0.5, 0.75, 1, 1.5]);
    expect(at(build(bass('0-2-3-5-|7---8---|')))).toEqual([0, 0.25, 0.5, 0.75, 1, 1.5]);
  });
  it('makes bars equally long however wide they were typed', () => {
    const l = build(bass('-0---2---|-3---5---3---5---|'));
    expect(l.bars).toEqual([0, 1]);
    expect(at(l)).toEqual([0, 0.5, 1, 1.25, 1.5, 1.75]);
  });
  it('judges lines without bar lines by their width', () => {
    const l = build([bass('-0---2---'), bass('-0---2---0---2---')].join('\n\n'));
    expect(l.bars.length).toBe(2);
    expect(l.total).toBeGreaterThan(1.4);
  });
  it('unrolls repeats and replays, with a named section for each', () => {
    const l = build(`[Verse]\n${bass('-0---2---|')}\n\n[Chorus] x2\n${bass('-3---5---|')}\n\n[Chorus]\n\n[Outro]\n${bass('-7---8---|')}`);
    expect(l.sections.map(s => `${s.name.toLowerCase()} ${s.from}-${s.to}`)).toEqual(['verse 0-1', 'chorus 1-2', 'chorus 2-3', 'chorus 3-4', 'chorus 4-5', 'outro 5-6']);
    expect(l.notes.map(n => n.text).join(' ')).toBe('0 2 3 5 3 5 3 5 3 5 7 8');
  });
  it('reads two-digit frets, dead notes, ghost notes and techniques', () => {
    const l = build(bass('-12-x--(5)--3h5--7/9~~-1/11-|'));
    expect(l.notes.map(n => n.text)).toEqual(['12', 'x', '(5)', '3', '5', '7', '9', '1', '11']);
    expect(l.marks.map(n => n.text)).toEqual(['h', '/', '~~', '/']);
    const bend = build(bass('-12b13----|')); expect(bend.marks[0].at).toBeCloseTo((bend.notes[0].at + bend.notes[1].at) / 2, 6);
  });
  it('leaves out words and counts written after the staff', () => {
    expect(build(bass('-0---2---|', ' x2')).notes.map(n => n.text)).toEqual(['0', '2', '0', '2']);
  });
  it('converts to bars and back', () => {
    const l = build([bass('--0--2--3--5--|--7-----8-----|'), bass('--0--2--3--5--')].join('\n\n'));
    for (const n of l.notes) { expect(l.toBars(n.s)).toBeCloseTo(n.at, 6); expect(l.toLines(n.at)).toBeCloseTo(n.s, 6); }
    let last = -1;
    for (let s = -0.5; s < 2.5; s += 0.01) { const b = l.toBars(s); expect(b).toBeGreaterThanOrEqual(last - 1e-9); last = b; }
    expect(l.toLines(l.toBars(-0.5))).toBe(-0.5);
    expect(l.toLines(l.toBars(2.5))).toBeCloseTo(2.5, 6);
  });
  it('snaps a near miss onto the note', () => {
    const l = build(bass('--0--2--3--5--|')), n = l.notes[1];
    expect(l.snap(n.s + l.column(n.s))).toBe(n.s);
    const far = n.s + l.column(n.s) * 1.5;
    expect(l.snap(far)).toBe(far);
  });
});

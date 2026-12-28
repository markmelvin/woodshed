import { describe, expect, it } from 'vitest';
import { addBar, copyBar, deleteBar, isolate, moveNote, pasteBar, removeNote, setFret, shiftPins, systems, toggleMark, type TabText } from '../src/tabs/edit';
import { TabLine } from '../src/tabs/line';
import { detectRepeats, detectReplays, playSteps } from '../src/tabs/repeats';
import { parseTextTab } from '../src/tabs/textparse';

const tab = (...rows: string[]): TabText => ({ text: rows.join('\n'), repeats: [], replays: [] });
const T = tab('G|-------------|', 'D|-5h7-12------|', 'A|-3----10-----| x2', 'E|-------------|');
const rows = (t: TabText) => t.text.split('\n');
const at = (row: number, col: number) => ({ system: 0, row, col });
const line = (t: TabText) => { const b = parseTextTab(t.text); return new TabLine(b, playSteps(systems(t.text).length, t.repeats, t.replays), new Map(), t.replays.map(r => r.name)); };

describe('editing notes', () => {
  it('replaces, adds and removes, leaving words after the staff alone', () => {
    expect(rows(setFret(T, at(2, 3), '5').tab)[2]).toBe('A|-5----10-----| x2');
    expect(rows(setFret(T, at(0, 9), '9').tab)[0]).toBe('G|-------9-----|');
    expect(rows(removeNote(T, at(2, 8))!.tab)[2]).toBe('A|-3-----------| x2');
    expect(removeNote(T, at(0, 5))).toBeNull();
  });
  it('makes room for longer numbers without splitting others or moving bar lines apart', () => {
    const e = setFret(T, at(1, 3), '10'), r = rows(e.tab);
    expect(r[1]).toBe('D|-10h7-12------|');
    expect(r[2]).toBe('A|-3-----10-----| x2');
    expect(new Set(systems(e.tab.text)[0].staff.map(s => s.length)).size).toBe(1);
    expect(rows(setFret(T, at(2, 8), '9').tab)[2]).toBe('A|-3----9------| x2');
    expect(rows(setFret(T, at(2, 3), '12').tab)[2]).toBe('A|-12---10-----| x2');
  });
  it('keeps neighbouring numbers apart', () => {
    for (const col of [2, 4, 7, 10]) for (const fret of ['1', '12']) {
      const e = setFret(T, at(2, col), fret), notes = line(e.tab).notes.filter(n => n.row === 2).map(n => n.text).sort();
      expect(notes).toEqual([fret, '3', '10'].sort());
      expect(line(e.tab).notes.find(n => n.row === 2 && n.col === e.col)!.text).toBe(fret);
      expect(line(e.tab).notes.filter(n => n.row === 1).map(n => n.text)).toEqual(['5', '7', '12']);
    }
  });
  it('handles brackets and technique marks', () => {
    const g = tab('G|--(10)--5~~--|', 'D|------------|', 'A|------------|', 'E|------------|');
    expect(rows(setFret(g, at(0, 5), '9').tab)[0]).toBe('G|--(9)---5~~--|');
    expect(rows(removeNote(g, at(0, 5))!.tab)[0]).toBe('G|--------5~~--|');
    expect(rows(removeNote(g, at(0, 10))!.tab)[0]).toBe('G|--(10)-------|');
    expect(rows(removeNote(T, at(1, 5))!.tab)[1]).toBe('D|-5---12------|');
    expect(rows(toggleMark(T, at(1, 3), 'p')!.tab)[1]).toBe('D|-5p7-12------|');
    expect(rows(toggleMark(T, at(1, 3), 'h')!.tab)[1]).toBe('D|-5-7-12------|');
    expect(rows(toggleMark(T, at(1, 7), '~')!.tab)[1]).toBe('D|-5h7-12~-----|');
  });
  it('moves a note to another string', () => {
    const r = rows(moveNote(T, at(2, 8), 1)!.tab);
    expect([r[2], r[3]]).toEqual(['A|-3-----------| x2', 'E|------10-----|']);
    expect(moveNote(T, at(3, 3), 1)).toBeNull();
    expect(() => moveNote(T, at(2, 3), -1)).toThrow('already');
  });
});

describe('editing bars', () => {
  const two = tab('G|--1--|--2--|', 'D|--3--|--4--|', 'A|-----|-----|', 'E|-----|-----|');
  it('copies, pastes, adds and deletes', () => {
    const first = copyBar(two.text, 0, 4);
    expect(first).toEqual(['--1--', '--3--', '-----', '-----']);
    expect(rows(pasteBar(two, 0, 9, first).tab)[0]).toBe('G|--1--|--1--|');
    const more = addBar(two, 0, 4);
    expect(rows(more.tab)[0]).toBe('G|--1--|--------|--2--|'); expect(more.col).toBe(8);
    expect(rows(deleteBar(two, 0, 4).tab)[0]).toBe('G|--2--|');
    expect(() => deleteBar(deleteBar(two, 0, 4).tab, 0, 3)).toThrow('at least one');
    expect(() => pasteBar(two, 0, 4, ['---'])).toThrow('1 strings');
    const open = tab(...rows(two).map(r => r.slice(0, -1))); expect(rows(addBar(open, 0, 9).tab)[0]).toBe('G|--1--|--2--|--------');
  });
  it('keeps sync points on their notes', () => {
    const notes = (t: TabText) => line(t).notes, pins = notes(two).map((n, i) => ({ t: i, s: n.s })).filter((_, i) => i % 2 === 0);
    for (const e of [addBar(two, 0, 4), setFret(two, at(0, 4), '12'), setFret(two, at(3, 8), '7')]) {
      const moved = shiftPins(pins, [0], 0, two.text, e), now = notes(e.tab);
      expect(moved[1].s).toBeCloseTo(now.find(n => n.text === '2')!.s, 9);
      expect(moved[0].s).toBeCloseTo(now.find(n => n.text === '3')!.s, 9);
    }
    expect(shiftPins(pins, [0], 0, two.text, deleteBar(two, 0, 4)).length).toBe(1);
  });
});

describe('changing one pass of a repeat', () => {
  const played = (t: TabText) => line(t).notes.map(n => `${n.at.toFixed(3)}:${n.row}:${n.text}`).join(' ');
  const staff = (n: number) => Array.from({ length: 4 }, (_, r) => `${'GDAE'[r]}|--${r === 2 ? n : '-'}---${r === 1 ? n + 1 : '-'}--|`).join('\n');
  const detect = (text: string): TabText => { const b = parseTextTab(text), repeats = detectRepeats(b); return { text, repeats, replays: detectReplays(b, repeats) }; };
  it('splits a simple repeat', () => {
    const t = isolate({ text: staff(1), repeats: [{ from: 0, to: 0, times: 4 }], replays: [] }, 2);
    expect(t.repeats).toEqual([{ from: 0, to: 0, times: 2 }]);
    expect(systems(t.text).length).toBe(3);
  });
  it('never changes what is played, however repeats and replays are nested', () => {
    let seed = 11; const pick = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    let tried = 0;
    for (let song = 0; song < 1500; song++) {
      const parts: string[] = [], names = ['Verse', 'Chorus', 'Bridge'], used: string[] = [];
      for (let k = 0, n = 0; k < 6; k++) {
        const name = names[pick(3)];
        if (used.includes(name) && pick(3)) { parts.push(`[${name}]${pick(2) ? ' x2' : ''}\nla la`); continue; }
        used.push(name);
        parts.push(`[${name}]${pick(3) ? '' : ' x3'}\n${Array.from({ length: 1 + pick(3) }, () => staff(++n % 9)).join(pick(2) ? '\n\n' : '\nsome words\n')}`);
      }
      const t = detect(parts.join('\n\n')), count = systems(t.text).length;
      if (count > 2) { const from = pick(count - 1); const next = { from, to: from + 1, times: 2 }; if (!t.repeats.some(r => r.from <= next.to && next.from <= r.to)) t.repeats.push(next); }
      const steps = playSteps(count, t.repeats, t.replays), step = pick(steps.length), before = played(t), after = isolate(t, step);
      expect(played(after)).toBe(before);
      const l = line(after); expect(l.passes(step)).toBe(1);
      const e = setFret(after, { system: l.system(step), row: 3, col: 5 }, '9');
      expect(line(e.tab).notes.filter(n => n.row === 3 && n.text === '9').map(n => n.step)).toEqual([step]);
      if (after !== t) tried++;
    }
    expect(tried).toBeGreaterThan(500);
  });
});

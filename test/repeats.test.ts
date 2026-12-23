import { describe, expect, it } from 'vitest';
import { changeRepeat, detectRepeats, detectReplays, movePins, playOrder, repeatCount } from '../src/tabs/repeats';
import { parseTextTab } from '../src/tabs/textparse';

const staff = (tail = '', body = '--3--3--5--5--') => ['G', 'D', 'A', 'E'].map((s, i) => `${s}|${body}|${i === 1 ? tail : ''}`).join('\n');
const detect = (...parts: string[]) => detectRepeats(parseTextTab(parts.join('\n')));

it('reads the ways people write repeats, and not fret numbers or prose', () => {
  for (const [text, n] of [['x2', 2], ['(2x)', 2], ['X 4', 4], ['[x3]', 3], ['play 3 times', 3], ['repeat twice', 2], ['Repeat', 2], ['Chorus x2', 2]] as const) expect(repeatCount(text), text).toBe(n);
  for (const text of ['', 'x', '022100', 'Gmaj7', '4x4 beat-x2y', '1x', '120 bpm', 'repeat until fade', '0x32']) expect(repeatCount(text), text).toBe(0);
});
describe('detectRepeats', () => {
  it('finds markers at the end of a staff and leaves the cursor width alone', () => {
    const blocks = parseTextTab(staff(' x2'));
    expect(detectRepeats(blocks)).toEqual([{ from: 0, to: 0, times: 2 }]);
    expect(blocks[0]).toMatchObject({ kind: 'system', width: staff().split('\n')[0].length });
    expect(detect(staff('  (4x)'), '', staff())).toEqual([{ from: 0, to: 0, times: 4 }]);
    expect(detect(staff(' play 3 times'))).toEqual([{ from: 0, to: 0, times: 3 }]);
  });
  it('finds a staff with no closing bar line', () => {
    expect(detect('G|--0--2--5-- x2\nD|------------\nA|------------\nE|------------')).toEqual([{ from: 0, to: 0, times: 2 }]);
  });
  it('gives a marker on its own line to the staff it sits next to', () => {
    expect(detect(staff(), '2x', '', staff())).toEqual([{ from: 0, to: 0, times: 2 }]);
    expect(detect(staff(), '', '2x', '', staff())).toEqual([{ from: 0, to: 0, times: 2 }]);
    expect(detect(staff(), '', '2x', staff())).toEqual([{ from: 1, to: 1, times: 2 }]);
  });
  it('applies a marked heading to its whole section', () => {
    expect(detect('[Verse] x2', staff(), '', staff(), '', '[Chorus]', staff())).toEqual([{ from: 0, to: 1, times: 2 }]);
  });
  it('follows repeat signs across lines', () => {
    expect(detect(staff('', ':-3--3--5--5--'), staff().replace(/^/, '\n'), '', staff(' x3', '--3--3--5--5-:'))).toEqual([{ from: 0, to: 2, times: 3 }]);
  });
  it('finds nothing in a plain tab', () => expect(detect('Tuning: standard, 120 bpm', staff(), '', 'let it ring', staff())).toEqual([]));
});
it('unrolls nested repeats', () => {
  expect(playOrder(4, [{ from: 1, to: 1, times: 2 }])).toEqual([0, 1, 1, 2, 3]);
  expect(playOrder(4, [{ from: 0, to: 2, times: 2 }, { from: 1, to: 1, times: 3 }])).toEqual([0, 1, 1, 1, 2, 0, 1, 1, 1, 2, 3]);
});
it('edits repeats without leaving half-overlaps', () => {
  const a = { from: 0, to: 1, times: 2 }, b = { from: 3, to: 3, times: 2 };
  expect(changeRepeat([a, b], b, { from: 1, to: 3, times: 2 })).toEqual([{ from: 1, to: 3, times: 2 }]);
  expect(changeRepeat([a, b], b, { ...b, times: 1 })).toEqual([a]);
  expect(changeRepeat([a, b], null, { from: 0, to: 3, times: 2 })).toHaveLength(3);
});
it('keeps sync points on the same notes when repeats change', () => {
  const pins = [{ t: 5, s: 0 }, { t: 60, s: 2.5 }];
  expect(movePins(pins, [0, 1, 2], [0, 0, 1, 1, 2])).toEqual([{ t: 5, s: 0 }, { t: 60, s: 4.5 }]);
  expect(movePins([{ t: 5, s: 1.25 }], [0, 0, 1], [0, 1])).toEqual([{ t: 5, s: 0.25 }]);
});
describe('sections named again without notes', () => {
  const plan = (...parts: string[]) => {
    const blocks = parseTextTab(parts.join('\n')), repeats = detectRepeats(blocks), replays = detectReplays(blocks, repeats);
    return playOrder(blocks.filter(b => b.kind === 'system').length, repeats, replays);
  };
  const V = ['[Verse 1]', staff(), ''], C = ['[Chorus]', staff(), '', staff(), ''];
  it('plays the earlier section there', () => {
    expect(plan(...V, ...C, '[Verse 2]', 'words only', '', '[Chorus]', '', '[Outro]', staff())).toEqual([0, 1, 2, 0, 1, 2, 3]);
    expect(plan(...V, ...C, '[Bridge]', staff(), '', '[Chorus]')).toEqual([0, 1, 2, 3, 1, 2]);
  });
  it('reads the common spellings', () => {
    for (const t of ['Chorus', 'CHORUS:', '[Chorus 2]', '[Final Chorus]', 'Repeat Chorus', '(back to the chorus)'.slice(1, -1)]) expect(plan(...V, ...C, t), t).toEqual([0, 1, 2, 1, 2]);
  });
  it('honours repeat counts on either title', () => {
    expect(plan(...C, '[Chorus] x2')).toEqual([0, 1, 0, 1, 0, 1]);
    expect(plan('[Chorus] x2', staff(), '', '[Chorus]')).toEqual([0, 0, 0, 0]);
    expect(plan('[Chorus]', staff(' x3'), '', staff(), '', '[Chorus]')).toEqual([0, 0, 0, 1, 0, 0, 0, 1]);
  });
  it('uses the latest version of a section', () => expect(plan(...C, '[Chorus]', staff(), '', '[Chorus]')).toEqual([0, 1, 2, 2]));
  it('leaves sections alone that have notes, are new, or only look alike', () => {
    expect(plan(...V, '[Verse 2]', 'Riff 1', staff())).toEqual([0, 1]);
    expect(plan('[Solo 1]', staff(), '', '[Solo 2]')).toEqual([0]);
    expect(plan('Riff A', staff(), '', 'Riff B')).toEqual([0]);
    expect(plan('[Chorus]', '[tab]', staff(), '[/tab]', '[ch]G[/ch] la la', 'Chorus is played with a pick')).toEqual([0]);
  });
  it('plays riffs a section names, instead of guessing at the section', () => {
    expect(plan('[Verse 1]', 'Riff A', staff(), '', 'Riff B', staff(), '', '[Verse 2]', 'Riff A x2', '', '[Outro]', staff())).toEqual([0, 1, 0, 0, 2]);
  });
  it('can be skipped', () => {
    const r = { at: 1, from: 0, to: 0, name: 'chorus', block: 0, line: 0 };
    expect(playOrder(2, [], [{ ...r, times: 1 }])).toEqual([0, 0, 1]);
    expect(playOrder(2, [], [{ ...r, times: 0 }])).toEqual([0, 1]);
  });
});

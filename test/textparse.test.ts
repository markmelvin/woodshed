import { expect, it } from 'vitest';
import { parseTextTab } from '../src/tabs/textparse';

const guitar = ['e|-------5-7-----7-|-8-----8-2-----2-|', 'B|-----5-----5-----|---5-------3-----|', 'G|---5---------5---|-----5-------2---|',
  'D|-7-------6-------|-5-------4-------|', 'A|-----------------|-----------------|', 'E|-----------------|-----------------|'];
const bass = ['G|----------------|', 'D|----------------|', 'A|--0--0--3--3h5--|', 'E|----------------|'];

it('finds guitar and bass systems and keeps the words between them', () => {
  const blocks = parseTextTab(['Intro - slowly', '', ...guitar, '', 'Verse (x2)', ...bass, ''].join('\r\n'));
  expect(blocks.map(b => b.kind)).toEqual(['text', 'system', 'text', 'system']);
  expect(blocks[1]).toMatchObject({ index: 0, start: 2, lines: guitar });
  expect(blocks[3]).toMatchObject({ index: 1, lines: bass });
});
it('does not mistake prose or rules for staves', () => {
  expect(parseTextTab('Tuning: E A D G B E\n--------------\nPlay it loud - and - slow\nG  D  Em  C').every(b => b.kind === 'text')).toBe(true);
});

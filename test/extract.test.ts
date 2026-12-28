import { describe, expect, it } from 'vitest';
import { extractTab } from '../src/tabs/extract';

const staff = (n: number) => ['e', 'B', 'G', 'D', 'A', 'E'].map((s, i) => `${s}|--${i === 3 ? n : '-'}-----${i === 4 ? n : '-'}----|`).join('\n');
const PAGE = `Menu
Search
Sign up
Home
Some Song Tab by Some Band
1,204,331 views
Add to favorites
Tuning: E A D G B E
Capo: no capo
Author: someone [a] 1,234

[Intro]
${staff(1)}

Advertisement

[Verse] x2
${staff(2)}
words sung over the verse

[Chorus]
${staff(3)}

[Verse]
[Chorus]

Last update: Mar 3, 2019
Rating
4.8
12 comments
helpfulperson
Bar 2 should be
${staff(9)}
About us`;

describe('extractTab', () => {
  it('keeps the tab and drops the page around it', () => {
    const t = extractTab(PAGE)!;
    expect(t.startsWith('Tuning: E A D G B E')).toBe(true);
    expect(t.endsWith('[Verse]\n[Chorus]')).toBe(true);
    for (const s of ['[Intro]', '[Verse] x2', staff(1), staff(2), staff(3), 'words sung']) expect(t).toContain(s);
    for (const s of ['Menu', 'views', 'Advertisement', 'favorites', 'comments', 'should be', 'About us', '--9-']) expect(t).not.toContain(s);
  });
  it('leaves a tab that was copied on its own as it is', () => {
    const own = `Riff 1\n${staff(4)}\n\nx3\n\nSolo\n${staff(5)}`;
    expect(extractTab(own)).toBe(own);
    expect(extractTab(`${staff(4)} x2`)).toBe(`${staff(4)} x2`);
  });
  it('finds nothing where there is nothing', () => { expect(extractTab('Just some words\n[Chorus]\nAm  G  C')).toBeNull(); });
});

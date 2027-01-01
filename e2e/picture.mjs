// Drives reading tab from pictures: made-up tab is drawn, read back, checked and used.
import { drawTab } from './draw-tab.mjs';
import { openSong } from './fixtures.mjs';
import { check, finish, launch, serve, shot } from './lib.mjs';

const server = await serve(), { browser, page, errors } = await launch();
const wait = ms => page.waitForTimeout(ms);
const beats = (...b) => b.map(([len, notes, held]) => ({ len, notes, held })), e = n => [2, n];
const NAMES = ['D', 'A', 'F', 'C', 'G', 'D'];
const BARS = [
  { title: 'Verse 1', beats: beats(e({ 5: 0 }), e({ 4: 11 }), e({ 4: 9 }), e({ 5: 0 }), [4, { 3: 7, 2: 8 }], [4, { 1: 10 }]), words: [[0, 'Green'], [2, 'ri'], [3, '-'], [4, 'ver']] },
  { beats: beats([6, { 0: 1, 1: 3 }], [2, { 1: 24 }], [8, { 2: 'X' }]), words: [[0, 'carry'], [1, 'me']] },
  { opens: true, beats: beats([1, { 0: 5 }], [1, { 0: 6 }], [2, { 0: 8 }], [4], [8, { 5: 12 }]), words: [[0, 'Over'], [4, 'stones']] },
  { ending: 1, closes: true, beats: beats([8, { 3: 2 }], [8, { 3: 2 }, true]) },
  { ending: 2, title: 'Chorus', beats: beats([16, { 0: 3, 1: 3, 2: 4, 3: 5, 4: 5, 5: 3 }]), words: [[0, 'Home']] },
  { slur: true, beats: beats([3, { 5: 17 }], [1, { 4: 14 }], [4, { 3: 20 }], [8, { 0: 0 }]) },
];
const WANT = ['0/5', '11/4', '9/4', '0/5', '8/2 7/3', '10/1', '1/0 3/1', '24/1', 'x/2', '5/0', '6/0', '8/0', '12/5', '2/3', '(2)/3', '5/0', '6/0', '8/0', '12/5', '3/0 3/1 4/2 5/3 5/4 3/5', '17/5', '14/4', '20/3', '0/0'].join(' ');
await page.addInitScript(`window.drawTab = ${drawTab}`);
const draw = async (song, style) => Buffer.from((await page.evaluate(([s, o]) => window.drawTab(s, o).toDataURL(), [song, style])).split(',')[1], 'base64');
const file = (name, buffer) => ({ name, mimeType: 'image/png', buffer });
const ready = () => page.waitForSelector('#pic-use:not([disabled])', { timeout: 60000 });
/** What the text of the tab says, note by note. */
const read = () => page.evaluate(() => [...document.querySelectorAll('.system')].map(p => p.firstChild.textContent.split('\n')).flatMap(rows => {
  const at = {}; rows.forEach((r, row) => { for (const m of r.slice(3).matchAll(/\d+|x/g)) (at[m.index] ??= []).push(`${r[2 + m.index] === '(' ? `(${m[0]})` : m[0]}/${row}`); });
  return Object.keys(at).sort((a, b) => a - b).flatMap(k => at[k]);
}).join(' '));
try {
  await page.goto(server.url); await openSong(page);
  const one = await draw({ strings: 6, names: NAMES, bars: BARS.slice(0, 4) }, { gap: 18, perLine: 2 }), two = await draw({ strings: 6, bars: BARS.slice(3), first: 4 }, { gap: 18, perLine: 3 });
  // Given in the wrong order, and overlapping by a bar.
  await page.setInputFiles('#tab-pics', [file('2.png', two), file('1.png', one)]); await ready();
  const said = await page.textContent('#pic-state'); check('pictures are read together', said.startsWith('Found 31 notes in 7 bars'), `${said} ${await page.textContent('#pic-doubts')}`);
  check('nothing was in doubt', await page.locator('#pic-doubts li').count() === 0, await page.textContent('#pic-doubts')); await shot(page, 'picture');
  await page.click('#pic-use'); await page.waitForSelector('#edit:visible'); await wait(300);
  const got = await read(); check('every note is where it was drawn', got === WANT, got);
  const text = (await page.locator('.system').allTextContents()).join('\n'); check('the tuning is read', /^D\|.*\nA\|.*\nF\|.*\nC\|.*\nG\|.*\nD\|/.test(text));
  check('section titles are kept', /\[Verse 1\][^]*\[Chorus\]/.test(await page.textContent('.text-tab')));
  await page.click('#lyrics-edit'); const words = await page.inputValue('#words-text'); await page.click('#words form button');
  check('lyrics come along', words.replace(/\n/g, ' ') === 'Green river carry me Over stones Over stones Home', words);
  // Seven bars over 30 s: moving the first note moves the words with it. The playhead hides the first of them.
  const starts = () => page.evaluate(() => { const c = document.getElementById('lyrics'), d = c.getContext('2d').getImageData(0, c.height - 3, c.width, 1).data, out = []; for (let x = 0; x < c.width; x++) if (d[x * 4] > 200 && d[x * 4 + 2] < 90 && !(d[x * 4 - 4] > 200 && d[x * 4 - 2] < 90)) out.push(x / c.width * 30); return out; });
  await page.click('#zoom-all'); await wait(400); const before = await starts();
  await page.click('#sync'); await page.keyboard.press('ArrowRight'); await wait(200); await page.click('#pin-start'); await wait(300); const after = await starts();
  check('the words follow the tab', before.length > 2 && Math.abs(after.at(-1) - before.at(-1) - 5) < 0.3, `${before.map(t => t.toFixed(1))} → ${after.map(t => t.toFixed(1))}`);
  await wait(400); await page.reload(); await page.click('#songs .name'); await page.waitForSelector('#lyrics-edit:visible'); await wait(400); await page.click('#zoom-all'); await wait(300);
  check('and still do after a reload', Math.abs((await starts()).at(-1) - after.at(-1)) < 0.3);
  // A light page at the size of an ordinary screen, pasted; then a picture without any tab.
  await page.click('#part-add');
  const light = await draw({ strings: 4, names: ['G', 'D', 'A', 'E'], bars: [{ beats: beats(e({ 3: 3 }), e({ 3: 5 }), e({ 2: 7 }), e({ 2: 9 }), [8, { 1: 12 }]) }, { beats: beats([12, { 3: 10 }], [4, { 0: 14 }]) }] }, { dark: false, gap: 12 });
  await page.evaluate(async b64 => { const d = new DataTransfer(); d.items.add(new File([await (await fetch(`data:image/png;base64,${b64}`)).blob()], 'x.png', { type: 'image/png' })); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, light.toString('base64'));
  await ready(); await page.setInputFiles('#pic-more', file('blank.png', Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; c.getContext('2d').fillRect(0, 0, 400, 300); return c.toDataURL(); })).split(',')[1], 'base64')));
  await page.waitForFunction(() => document.getElementById('pic-error').textContent); check('a picture without tab is refused, the others stay', (await page.textContent('#pic-error')).startsWith('No tab was found') && await page.isEnabled('#pic-use'), await page.textContent('#pic-error'));
  await page.setViewportSize({ width: 390, height: 800 }); await wait(150); check('fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('picture').scrollWidth <= document.getElementById('picture').clientWidth)); await shot(page, 'picture-phone'); await page.setViewportSize({ width: 1360, height: 900 });
  await page.click('#pic-use'); await page.waitForFunction(() => document.querySelectorAll('.part').length === 2); await wait(300);
  const bass = await read(); check('a pasted picture becomes another part', bass === '3/3 5/3 7/2 9/2 12/1 10/3 14/0' && await page.inputValue('#part-name') === 'Bass', bass);
  // A long page: its lines of tab are evenly spaced, so that one string of each could pass for a staff.
  await page.click('#part-add');
  const walk = i => ({ beats: beats(...[0, 2, 4, 5].map(f => e({ 3: f })), ...[7, 5, 4, i % 10].map(f => e({ 2: f }))), words: [[0, 'There'], [2, 'Till'], [4, 'Then']] });
  const last = { three: [2, 4], beats: beats([4, { 3: 1 }], [4, { 3: 3 }], e({ 2: 5 }), e({ 2: 7 }), e({ 2: 8 }), [4, { 1: 9 }]) };
  const long = await draw({ strings: 4, names: ['G', 'D', 'A', 'E'], bars: [...Array.from({ length: 15 }, (_, i) => walk(i)), last] }, { gap: 18, perLine: 2 });
  await page.setInputFiles('#tab-pics', file('long.png', long)); await ready();
  const count = `${await page.textContent('#pic-state')} ${await page.textContent('#pic-doubts')}`; check('a long page is read to the end, triplet and all', count.startsWith('Found 126 notes in 16 bars') && await page.locator('#pic-doubts li').count() === 0, count);
  await page.click('#pic-use'); await page.waitForFunction(() => document.querySelectorAll('.part').length === 3);
  // Every string in brackets, whose ends stack up into something like a bar line, at several sizes, beside a scroll bar.
  const wall = (f, held) => [4, { 0: f, 1: 0, 2: 2, 3: 0 }, held];
  await page.click('#part-add');
  for (const gap of [14, 18, 22, 27, 31]) {
    const stacked = await draw({ strings: 4, names: ['G', 'D', 'A', 'E'], scrollbar: true, bars: Array.from({ length: 6 }, (_, i) => ({ beats: beats(wall(7 + i, i > 0), wall(12), wall(9), wall(10, true)) })) }, { gap, perLine: 2 });
    await page.setInputFiles('#tab-pics', file('stacked.png', stacked)); await ready();
    const walls = `${await page.textContent('#pic-state')} ${await page.textContent('#pic-doubts')}`; check(`stacked brackets are no bar line, nor is a scroll bar a bar, at ${gap}`, walls.startsWith('Found 96 notes in 6 bars.'), walls);
    await page.click('#picture form button');
  }
  // The same song as a PDF: a cover, then two pages out of order.
  const paper = await browser.newPage();
  await paper.setContent(`<style>@page { margin: 1cm } div { break-after: page } img { width: 100% }</style><div><h1>Made-up song</h1></div><div><img src="data:image/png;base64,${two.toString('base64')}"></div><img src="data:image/png;base64,${one.toString('base64')}">`);
  const pdf = await paper.pdf({ format: 'Letter', printBackground: true }); await paper.close();
  await page.setInputFiles('#tab-pics', { name: 'song.pdf', mimeType: 'application/pdf', buffer: pdf }); await ready();
  const printed = await page.textContent('#pic-state'); check('a PDF is read page by page', printed.startsWith('Found 31 notes in 7 bars'), printed);
  check('pages without tab are mentioned', (await page.textContent('#pic-error')) === 'No tab was found on page 1, so it was left out.', await page.textContent('#pic-error')); await shot(page, 'pdf');
  await page.click('#pic-use'); await page.waitForFunction(() => document.querySelectorAll('.part').length === 4); await wait(300);
  const fromPdf = await read(); check('every note of the PDF is where it was drawn', fromPdf === WANT, fromPdf);
  await page.click('#part-add'); await page.setInputFiles('#tab-pics', { name: 'broken.pdf', mimeType: '', buffer: Buffer.from('not a pdf') });
  await page.waitForFunction(() => document.getElementById('pic-error').textContent); check('a broken PDF is refused', (await page.textContent('#pic-error')).startsWith('That PDF could not be opened'), await page.textContent('#pic-error'));
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-picture'); }
await browser.close(); server.close(); finish();

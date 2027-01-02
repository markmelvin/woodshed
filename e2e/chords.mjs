// Drives chord names: switching them on for one part, clicking notes under them, narrow screens, and saving.
import { openSong, seekTo } from './fixtures.mjs';
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';

const server = await serve(), { browser, page, errors } = await launch();
const wait = ms => page.waitForTimeout(ms);
const RHYTHM = ['e|-0---0---3---3---|-0---0---2---2---|', 'B|-1---1---0---0---|-1---1---3---3---|', 'G|-0---0---0---0---|-2---2---2---2---|', 'D|-2---2---0---0---|-2---2---0---0---|', 'A|-3---3---2---2---|-0---0-----------|', 'E|---------3---3---|-----------------|'].join('\n');
const SOLO = RHYTHM.replace(/\d/g, (d, i) => (RHYTHM.lastIndexOf('\n', i) < 0 ? d : '-'));
const paste = async text => { await page.fill('#tab-text', text); await page.click('#tab-paste'); await wait(300); };
const height = n => page.locator('.strip').nth(n).evaluate(c => c.clientHeight);
/** Amber text, in the row between the bar numbers and the strings, by quarter of the song. */
const written = n => page.locator('.strip').nth(n).evaluate(c => {
  const k = c.width / c.clientWidth, d = c.getContext('2d').getImageData(0, 29 * k, c.width, 16 * k), out = [0, 0, 0, 0];
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i] > 180 && d.data[i + 1] > 130 && d.data[i + 2] < 190) out[Math.floor((i / 4) % d.width / d.width * 4)]++;
  return out;
});
page.on('dialog', d => d.accept());
try {
  await page.goto(server.url); await openSong(page); await paste(RHYTHM); await page.click('#zoom-all'); await wait(150);
  const plain = await height(0); await page.check('#chords'); await wait(150);
  check('ticking it adds a row of names', await height(0) === plain + 19 && (await written(0)).every(n => n > 15), `${plain} → ${await height(0)}, ${await written(0)}`);
  const box = await page.locator('.strip').boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + 28 + 19 + 21 * 0.5); await wait(300);
  check('notes can still be clicked under them', Math.abs(await seconds(page) - 15) < 0.1, `${await seconds(page)} s`); await shot(page, 'chords');
  // C G Am D, then Db Ab Bbm Eb: every name differs, and all come back.
  const look = () => page.locator('.strip').first().evaluate(c => { const k = c.width / c.clientWidth, d = c.getContext('2d').getImageData(0, 29 * k, c.width, 17 * k).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i]) | 0; return h; });
  const first = await look(); await page.click('#pitch-up'); await wait(200); const up = await look(), ink = await written(0); await shot(page, 'chords-retuned');
  await page.click('#pitch-up'); await wait(200); const two = await look(); await page.click('#pitch-reset'); await wait(200);
  check('names follow the pitch and come back with it', new Set([first, up, two]).size === 3 && ink.every(n => n > 15) && await look() === first, `${[first, up, two]}`);
  await page.click('#part-add'); await paste(SOLO); await wait(150);
  check('it is chosen for each part', !await page.isChecked('#chords') && await height(1) === plain && await height(0) === plain + 19);
  await page.getByRole('button', { name: 'Chord names for Guitar', exact: true }).click(); await wait(100); const off = await height(0);
  await page.getByRole('button', { name: 'Chord names for Guitar', exact: true }).click(); await page.getByRole('button', { name: 'Chord names for Guitar 2' }).click(); await wait(150);
  check('each part has its own button', off === plain && await page.isChecked('#chords') && (await written(1)).every(n => n === 0), `${await written(1)}`);
  // Fingerpicked: one name for the bar, in brackets.
  await page.click('#part-add'); await paste(['e|-------------0-----------|', 'B|----------1-----1--------|', 'G|-------0-----------0-----|', 'D|----2-----------------2--|', 'A|-3-----------------------|', 'E|-------------------------|'].join('\n')); await page.check('#chords'); await seekTo(page, 5); await wait(200);
  check('picked notes get a guess', (await written(2))[0] > 40 && (await written(2)).slice(1).every(n => n === 0) && await height(2) === plain + 19, `${await written(2)}`); await shot(page, 'chords-picked');
  await page.click('#tab-remove'); await wait(150);
  await wait(400); await page.reload(); await page.click('#songs .name'); await page.waitForSelector('#edit:visible'); await wait(300);
  check('the choice is saved', await height(0) === plain + 19 && await height(1) === plain + 19);
  await page.setViewportSize({ width: 390, height: 800 }); await wait(200); check('fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(page, 'chords-phone');
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-chords'); }
await browser.close(); server.close(); finish();

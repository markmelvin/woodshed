// Drives the tab strip under the waveform: jumping, dragging notes into sync, tapping, undo and scrolling.
import { openSong, seekTo as clickAt, TEXT } from './fixtures.mjs';
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';

const server = await serve();
const { browser, page, errors } = await launch();
const wait = ms => page.waitForTimeout(ms), seekTo = t => clickAt(page, t);

try {
  await page.goto(server.url);
  await openSong(page);
  // The strip: one bar per line, so in 30 s each lasts 15 s and the riff's notes start at 0, 3.75, 7.5 and 11.25 s.
  await page.fill('#tab-text', TEXT); await page.click('#tab-paste'); await seekTo(0.5); await wait(400);
  check('a text tab shows as a strip first', await page.locator('.strip').isVisible() && !await page.locator('#tab-scroll').isVisible());
  await page.click('#zoom-all'); await wait(200);
  const strip = await page.locator('.strip').boundingBox(), sx = t => strip.x + strip.width * t / 30, row = r => strip.y + 20 + 21 * (r + 0.5);
  await page.mouse.click(sx(3.75), row(0)); await wait(300);
  check('clicking a note jumps to it', Math.abs(await seconds(page) - 3.75) < 0.06, `${await seconds(page)} s`);
  const drag = async (from, to, r) => { await page.mouse.move(sx(from), row(r)); await page.mouse.down(); await page.mouse.move(sx((from + to) / 2), row(r), { steps: 3 }); await page.mouse.move(sx(to), row(r), { steps: 3 }); await page.mouse.up(); await wait(300); };
  const chips = async () => (await page.locator('#pins .chip button:first-child').allTextContents()).join(' ');
  await page.keyboard.down('Alt'); await drag(3.75, 5, 0); await page.keyboard.up('Alt');
  check('dragging a note syncs it', await chips() === '0:05.0', await chips());
  await page.mouse.click(sx(8.75), row(0)); await wait(300);
  check('the first sync point moves the whole tab', Math.abs(await seconds(page) - 8.75) < 0.06, `${await seconds(page)} s`);
  await shot(page, 'strip-far');
  await page.keyboard.down('Alt'); await drag(8.75, 7, 0); await page.keyboard.up('Alt');
  await page.mouse.click(sx(9), row(0)); await wait(300);
  check('the second sets the tempo', await chips() === '0:05.0 0:07.0' && Math.abs(await seconds(page) - 9) < 0.06, `${await chips()}, ${await seconds(page)} s`);
  await page.keyboard.down('Alt'); await drag(7, 8, 5); await page.keyboard.up('Alt'); const moved = await chips();
  await page.mouse.click(sx(8), row(5)); await wait(300);
  check('a sync line can be dragged where there is no note', moved === '0:05.0 0:08.0' && Math.abs(await seconds(page) - 8) < 0.06, `${moved}, ${await seconds(page)} s`);
  await page.mouse.dblclick(sx(8), row(5)); await wait(200); check('double-clicking the line removes it', await chips() === '0:05.0', await chips());
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await wait(200); check('and undo brings it back', await chips() === '0:05.0 0:07.0', await chips());
  await page.keyboard.press('Control+z'); await wait(200);
  check('undo takes back the last one', await chips() === '0:05.0', await chips());
  await page.click('#undo'); await wait(200); check('undo runs out', await chips() === '' && !await page.locator('#undo').isVisible());
  await drag(3.75, 5.9, 0); const snapped = await chips(); // the test tone changes every second, which counts as an attack
  check('a dragged note snaps to a sound', /0:0(5\.9|6\.0)/.test(snapped), snapped);
  await page.click('#sync'); await page.click('#pins-clear'); await seekTo(1); await wait(300); await page.click('#pin-start'); await seekTo(2); await wait(300); await page.keyboard.press('Space'); await wait(300);
  await page.keyboard.press('t'); await wait(2000); await page.keyboard.press('t'); await wait(100); await page.keyboard.press('Space');
  const taps = (await chips()).split(' ').map(c => Number(c.slice(2)));
  check('tapping pins one bar after another, replacing the old start', taps.length === 2 && Math.abs(taps[1] - taps[0] - 2) < 0.25, taps.join(' '));
  await page.click('#sync');
  await page.click('#zoom-in'); await page.click('#zoom-in'); await seekTo(12); await page.keyboard.press('Space'); await wait(1500);
  const still = () => page.evaluate(() => { const c = document.querySelector('.strip'), d = c.getContext('2d').getImageData(0, 6, c.width, 1).data; let best = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250) best = i / 4; return best / c.width; });
  const heads = [await still(), (await wait(700), await still()), (await wait(700), await still())]; await shot(page, 'strip-play'); await page.keyboard.press('Space');
  check('the song scrolls past a fixed playhead', heads.every(h => Math.abs(h - 0.3) < 0.03), heads.map(h => h.toFixed(3)).join(' '));
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-strip'); }
await browser.close(); server.close(); finish();

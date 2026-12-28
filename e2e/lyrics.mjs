// Drives lyrics: adding, dragging, tapping, LRC files, undo and saving.
import { openSong, seekTo as clickAt } from './fixtures.mjs';
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';

const server = await serve(), { browser, page, errors } = await launch();
const wait = ms => page.waitForTimeout(ms), seekTo = t => clickAt(page, t);
const words = async () => { await page.click('#lyrics-edit'); const t = await page.inputValue('#words-text'); await page.click('#words form button'); return t; };
try {
  await page.goto(server.url); await openSong(page);
  await page.click('#lyrics-add'); await page.fill('#words-text', '[Verse]\nfirst line\nsecond line\nthird line\nfourth line'); await page.click('#words-save'); await wait(150);
  check('words appear on the timeline', await page.locator('#lyrics').isVisible() && (await page.textContent('#lyrics-state')).includes('No lines are'));
  const box = await page.locator('#lyrics').boundingBox(), x = t => box.x + box.width * t / 30 + 4, y = box.y + 16;
  // Untimed, four lines sit at 3, 9, 15 and 21 s.
  await page.mouse.click(x(9), y); await wait(300); check('clicking a line jumps to it', Math.abs(await seconds(page) - 9) < 0.1, `${await seconds(page)} s`);
  await page.keyboard.down('Alt'); await page.mouse.move(x(9), y); await page.mouse.down(); await page.mouse.move(x(11), y, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Alt'); await wait(150);
  check('dragging a line times it', /^first line\n\[00:1[01]\.\d\d\]second line\nthird line/.test(await words()), JSON.stringify(await words()));
  await page.keyboard.press('Control+z'); await wait(100); check('undo works', !(await words()).includes('['));
  await seekTo(2); await wait(300); await page.click('#lyrics-time'); await page.keyboard.press('Space'); await wait(400); await page.keyboard.press('l'); await wait(1000); await page.keyboard.press('l'); await wait(1000); await page.click('#lyrics-tap'); await page.keyboard.press('Space');
  const t = [...(await words()).matchAll(/\[00:(\d\d\.\d\d)\]/g)].map(m => Number(m[1]));
  check('tapping times one line after another', t.length === 3 && Math.abs(t[1] - t[0] - 1) < 0.25 && Math.abs(t[2] - t[1] - 1) < 0.35, t.join(' ')); await shot(page, 'lyrics');
  check('it says what comes next', (await page.textContent('#lyrics-state')).includes('fourth line')); await page.click('#lyrics-time');
  await page.click('#lyrics-edit'); await page.setInputFiles('#words-file', { name: 'a.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:04.00]early\n[00:20.00]late') }); await wait(150); await page.click('#words-save'); await wait(150);
  await page.locator('#lyrics').click({ position: { x: box.width * 20 / 30 + 4, y: 16 } }); await wait(300); check('an LRC file is in time straight away', Math.abs(await seconds(page) - 20) < 0.1 && await page.textContent('#lyrics-state') === '', `${await seconds(page)} s`);
  await wait(300); await page.reload(); await page.click('#songs .name'); await page.waitForSelector('#lyrics-edit:visible'); check('lyrics are saved', (await words()).startsWith('[00:04.00]early'));
  await page.setViewportSize({ width: 390, height: 800 }); await page.click('#lyrics-edit'); await wait(150); check('fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(page, 'lyrics-phone'); await page.click('#words form button');
  page.on('dialog', d => d.accept()); await page.click('#lyrics-remove'); await wait(100); check('they can be removed', !await page.locator('#lyrics').isVisible() && await page.locator('#lyrics-add').isVisible());
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-lyrics'); }
await browser.close(); server.close(); finish();

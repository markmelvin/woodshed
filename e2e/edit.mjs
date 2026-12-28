// Drives the tab editor: notes, marks, bars, repeats, undo, saving.
import { openSong, TEXT } from './fixtures.mjs';
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';

const server = await serve();
const { browser, page, errors } = await launch();
const wait = ms => page.waitForTimeout(ms), key = async (...k) => { for (const x of k) await page.keyboard.press(x); await wait(80); };
const text = () => page.locator('.system').evaluateAll(els => els.map(e => e.firstChild.textContent));
const row = async (system, r) => (await text())[system].split('\n')[r];
try {
  await page.goto(server.url); await openSong(page);
  await page.fill('#tab-text', TEXT.replace('B|--------------|', 'B|--------------| x2')); await page.click('#tab-paste'); await wait(300);
  // Riff twice, then the verse: 10 s each, so the riff's notes start at 0, 2.5, 5 and 7.5 s.
  await page.click('#edit'); await page.click('#zoom-all'); await wait(200);
  const box = await page.locator('.strip').boundingBox(), place = async (t, r) => { const b = await page.locator('.strip').boundingBox(); await page.mouse.click(b.x + b.width * t / 30, b.y + 28 + 21 * (r + 0.5)); };
  await place(2.5, 0); check('clicking a note selects it, without jumping', await page.inputValue('#edit-fret') === '2' && await seconds(page) === 0);
  await key('7'); check('typing changes the fret', await row(0, 0) === 'e|--0--7--3--5--|', await row(0, 0));
  await wait(1300); await key('1', '2'); check('two digits make one fret', await row(0, 0) === 'e|--0--12-3--5--|', await row(0, 0));
  await key('Control+z'); check('and one undo', await row(0, 0) === 'e|--0--7--3--5--|', await row(0, 0));
  await place(2.6, 2); await key('4'); check('a new note lines up with the one above', await row(0, 2) === 'G|-----4--------|', await row(0, 2));
  await key('h'); await key('Alt+ArrowDown'); check('it moves to the next string', await row(0, 3) === 'D|-----4--------|' && !(await row(0, 2)).includes('4'), await row(0, 3));
  await page.fill('#edit-fret', '9'); await page.keyboard.press('Enter'); await wait(80); check('the box works too', await row(0, 3) === 'D|-----9--------|', await row(0, 3));
  await place(2.6, 3); await key('Delete'); check('Delete removes it', !(await row(0, 3)).includes('9'));
  await shot(page, 'edit');
  check('it offers to change one pass', (await page.textContent('#edit-once-label')).includes('2 times'));
  await page.check('#edit-once'); await place(12.5, 0); await wait(1300); await key('8');
  const lines = await text(); check('one pass changes on its own', lines.length === 3 && lines[0].includes('--0--7--') && lines[1].includes('--0--8--') && lines[2].includes('A|--3'), lines.map(l => l.split('\n')[0]).join(' '));
  check('and is no longer repeated', !await page.locator('#edit-once-wrap').isVisible());
  await key('Control+z'); check('undo restores the repeat', (await text()).length === 2 && (await page.textContent('#tab-name')).includes('1 repeat'), await page.textContent('#tab-name'));
  await page.uncheck('#edit-once').catch(() => {});
  // Bars: a sync point on the verse must stay on it when the riff grows.
  await page.click('#sync'); await page.click('#overview', { position: { x: box.width * 2 / 3, y: 15 } }); await wait(300); await place(20, 3); await wait(100);
  const pin = await page.locator('#pins .chip button:first-child').textContent();
  await page.click('#edit'); await place(2.5, 0); await page.click('#bar-copy'); await page.click('#bar-add'); await wait(100); await page.click('#bar-paste'); await wait(100);
  check('a bar can be added and filled from a copy', await row(0, 0) === 'e|--0--7--3--5--|--0--7--3--5--|', await row(0, 0));
  const at = await page.locator('#pins .chip button:first-child').textContent(); await page.click('#sync'); await page.click('#pins .chip button:first-child'); await page.click('#original'); await wait(300);
  check('sync points stay on their notes', at === pin && (await page.locator('.system.active').textContent()).includes('A|--3'), `${pin} ${at}`);
  await page.click('#edit'); await page.click('#zoom-all'); await wait(150); await place(16, 0); await page.click('#edit-play'); await wait(500); await page.keyboard.press('Space');
  check('plays from the chosen spot', Math.abs(await seconds(page) - 16.5) < 0.8, `${await seconds(page)} s`);
  await wait(400); await page.reload(); await page.click('#songs .name'); await page.waitForSelector('#edit:visible');
  check('edits are saved', (await row(0, 0)).endsWith('--0--7--3--5--|'));
  await page.setViewportSize({ width: 390, height: 800 }); await page.click('#edit'); await wait(200);
  check('fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await page.locator('#edit-panel').scrollIntoViewIfNeeded(); await shot(page, 'edit-phone');
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-edit'); }
await browser.close(); server.close(); finish();

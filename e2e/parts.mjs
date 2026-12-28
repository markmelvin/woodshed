// Drives several instruments stacked under one song: shared timing, editing, hearing and saving them.
import { openSong, seekTo as clickAt, slide, TEXT } from './fixtures.mjs';
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';

const server = await serve(), { browser, page, errors } = await launch();
const wait = ms => page.waitForTimeout(ms), seekTo = t => clickAt(page, t);
const GUITAR = [TEXT.split('\n\n')[0], TEXT.split('\n').slice(1, 7).join('\n')].join('\n\n');
const BASS = Array(2).fill(['G|--------------|', 'D|--------------|', 'A|--3--3--5--5--|', 'E|--------------|'].join('\n')).join('\n\n');
const chips = async () => (await page.locator('#pins .chip button:first-child').allTextContents()).join(' ');
const names = async () => (await page.locator('.part-name').allTextContents()).join(', ');
const at = async (part, t, row) => { const b = await page.locator('.strip').nth(part).boundingBox(); return [b.x + b.width * t / 30, b.y + 28 + 21 * (row + 0.5)]; };
const paste = async text => { await page.fill('#tab-text', text); await page.click('#tab-paste'); await wait(300); };
try {
  await page.goto(server.url); await openSong(page);
  await paste(GUITAR); check('one part looks as it did', !await page.locator('.part-head').isVisible());
  await page.click('#part-add'); await paste(BASS); await page.click('#zoom-all'); await wait(150);
  check('a second part is stacked under it', await page.locator('.strip:visible').count() === 2 && await names() === 'Guitar, Bass', await names());
  // Two bars over 30 s, so notes fall at 0, 3.75, 7.5…; drag the guitar's second one.
  await page.keyboard.down('Alt'); await page.mouse.move(...await at(0, 3.75, 0)); await page.mouse.down(); await page.mouse.move(...await at(0, 4.5, 0), { steps: 3 }); await page.mouse.move(...await at(0, 5, 0), { steps: 3 }); await page.mouse.up(); await page.keyboard.up('Alt'); await wait(200);
  check('touching a part selects it', await page.inputValue('#part-name') === 'Guitar');
  const guitar = await chips(); await page.locator('.part-name').nth(1).click(); await wait(150);
  check('syncing one part syncs the other', guitar === '0:05.0' && await chips() === guitar && await page.inputValue('#part-name') === 'Bass', `${guitar} / ${await chips()}`);
  await page.mouse.click(...await at(1, 8.75, 2)); await wait(300); check('its notes are where the song has them', Math.abs(await seconds(page) - 8.75) < 0.1, `${await seconds(page)} s`);
  await shot(page, 'parts');
  await page.click('#undo'); await wait(100); check('undo takes back both', await chips() === '' && await page.inputValue('#part-name') === 'Guitar');
  // Editing moves from part to part.
  await page.click('#edit'); await page.mouse.click(...await at(1, 7.5, 2)); await page.keyboard.press('7'); await wait(150);
  check('clicking another part edits that one', (await page.locator('.system').first().textContent()).includes('A|--3--3--7--5--'), await page.locator('.system').first().textContent());
  await page.click('#bar-add'); await wait(150);
  check('parts with other bars keep their own timing', !await page.locator('#same-wrap').isVisible() && (await page.textContent('#same-note')).includes('3 bars'), await page.textContent('#same-note'));
  await page.keyboard.press('Control+z'); await wait(150); check('and share it again afterwards', await page.isChecked('#same')); await page.click('#edit');
  await page.uncheck('#same'); await page.click('#sync'); await seekTo(2); await wait(300); await page.click('#pin-start'); await wait(100);
  const own = await chips(); await page.locator('.part-name').first().click(); await wait(150); check('timing can be separate', own === '0:02.0' && await chips() === '', `${own} / ${await chips()}`);
  await page.locator('.part-name').nth(1).click(); await page.check('#same'); await page.click('#pins-clear'); await page.click('#sync');
  // Hear the bass alone: A string, fret 3 = C2, 65.4 Hz.
  await slide(page, '#volume', 0); await page.getByRole('button', { name: 'Hear Bass' }).click(); await seekTo(14.9); await page.click('#play'); await wait(450);
  const g = await page.evaluate(() => window.__peak()); await page.click('#play'); const k = Math.round(g.hz / 65.41);
  check('a part can be heard', g.db > -70 && k >= 1 && Math.abs(1200 * Math.log2(g.hz / 65.41 / k)) < 45, `${g.hz.toFixed(1)} Hz, ${g.db.toFixed(0)} dB`);
  await page.fill('#part-name', 'Low end'); await page.keyboard.press('Enter'); await page.getByRole('button', { name: 'Hide Guitar' }).click(); await wait(400);
  await page.reload(); await page.click('#songs .name'); await page.waitForSelector('#edit:visible'); await wait(300);
  check('parts are saved', await names() === 'Guitar, Low end' && await page.inputValue('#part-name') === 'Low end' && await page.locator('.strip:visible').count() === 1 && await page.isChecked('#guide'), await names());
  await page.setViewportSize({ width: 390, height: 800 }); await wait(200); check('fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(page, 'parts-phone');
  page.on('dialog', d => d.accept()); await page.click('#tab-remove'); await wait(200);
  check('removing one leaves the other', await page.inputValue('#part-name') === 'Guitar' && await page.locator('.part').count() === 1);
  await page.click('#part-add'); await page.click('#add-cancel'); check('adding can be cancelled', await page.locator('#tab-bar').isVisible() && !await page.locator('#tab-find').isVisible());
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-parts'); }
await browser.close(); server.close(); finish();

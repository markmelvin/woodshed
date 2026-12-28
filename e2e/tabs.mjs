// Drives tab import, syncing, tab notes and saved songs in Chrome.
import * as alphaTab from '@coderline/alphatab';
import { openSong, seekTo as clickAt, slide as setSlider, TEXT } from './fixtures.mjs';
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';

function score() {
  const settings = new alphaTab.Settings(), imp = new alphaTab.importer.AlphaTexImporter();
  // 120 bpm 4/4: every bar lasts 2 s. Bars 1-2 repeat, so bar 3 starts at 8 s.
  imp.initFromString('\\title "Test" \\tempo 120 \\track "Vox" 3.3.4 r r r | r.1 | r.1 | r.1 \\track "Lead" \\ro 5.1.4 6.1 7.1 8.1 | \\rc 2 1.2.4 2.2 3.2 4.2 | 9.3.4 10.3 11.3 12.3 | 5.4.4 6.4 7.4 8.4', settings);
  return Buffer.from(new alphaTab.exporter.Gp7Exporter().export(imp.readScore(), settings));
}

const server = await serve();
const { browser, page, errors } = await launch();
const paste = async () => { await page.click('#tab-paste'); await page.click('#original'); };
const wait = ms => page.waitForTimeout(ms);
const slide = (id, v) => setSlider(page, id, v), seekTo = t => clickAt(page, t);

try {
  await page.goto(server.url);
  await openSong(page);
  await page.setInputFiles('#tab-file', { name: 'test.gp', mimeType: 'application/octet-stream', buffer: score() });
  await page.waitForSelector('#tab-host svg'); await wait(1200);
  check('picks the fretted track that exists', await page.locator('#track option').count() === 2);
  await page.selectOption('#track', '1'); await wait(1200);
  const cursor = () => page.evaluate(() => { const r = document.querySelector('.at-cursor-beat').getBoundingClientRect(), h = document.getElementById('tab-host').getBoundingClientRect(); return { x: r.x - h.x, y: r.y - h.y }; });
  await seekTo(1); await wait(500); const c1 = await cursor();
  await seekTo(9); await wait(500); const c9 = await cursor();
  await seekTo(5); await wait(500); const c5 = await cursor();
  check('score cursor follows the song', c9.x !== c1.x || c9.y !== c1.y, JSON.stringify([c1, c9]));
  check('score cursor goes back for a repeat', Math.abs(c5.x - c1.x) < 12 && c5.y === c1.y, JSON.stringify([c1, c5]));
  // Sync: pause at 6 s and say "this is bar 1", so everything shifts by 6 s.
  await page.click('#sync'); await seekTo(6); await wait(400); await page.click('#pin-start'); await seekTo(7); await wait(500);
  const s7 = await cursor();
  check('a sync point shifts the tab', Math.abs(s7.x - c1.x) < 12 && s7.y === c1.y, JSON.stringify([c1, s7]));
  await shot(page, 'score');
  await page.click('#sync');
  // Guide notes: lead note 5.1 is A4 (440 Hz) at the start of bar 1, now 6 s in; mute the song to hear only them.
  await slide('#volume', 0); await page.check('#guide'); await seekTo(5.9); await page.click('#play'); await wait(430);
  const g = await page.evaluate(() => window.__peak());
  await page.click('#play');
  // Each pluck starts from fresh noise, so which harmonic is loudest varies.
  const harmonic = Math.round(g.hz / 440), near = harmonic >= 1 && harmonic <= 8 && Math.abs(1200 * Math.log2(g.hz / (440 * harmonic))) < 25;
  check('tab notes sound in time and in tune', near && g.db > -70, `${g.hz.toFixed(1)} Hz, ${g.db.toFixed(0)} dB`);
  await slide('#volume', 0.9); await wait(600);

  await page.reload(); await page.click('#songs .name'); await page.waitForFunction(() => document.getElementById('play').textContent === 'Play');
  await page.waitForSelector('#tab-host svg');
  check('song, tab and sync points survive a reload', await page.locator('#pins .chip').count() === 1 && await page.inputValue('#track') === '1');
  page.on('dialog', d => d.accept());
  await page.click('#tab-remove');
  await page.fill('#tab-text', TEXT); await paste(); await seekTo(20); await wait(400);
  check('text tab follows the song', (await page.locator('.system.active').textContent()).includes('A|--3'));
  await page.locator('.system').first().click(); await wait(400);
  check('clicking a text tab seeks', await seconds(page) < 15);
  await shot(page, 'text');
  check('search uses the cleaned title', (await page.inputValue('#tab-query')) === 'Test Song');
  // Repeats: line 1 is marked x2, so the unrolled order is 1 1 2 over 30 s.
  await page.click('#tab-remove');
  await page.fill('#tab-text', TEXT.replace('B|--------------|', 'B|--------------| x2')); await paste();
  const at = async t => { await seekTo(t); await wait(350); return [(await page.locator('.system.active').textContent()).includes('A|--3') ? 2 : 1, await page.locator('.pass').first().textContent()].join(' '); };
  const passes = [await at(5), await at(15), await at(25)];
  check('a line marked x2 is played twice', passes.join('|') === '1 now 1 of 2|1 now 2 of 2|2 ', passes.join('|'));
  await seekTo(15); await wait(300); await page.locator('.system').first().click({ position: { x: 20, y: 20 } }); await wait(350);
  const picked = await seconds(page); check('clicking a repeated line stays on the same pass', picked >= 10 && picked < 13, `${picked} s`);
  await shot(page, 'repeats');
  await page.click('#sync'); await seekTo(25); await wait(300); await page.locator('.system').nth(1).click({ position: { x: 20, y: 20 } });
  const before = await at(26); await page.locator('.repeats select').nth(1).selectOption('4'); const later = await at(26);
  check('changing a repeat keeps sync points on their notes', before.startsWith('2') && later.startsWith('2'), `${before}|${later}`);
  await page.reload(); await page.click('#songs .name'); await page.waitForSelector('#original:visible'); await page.click('#original');
  check('corrected repeats are saved', await page.locator('.repeats select').nth(1).inputValue() === '4');
  await page.waitForSelector('#play:not(:disabled)'); await seekTo(20); await wait(300); await page.keyboard.press('Home'); await wait(300);
  check('Home goes to the start', await seconds(page) === 0);
  await seekTo(20); await wait(300); await page.click('#to-start'); await wait(300);
  check('Start goes to the start', await seconds(page) === 0);
  // Sections: verse, chorus, then a bare [Chorus]; 30 s over 3 steps.
  await page.click('#tab-remove');
  const [riff, verse] = TEXT.split('\n\nVerse\n');
  await page.fill('#tab-text', `[Verse]\n${riff.slice(5)}\n\n[Chorus]\n${verse}\n\n[Chorus]\nla la la`); await paste();
  const replay = async t => { await seekTo(t); await wait(350); return [(await page.locator('.system.active').textContent()).includes('A|--3') ? 'chorus' : 'verse', await page.locator('.replay.playing').count()].join(' '); };
  const parts = [await replay(5), await replay(15), await replay(25)];
  check('a bare [Chorus] replays the chorus', parts.join('|') === 'verse 0|chorus 0|chorus 1', parts.join('|'));
  await shot(page, 'replay');
  await page.locator('.replay button').click(); await wait(300);
  check('its label jumps there', Math.abs(await seconds(page) - 20) < 0.2, `${await seconds(page)} s`);
  await page.locator('.replay select').selectOption('0'); const skipped = await replay(20);
  check('it can be skipped', skipped === 'chorus 0' && !(await page.textContent('#tab-name')).includes('replayed'), skipped);
  // A whole copied page. The clipboard is stood in for, so that running this never touches the real one.
  const whole = `Menu\nSign up\n[Intro]\n${TEXT}\n\n12 comments\n${TEXT}`;
  await page.click('#tab-remove'); await page.evaluate(t => { navigator.clipboard.readText = async () => t; }, whole);
  await page.click('#tab-paste'); await page.waitForSelector('#original:visible');
  check('one button takes the tab from a copied page', await page.locator('.system').count() === 2 && !(await page.textContent('#tab-host')).match(/Menu|comments/));
  await page.click('#tab-remove'); await page.evaluate(t => { const d = new DataTransfer(); d.setData('text/plain', t); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, whole);
  await page.waitForSelector('#original:visible'); check('Ctrl V does the same', await page.locator('.system').count() === 2);
  await page.click('#tab-remove'); await page.evaluate(() => { navigator.clipboard.readText = async () => 'no tab here'; }); await page.click('#tab-paste'); await wait(150);
  check('it says when there is no tab', (await page.textContent('#notice')).includes('no text tab')); await shot(page, 'find');
  await page.fill('#tab-text', TEXT); await paste();
  await page.setViewportSize({ width: 390, height: 800 }); await wait(300);
  check('fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: 'e2e/out/phone.png', fullPage: true });
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-tabs'); }
await browser.close(); server.close(); finish();

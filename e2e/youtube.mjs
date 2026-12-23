// Manual check against the real YouTube (not in CI, which YouTube often blocks). Shares the player window's tab automatically.
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';
const server = await serve();
const { browser, page, context, errors } = await launch(['--auto-select-tab-capture-source-by-title=Woodshed player']);
try {
  await page.goto(server.url);
  await page.fill('#yt-url', process.argv[2] ?? 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'); await page.click('#yt-form button');
  await page.waitForSelector('#play:not(:disabled)', { timeout: 20000 });
  // Jump before playing: if an ad comes first, the song must still start from here.
  const box = await page.locator('#wave').boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + 120);
  await page.waitForTimeout(1500);
  const from = await seconds(page);
  check('jumping before Play does not start the video', from > 1 && await page.textContent('#play') === 'Play', `${from} s`);
  await page.click('#play');
  const songPlaying = p => p.waitForFunction(() => document.getElementById('play').textContent === 'Pause', null, { timeout: 75000 });
  await page.waitForTimeout(3000);
  const label = await page.textContent('#play');
  if (label.startsWith('Ad')) check('an ad does not move the song', Math.abs(await seconds(page) - from) < 0.2);
  await songPlaying(page); await page.waitForTimeout(2500);
  const at = await seconds(page);
  check('starts where asked', at > from - 1 && at < from + 8, `${at} s, asked ${from} s, first saw "${label}"`);
  for (const s of [50, 63, 80]) {
    await page.locator('#speed').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }, s);
    await page.waitForTimeout(1500);
    const a = await seconds(page), t = Date.now(); await page.waitForTimeout(4000);
    const v = (await seconds(page) - a) / ((Date.now() - t) / 1000);
    check(`YouTube plays at ${s}%`, Math.abs(v - Math.round(s / 5) / 20) < 0.03, `measured ${v.toFixed(2)}, shows ${await page.textContent('#speed-out')}`);
  }
  await shot(page, 'youtube');
  await page.click('#pitch-up'); await page.click('#rt-open');
  await page.waitForFunction(() => !document.getElementById('rt-share').disabled, null, { timeout: 20000 });
  await page.click('#rt-share'); await page.waitForFunction(() => !document.getElementById('retune').open, null, { timeout: 15000 });
  await page.waitForTimeout(500); await page.click('#play'); await songPlaying(page); await page.waitForTimeout(3000);
  const g = await page.evaluate(() => window.__peak());
  check('retuned sound reaches this page', g.db > -70, `${g.hz.toFixed(0)} Hz, ${g.db.toFixed(0)} dB, pitch ${await page.textContent('#pitch-out')}`);
  await shot(page, 'youtube-retuned');
  await context.pages().at(-1).close(); await page.waitForTimeout(4000);
  check('closing the window restores the video', await page.locator('#video iframe').count() === 1 && await page.textContent('#pitch-out') === 'Original');
  console.log('console errors:', errors.slice(0, 5));
} catch (e) { check('run completed', false, `${e.message} | dialog: ${await page.textContent('#rt-error')} | notice: ${await page.textContent('#notice')}`); await shot(page, 'yt-crash'); }
await browser.close(); server.close(); finish();

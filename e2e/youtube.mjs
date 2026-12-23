// Manual check against the real YouTube (not in CI, which YouTube often blocks). Shares the player window's tab automatically.
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';
const server = await serve();
const { browser, page, context, errors } = await launch(['--auto-select-tab-capture-source-by-title=Woodshed player']);
try {
  await page.goto(server.url);
  await page.fill('#yt-url', process.argv[2] ?? 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'); await page.click('#yt-form button');
  await page.waitForFunction(() => document.getElementById('play').textContent === 'Play', null, { timeout: 20000 });
  await page.click('#play'); await page.waitForFunction(() => parseFloat(document.getElementById('clock').textContent.split(':')[1]) > 1, null, { timeout: 30000 });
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
  await page.waitForTimeout(500); await page.click('#play'); await page.waitForTimeout(5000);
  const g = await page.evaluate(() => window.__peak());
  check('retuned sound reaches this page', g.db > -70, `${g.hz.toFixed(0)} Hz, ${g.db.toFixed(0)} dB, pitch ${await page.textContent('#pitch-out')}`);
  await shot(page, 'youtube-retuned');
  await context.pages().at(-1).close(); await page.waitForTimeout(4000);
  check('closing the window restores the video', await page.locator('#video iframe').count() === 1 && await page.textContent('#pitch-out') === 'Original');
  console.log('console errors:', errors.slice(0, 5));
} catch (e) { check('run completed', false, `${e.message} | dialog: ${await page.textContent('#rt-error')} | notice: ${await page.textContent('#notice')}`); await shot(page, 'yt-crash'); }
await browser.close(); server.close(); finish();

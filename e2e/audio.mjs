// Drives the built app in Chrome with a synthetic song and measures what comes out of the speakers.
import { openSong, seekTo as clickAt, slide as setSlider, toneAt } from './fixtures.mjs';
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';

const server = await serve();
const { browser, page, errors } = await launch();
const wait = ms => page.waitForTimeout(ms);
const slide = (id, v) => setSlider(page, id, v), seekTo = t => clickAt(page, t);
/** Samples pitch well inside a tone's second and compares it with what should be sounding. */
async function pitchError(ratio) {
  const cents = [];
  for (let i = 0; i < 60 && cents.length < 6; i++) {
    const t = await seconds(page);
    if (t % 1 > 0.5 && t % 1 < 0.9) { const { hz } = await page.evaluate(() => window.__peak()); cents.push(1200 * Math.log2(hz / (toneAt(t) * ratio))); }
    await wait(60);
  }
  return cents.sort((a, b) => a - b)[cents.length >> 1] ?? NaN;
}
const speedNow = async () => { const [a, t0] = [await seconds(page), Date.now()]; await wait(2500); return (await seconds(page) - a) / ((Date.now() - t0) / 1000); };

try {
  await page.goto(server.url);
  await shot(page, 'library');
  await openSong(page);
  await page.click('#play');
  await wait(600);
  let e = await pitchError(1);
  check('plays at the original pitch', Math.abs(e) < 15, `${e.toFixed(1)} cents off`);
  await slide('#speed', 50); await seekTo(3); await wait(500);
  let v = await speedNow(), p = await pitchError(1);
  check('half speed is half speed', Math.abs(v - 0.5) < 0.05, v.toFixed(3));
  check('slowing down keeps the pitch', Math.abs(p) < 15, `${p.toFixed(1)} cents off`);
  await page.click('#pitch-down'); await page.click('#pitch-down'); await slide('#cents', 30); await seekTo(3); await wait(500);
  v = await speedNow(); p = await pitchError(2 ** (-1.7 / 12));
  check('retunes by -1.70 semitones', Math.abs(p) < 15, `${p.toFixed(1)} cents off`);
  check('retuning keeps the speed', Math.abs(v - 0.5) < 0.05, v.toFixed(3));

  await page.click('#pitch-reset'); await slide('#speed', 100);
  const box = await page.locator('#wave').boundingBox(), x = t => box.x + box.width * t / 30;
  await page.mouse.move(x(10), box.y + 90); await page.mouse.down(); await page.mouse.move(x(11), box.y + 90, { steps: 4 }); await page.mouse.move(x(12), box.y + 90, { steps: 4 }); await page.mouse.up();
  await wait(400);
  const seen = []; for (let i = 0; i < 25; i++) { seen.push(await seconds(page)); await wait(100); }
  check('loops the dragged range', Math.min(...seen) >= 9.8 && Math.max(...seen) <= 12.2 && seen.some((t, i) => i && t < seen[i - 1]), `${Math.min(...seen)}-${Math.max(...seen)} s`);
  for (const [k, n] of [['from', 80], ['to', 100], ['step', 10], ['every', 1]]) { await page.fill(`#tr-${k}`, String(n)); await page.press(`#tr-${k}`, 'Tab'); }
  await page.check('#trainer'); await wait(300);
  const start = await page.inputValue('#speed'); await wait(8000);
  check('speed trainer climbs to its target', start === '80' && await page.inputValue('#speed') === '100', `${start} -> ${await page.inputValue('#speed')}`);
  await page.click('#play'); await wait(400);
  check('pause goes silent', await page.evaluate(() => window.__peak().db) < -80);
  await page.click('#loop-clear');
  // Zoom keeps the playhead still: at 15 s, two steps in show 11.25-18.75 s.
  await seekTo(15); await wait(300);
  await page.click('#zoom-in'); await page.click('#zoom-in');
  await page.mouse.click(box.x + box.width * 0.9, box.y + 90); await wait(300);
  const zoomed = await seconds(page); check('zooming in makes clicks finer', Math.abs(zoomed - 18) < 0.15, `${zoomed} s, expected 18.0`);
  const strip = await page.locator('#overview').boundingBox();
  await page.mouse.click(strip.x + strip.width * 5 / 30, strip.y + 15); await wait(300);
  const jumped = await seconds(page); check('the overview strip jumps anywhere', Math.abs(jumped - 5) < 0.15, `${jumped} s`);
  await page.mouse.click(box.x + box.width / 2, box.y + 90); await wait(300);
  const recentred = await seconds(page); check('the zoomed view follows the jump', Math.abs(recentred - 5) < 0.15, `${recentred} s`);
  await page.click('#zoom-all'); check('zoom out stops at the whole song', await page.locator('#zoom-out').isDisabled());
  await seekTo(20); await page.keyboard.press('Space'); await wait(500);
  const resumed = await seconds(page);
  check('play straight after a seek starts from the seek', resumed > 19.8 && resumed < 21, `${resumed} s`);
  await page.keyboard.press('Space');

  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-audio'); }
await browser.close(); server.close(); finish();

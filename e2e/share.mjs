// Drives sharing: saving a song file with and without audio, and opening it in someone else's browser.
import { readFile } from 'node:fs/promises';
import { seekTo, slide, TEXT } from './fixtures.mjs';
import { check, finish, launch, serve, shot } from './lib.mjs';

/** Irregular plucks, so the recording can be told apart from others. @param start seconds of silence before it */
function tune(length, start = 0, seed = 5) {
  const rate = 22050, n = rate * length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let r = seed; const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const out = new Float32Array(n);
  for (let t = 0.2; t < 30; t += 0.15 + rand() * 0.5) { const at = Math.round((t + start) * rate), hz = 150 + rand() * 500; for (let i = 0; i < rate / 3 && at + i < n; i++) out[at + i] += 0.3 * Math.exp(-i / rate * 14) * Math.sin(2 * Math.PI * hz * i / rate); }
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i])) * 32000), 44 + i * 2);
  return buf;
}
const server = await serve(), first = await launch(), other = await launch();
const ready = page => page.waitForFunction(() => { const p = document.getElementById('play'); return p.textContent === 'Play' && !p.disabled && !document.getElementById('practice').hidden; });
const chips = async page => (await page.locator('#pins .chip button:first-child').allTextContents()).join(' ');
const wav = (name, buffer) => ({ name, mimeType: 'audio/wav', buffer });
try {
  const a = first.page, b = other.page;
  await a.goto(server.url); await b.goto(server.url);
  await a.setInputFiles('#file', wav('Mine.wav', tune(30))); await ready(a);
  await slide(a, '#speed', 70);
  await a.fill('#tab-text', TEXT); await a.click('#tab-paste'); await a.click('#sync');
  await seekTo(a, 6); await a.waitForTimeout(300); await a.click('#pin-start');
  const save = async audio => {
    await a.click('#send'); if (audio) await a.check('#send-audio'); await shot(a, 'share');
    const [d] = await Promise.all([a.waitForEvent('download'), a.click('#send-save')]);
    return { name: d.suggestedFilename(), mimeType: '', buffer: await readFile(await d.path()) };
  };
  const bare = await save(false), full = await save(true);
  check('saves a file, without audio unless asked', bare.name === 'Mine.woodshed' && bare.buffer.length < 20000 && full.buffer.length > 1e6, `${bare.name}, ${bare.buffer.length} and ${full.buffer.length} bytes`);
  await b.setInputFiles('#file', bare); await b.waitForSelector('#need[open]'); await shot(b, 'need');
  await b.click('#need form button');
  check('a song without audio waits in the list', (await b.textContent('#songs')).includes('needs your copy'));
  let asked = ''; b.once('dialog', d => { asked = d.message(); void d.dismiss(); });
  await b.click('#songs .name'); await b.setInputFiles('#need-file', wav('wrong.wav', tune(30, 0, 77))); await b.waitForSelector('#library:visible'); await b.waitForSelector('#songs .name');
  check('the wrong recording is noticed', asked.includes('does not sound like') && (await b.textContent('#songs')).includes('needs your copy'), asked);
  await b.click('#songs .name'); await b.setInputFiles('#need-file', wav('Their copy.wav', tune(33, 2.5))); await ready(b);
  const moved = await chips(b), sent = await chips(a);
  check('their own copy is lined up', /0:08\.[45]/.test(moved) && await b.textContent('#speed-out') === '70%' && await b.locator('.strip').isVisible(), `${sent} became ${moved}`);
  check('and it says so', (await b.textContent('#notice')).includes('matches'));
  // An update from the sender reuses the audio already here.
  await b.click('#home'); await b.setInputFiles('#file', bare); await b.waitForSelector('#clash[open]'); await b.click('#clash button[value=update]'); await b.waitForSelector('#notice:visible'); await ready(b);
  check('an update reuses the audio', await chips(b) === moved, await chips(b));
  await b.click('#home'); await b.waitForSelector('#songs .name'); check('and replaces the song', await b.locator('#songs li').count() === 1);
  await b.setInputFiles('#file', full); await b.waitForSelector('#clash[open]'); await b.click('#clash button[value=both]'); await ready(b);
  check('a song with audio opens straight away', await chips(b) === sent && await b.inputValue('#title') === 'Mine', await chips(b));
  await b.waitForTimeout(500); await b.reload(); await b.waitForSelector('#songs .name'); check('keep both keeps both', await b.locator('#songs li').count() === 2);
  await b.click('#songs .name'); await b.waitForSelector('#original:visible'); await ready(b); check('and survives a reload', await chips(b) === sent, `${await chips(b)}; ${await b.textContent('#tab-name')}`);
  await b.click('#home'); await b.setInputFiles('#file', { name: 'x.woodshed', mimeType: '', buffer: Buffer.from('nope') }); await b.waitForSelector('#notice:visible');
  check('a damaged file is refused', (await b.textContent('#notice')).includes('not a Woodshed song'));
  await b.setViewportSize({ width: 390, height: 800 }); await b.click('#songs .name'); await ready(b); await b.waitForTimeout(200);
  check('fits a phone', await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(b, 'share-phone');
  check('no page errors', !first.errors.length && !other.errors.length, [...first.errors, ...other.errors].join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(other.page, 'crash-share'); }
await first.browser.close(); await other.browser.close(); server.close(); finish();

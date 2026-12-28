// Drives auto-align: importing a tab onto a recording of the same notes, hand-placed points, and the wrong tab.
import * as alphaTab from '@coderline/alphatab';
import { check, finish, launch, serve, shot } from './lib.mjs';

const RATE = 22050, OPEN = [64, 59, 55, 50, 45, 40], NAMES = ['e', 'B', 'G', 'D', 'A', 'E'];
/** string, fret, sixteenth */
const BARS = [[[5, 0, 0], [5, 3, 4], [4, 0, 8], [4, 2, 14]], [[4, 2, 0], [3, 2, 6], [3, 4, 8], [4, 5, 12]], [[3, 0, 0], [2, 2, 2], [2, 4, 8], [1, 3, 12]], [[5, 3, 0], [4, 5, 4], [2, 0, 8], [3, 5, 10]], [[1, 0, 0], [1, 3, 6], [0, 0, 8], [2, 2, 12]]];
const ORDER = [0, 1, 0, 2, 3, 1, 4, 2, 0, 3, 4, 1];
/** Bar b starts here: a four second intro, then a band that slows down a little. */
const when = b => 4 + 1.8 * b + 0.015 * b * b;
function recording(length) {
  const n = RATE * length, out = new Float32Array(n), buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  ORDER.forEach((k, b) => { for (const [s, fret, six] of BARS[k]) { const at = Math.round(when(b + six / 16) * RATE), hz = 440 * 2 ** ((OPEN[s] + fret - 1 - 69) / 12); for (let i = 0; i < RATE * 0.6 && at + i < n; i++) for (const h of [1, 2, 3, 4]) out[at + i] += 0.15 / h * Math.exp(-i / RATE * 5) * Math.sin(2 * Math.PI * hz * h * i / RATE); } });
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i])) * 32000), 44 + i * 2);
  return buf;
}
const staff = order => { const out = []; for (let l = 0; l < order.length; l += 4) out.push(NAMES.map((n, s) => `${n}|${order.slice(l, l + 4).map(k => { const c = Array(33).fill('-'); for (const [r, f, six] of BARS[k]) if (r === s) c[1 + six * 2] = f; return c.join(''); }).join('|')}|`).join('\n')); return out.join('\n\n'); };
/** The same tune as a Guitar Pro file, at a steady tempo that is not the recording's. */
function score() {
  const settings = new alphaTab.Settings(), imp = new alphaTab.importer.AlphaTexImporter();
  const bar = k => { const at = Object.fromEntries(BARS[k].map(([s, f, six]) => [six, `${f}.${s + 1}.16`])); return Array.from({ length: 16 }, (_, i) => at[i] ?? 'r.16').join(' '); };
  imp.initFromString(`\\title "Tune" \\tempo 120 \\track "Guitar" ${ORDER.map(bar).join(' | ')}`, settings);
  return Buffer.from(new alphaTab.exporter.Gp7Exporter().export(imp.readScore(), settings));
}
const server = await serve(), { browser, page, errors } = await launch();
const wait = ms => page.waitForTimeout(ms), said = () => page.waitForFunction(() => /Lined up|Could not/.test(document.getElementById('align-out').textContent)).then(() => page.textContent('#align-out'));
const pins = async sel => (await page.locator(`#pins ${sel} button:first-child`).allTextContents()).map(t => { const [m, s] = t.split(':'); return m * 60 + Number(s); });
try {
  await page.goto(server.url);
  await page.setInputFiles('#file', { name: 'Tune.wav', mimeType: 'audio/wav', buffer: recording(34) }); await page.waitForFunction(() => document.getElementById('play').textContent === 'Play');
  await page.fill('#tab-text', staff(ORDER)); await page.click('#tab-paste');
  const message = await said(), times = await pins('.chip'); await shot(page, 'align');
  check('a new tab lines itself up', message.includes('Lined up') && times.length >= 4 && Math.abs(times[0] - when(0)) < 0.11 && Math.abs(times.at(-1) - when(12)) < 0.2 && times.every(t => Math.min(...Array.from({ length: 13 }, (_, b) => Math.abs(t - when(b)))) < 0.12), `${times.join(' ')}; ${message}`);
  check('it hears that the song is a semitone lower', message.includes('1 semitone lower') && message.includes('+1'));
  await page.click('#undo'); await wait(100); check('undo takes it back', (await pins('.chip')).length === 0);
  // A hand-placed point, right where the tab already is, has to survive another run.
  await page.click('#sync'); await page.click('#overview', { position: { x: 1360 * 4 / 34, y: 15 } }); await wait(300); await page.click('#pin-start'); await wait(100);
  const own = (await pins('.chip'))[0]; await page.click('#align'); await said(); const again = await pins('.chip');
  check('hand-placed points stay', again[0] === own && again.length >= 4, `${own}: ${again.join(' ')}`);
  page.on('dialog', d => d.accept()); await page.click('#tab-remove');
  await page.fill('#tab-text', NAMES.map((n, s) => `${n}|${Array.from({ length: 8 }, (_, b) => Array.from({ length: 32 }, (_, c) => (c % 8 === 1 && (b * 7 + c * 3 + s) % 6 === 0 ? (b * 5 + c) % 9 + 1 : '-')).join('')).join('|')}|`).join('\n')); await page.click('#tab-paste');
  const other = await said(); check('the wrong tab is left alone', other.includes('Could not') && (await pins('.chip')).length === 0, other);
  await page.click('#tab-remove'); await page.setInputFiles('#tab-file', { name: 'tune.gp', mimeType: 'application/octet-stream', buffer: score() }); await page.waitForSelector('#tab-host svg'); await wait(500);
  await page.click('#align'); const gp = await said(), at = await pins('.chip');
  check('a Guitar Pro file can be aligned too', gp.includes('Lined up') && at.length >= 4 && Math.abs(at[0] - when(0)) < 0.11 && at.slice(0, -1).every(t => Math.min(...ORDER.map((_, b) => Math.abs(t - when(b)))) < 0.12), `${at.join(' ')}; ${gp}`);
  // A second part with the same bars takes over the timing, and is then listened for as well.
  await page.click('#tab-remove'); await page.fill('#tab-text', staff(ORDER)); await page.click('#tab-paste'); await said(); const one = await pins('.chip');
  await page.click('#part-add'); await page.fill('#tab-text', staff(ORDER)); await page.click('#tab-paste'); await wait(400);
  check('a new part with the same bars is already in time', one.length > 3 && (await pins('.chip')).join() === one.join() && (await page.textContent('#align-out')).includes('same timing'));
  await page.click('#align'); await page.waitForFunction(() => /2 parts/.test(document.getElementById('align-out').textContent)); check('auto-align listens for both', Math.abs((await pins('.chip'))[0] - when(0)) < 0.11);
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-align'); }
await browser.close(); server.close(); finish();

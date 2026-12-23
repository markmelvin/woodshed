// Records another browser tab and checks that what opens is what was played: pitch, stereo, trimming.
import { readFile } from 'node:fs/promises';
import { check, finish, launch, seconds, serve, shot } from './lib.mjs';

const server = await serve();
const { browser, page, context, errors } = await launch(['--auto-select-tab-capture-source-by-title=Music tab']);
try {
  const music = await context.newPage();
  await music.goto(`${server.url}player.html`);
  await music.evaluate(() => {
    document.title = 'Music tab';
    window.start = () => { // 440 Hz left, 660 Hz right, for 4 seconds
      const c = new AudioContext(), m = c.createChannelMerger(2);
      [440, 660].forEach((hz, i) => { const o = c.createOscillator(), g = c.createGain(); g.gain.value = i ? 0.2 : 0.4; o.frequency.value = hz; o.connect(g).connect(m, 0, i); o.start(); o.stop(c.currentTime + 4); });
      m.connect(c.destination);
    };
  });
  await page.bringToFront(); await page.goto(server.url);
  await page.click('#rec-open'); await page.click('#rec-start');
  await page.waitForSelector('#rec-live:not([hidden])');
  await page.waitForTimeout(1500);
  check('waits for the song', (await page.textContent('#rec-status')).startsWith('Listening'));
  await music.evaluate(() => window.start()); await page.waitForTimeout(2000);
  check('shows a level', (await page.textContent('#rec-status')).startsWith('Recording') && await page.locator('#rec-level').evaluate(m => m.value) > 0.3);
  await shot(page, 'recording');
  await page.keyboard.press('Escape');
  check('Escape keeps the take', await page.locator('#rec-live').isVisible());
  await page.waitForTimeout(3500); await page.click('#rec-stop');
  await page.waitForSelector('#play:not(:disabled)');
  check('title is ready to rename', await page.evaluate(() => document.activeElement.id === 'title'));
  await page.keyboard.type('My Riff'); await page.keyboard.press('Tab');
  check('new name reaches the tab search', await page.inputValue('#tab-query') === 'My Riff');
  const saved = () => page.evaluate(() => new Promise(resolve => {
    const r = indexedDB.open('woodshed'); r.onsuccess = () => { const q = r.result.transaction('audio').objectStore('audio').getAll(); q.onsuccess = async () => {
      if (!q.result.length) { resolve(null); return; }
      const c = new OfflineAudioContext(2, 1, 48000), b = await c.decodeAudioData(await q.result[0].arrayBuffer());
      const crossings = ch => { const d = b.getChannelData(ch).subarray(48000, 96000); let n = 0; for (let i = 1; i < d.length; i++) if (d[i - 1] < 0 && d[i] >= 0) n++; return n; };
      const x = b.getChannelData(0), w = 2 * Math.cos(2 * Math.PI * 440 / 48000), breaks = [];
      for (let i = 2; i < x.length; i++) if (Math.abs(x[i] - (w * x[i - 1] - x[i - 2])) > 0.004 && i - (breaks.at(-1) ?? -1e9) > 200) breaks.push(i);
      resolve({ breaks: breaks.map(i => +(i / 48000).toFixed(3)), length: b.duration, left: crossings(0), right: crossings(1), peak: b.getChannelData(0).reduce((m, v) => Math.max(m, v), 0) });
    }; };
  }));
  let rec = null; for (let i = 0; i < 20 && !(rec = await saved()); i++) await page.waitForTimeout(100);
  check('silence is trimmed', rec.length > 4.3 && rec.length < 4.9, `${rec.length.toFixed(2)} s for a 4 s tone`);
  check('recorded in tune, in stereo', Math.abs(rec.left - 440) <= 3 && Math.abs(rec.right - 660) <= 3, `${rec.left} / ${rec.right} Hz, breaks at ${rec.breaks}`);
  check('recorded at the original level', Math.abs(rec.peak - 0.4) < 0.02, rec.peak.toFixed(3));
  await page.locator('#speed').evaluate(el => { el.value = '50'; el.dispatchEvent(new Event('input')); });
  await page.click('#play'); await page.waitForTimeout(3000);
  const now = await seconds(page), g = await page.evaluate(() => window.__peak());
  check('the recording slows down without changing pitch', now > 1.1 && now < 1.8 && Math.abs(1200 * Math.log2(g.hz / 440)) < 15, `${now} s after 3 s, ${g.hz.toFixed(1)} Hz`);
  await page.reload();
  check('the recording is kept', (await page.textContent('#songs')).includes('My Riff'));
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#songs').getByText('Export audio').click()]);
  const wav = await readFile(await file.path());
  check('exports from the song list', file.suggestedFilename() === 'My Riff.wav' && wav.toString('latin1', 0, 4) === 'RIFF' && Math.abs((wav.length - 44) / 4 / wav.readUInt32LE(24) - rec.length) < 0.01, `${file.suggestedFilename()}, ${wav.length} bytes`);
  await page.click('#songs .name'); await page.waitForSelector('#play:not(:disabled)');
  await page.fill('#title', 'AC/DC: "Live"?'); await page.press('#title', 'Tab');
  const [again] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  check('exports from the song, with a legal file name', again.suggestedFilename() === 'AC-DC- -Live-.wav' && (await readFile(await again.path())).equals(wav), again.suggestedFilename());
  await page.click('#home');
  // A silent take explains itself instead of opening an empty song.
  await page.click('#rec-open'); await page.click('#rec-start'); await page.waitForSelector('#rec-live:not([hidden])');
  await page.waitForTimeout(800); await page.click('#rec-stop');
  await page.waitForFunction(() => document.getElementById('rec-error').textContent.includes('silent'), null, { timeout: 5000 });
  check('a silent take says so', await page.locator('#rec-setup').isVisible());
  check('no page errors', !errors.length, errors.join(' | '));
} catch (err) { check('run completed', false, err.message); await shot(page, 'crash-record'); }
await browser.close(); server.close(); finish();

// Manual, Windows only: another program plays a quiet tone and Woodshed records it from the PC's real sound output.
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { check, finish, launch, serve, shot } from './lib.mjs';

const rate = 44100, n = rate * 4, wav = Buffer.alloc(44 + n * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(1000 * Math.sin(2 * Math.PI * 523 * i / rate)), 44 + i * 2);

const server = await serve();
const { browser, page } = await launch(['--force-renderer-accessibility'], { headless: false, sound: true });
const file = fileURLToPath(new URL('./out/tone.wav', import.meta.url));
await writeFile(file, wav);
try {
  await page.goto(server.url);
  await page.click('#rec-open'); await page.click('#rec-start');
  const session = await browser.newBrowserCDPSession(), { processInfo } = await session.send('SystemInfo.getProcessInfo');
  const pid = String(processInfo.find(p => p.type === 'browser').id);
  await new Promise(r => spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('./share-screen.ps1', import.meta.url)), '-BrowserPid', pid, ...process.argv.slice(2)], { stdio: 'inherit' }).on('close', r));
  await page.waitForSelector('#rec-live:not([hidden])', { timeout: 10000 });
  await new Promise(r => spawn('powershell', ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${file}').PlaySync()`]).on('close', r));
  check('hears the other program', (await page.textContent('#rec-status')).startsWith('Recording'), await page.textContent('#rec-status'));
  await page.click('#rec-stop'); await page.waitForSelector('#play:not(:disabled)', { timeout: 8000 }); await page.waitForTimeout(500);
  // Other sounds may be playing on this PC, so look for the tone itself rather than the loudest thing.
  const found = await page.evaluate(() => new Promise(resolve => {
    const r = indexedDB.open('woodshed'); r.onsuccess = () => { const q = r.result.transaction('audio').objectStore('audio').getAll(); q.onsuccess = async () => {
      const b = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await q.result[0].arrayBuffer()), d = b.getChannelData(0);
      const level = (hz, from) => { let re = 0, im = 0; for (let i = 0; i < 48000; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / 48000), p = 2 * Math.PI * hz * i / 48000; re += w * d[from + i] * Math.cos(p); im += w * d[from + i] * Math.sin(p); } return 20 * Math.log10(Math.hypot(re, im) / 12000 + 1e-9); };
      let best = null;
      for (let from = 0; from + 48000 <= d.length; from += 24000) { const tone = level(523, from), near = Math.max(level(513, from), level(533, from)); if (!best || tone - near > best.tone - best.near) best = { tone, near }; }
      resolve({ ...best, seconds: b.duration, peak: 20 * Math.log10(d.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9)) });
    }; };
  }));
  check('records the other program in tune', found.tone - found.near > 20, `523 Hz at ${found.tone.toFixed(0)} dB, 10 Hz either side ${found.near.toFixed(0)} dB, ${found.seconds.toFixed(1)} s, loudest ${found.peak.toFixed(0)} dB`);
} catch (e) { check('run completed', false, `${e.message} | ${await page.textContent('#rec-error')}`); await shot(page, 'crash-system'); }
await browser.close(); server.close(); finish();

// Shared by the browser checks: serves dist/ under a sub-path like GitHub Pages does, and listens to the page's audio output.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname } from 'node:path';
import { chromium } from 'playwright-core';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
export async function serve() {
  // SITE=https://… checks a published copy instead of dist/.
  if (process.env.SITE) return { url: process.env.SITE, close() {} };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (!path.startsWith('/woodshed/') || path.includes('..')) { res.writeHead(404).end(); return; }
    const file = path.slice('/woodshed/'.length) || 'index.html';
    try { const body = await readFile(new URL(`../dist/${file}`, import.meta.url)); res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://localhost:${server.address().port}/woodshed/`, close: () => server.close() };
}
export async function launch(args = [], { headless = true, sound = false } = {}) {
  await mkdir(new URL('./out/', import.meta.url), { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless, ignoreDefaultArgs: ['--mute-audio'], args: [...(sound ? [] : ['--disable-audio-output']), '--autoplay-policy=no-user-gesture-required', ...args] });
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  // Test runs are not visits: an empty script stands in for the analytics one.
  await context.route('https://static.cloudflareinsights.com/**', r => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: '' }));
  await context.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (dest, ...rest) {
      if (dest instanceof AudioDestinationNode) {
        const an = window.__tap ??= Object.assign(dest.context.createAnalyser(), { fftSize: 8192, smoothingTimeConstant: 0 });
        connect.call(this, an);
      }
      return connect.call(this, dest, ...rest);
    };
    window.__peak = () => {
      const an = window.__tap, d = new Float32Array(an.frequencyBinCount);
      an.getFloatFrequencyData(d);
      let i = 2; for (let k = 2; k < d.length - 1; k++) if (d[k] > d[i]) i = k;
      const shift = (d[i - 1] - d[i + 1]) / (2 * (d[i - 1] - 2 * d[i] + d[i + 1]) || 1);
      return { hz: (i + shift) * an.context.sampleRate / an.fftSize, db: d[i] };
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return { browser, context, page, errors };
}
let failed = 0;
export function check(name, ok, detail = '') { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`); }
export const finish = () => { process.exitCode = failed ? 1 : 0; console.log(failed ? `${failed} failed` : 'all passed'); };
export const shot = (page, name) => page.screenshot({ path: `e2e/out/${name}.png` });
export const seconds = page => page.evaluate(() => { const [m, s] = document.getElementById('clock').textContent.split(':'); return m * 60 + Number(s); });

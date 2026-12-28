// Runs the independent browser checks side by side.
import { spawn } from 'node:child_process';
const results = await Promise.all(['audio', 'tabs', 'strip', 'record', 'share', 'edit'].map(name => new Promise(resolve => {
  let out = '';
  const p = spawn(process.execPath, [new URL(`./${name}.mjs`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1')]);
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => { console.log(`== ${name}\n${out}`); resolve(code); });
})));
process.exitCode = results.some(Boolean) ? 1 : 0;

// Runs the independent browser checks side by side. Those that measure live sound go first, so the others cannot make it stutter.
import { spawn } from 'node:child_process';
const run = name => new Promise(resolve => {
  let out = '';
  const p = spawn(process.execPath, [new URL(`./${name}.mjs`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1')]);
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => { console.log(`== ${name}\n${out}`); resolve(code); });
});
const results = [];
for (const group of [['audio', 'record', 'tabs'], ['strip', 'share', 'edit', 'picture'], ['align', 'parts', 'lyrics'], ['chords']]) results.push(...await Promise.all(group.map(run)));
process.exitCode = results.some(Boolean) ? 1 : 0;

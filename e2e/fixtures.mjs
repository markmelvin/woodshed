// Synthetic song shared by the browser checks.
/** Second k of the song is a steady tone at 300 + 40k Hz, so pitch and position can both be read from the output. */
export const toneAt = t => 300 + 40 * Math.floor(t);
export function song(length) {
  const rate = 44100, n = rate * length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let phase = 0;
  for (let i = 0; i < n; i++) { phase += 2 * Math.PI * toneAt(i / rate) / rate; buf.writeInt16LE(Math.round(9000 * Math.sin(phase)), 44 + i * 2); }
  return buf;
}
export const openSong = async page => {
  await page.setInputFiles('#file', { name: '01 - Test Song (Official Audio).wav', mimeType: 'audio/wav', buffer: song(30) });
  await page.waitForFunction(() => document.getElementById('play').textContent === 'Play');
};
export const slide = (page, id, v) => page.locator(id).evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, String(v));
export const seekTo = async (page, t) => { const b = await page.locator('#overview').boundingBox(); await page.mouse.click(b.x + b.width * t / 30, b.y + 15); };
/** Two sections of one bar each. */
export const TEXT = ['Riff', ...['e|--0--2--3--5--|', 'B|--------------|', 'G|--------------|', 'D|--------------|', 'A|--------------|', 'E|--------------|'], '', 'Verse', ...['G|--------------|', 'D|--------------|', 'A|--3--3--5--5--|', 'E|--------------|']].join('\n');

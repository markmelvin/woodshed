/** Finds the words in a picture of tab: lyrics under the staves and section titles above them. */
import type { Picture, Reading } from './read';

export interface Word { text: string; x0: number; x1: number; /** 0…100 */ sure: number }
/** Reads one line of dark text on white; positions are in pixels of the canvas. */
export type TextReader = (line: HTMLCanvasElement) => Promise<Word[]>;

const TEXT_HEIGHT = 40;
/** A strip of the picture, dark on white and large enough to read. Null when there is nothing in it. @param bright only what stands out as much as the notes do */
function strip(picture: Picture, scale: number, x0: number, x1: number, y0: number, y1: number, zoom: number, bright: boolean): { canvas: HTMLCanvasElement; zoom: number } | null {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })!, pad = 12;
  canvas.width = Math.round((x1 - x0) * zoom) + pad * 2; canvas.height = Math.round((y1 - y0) * zoom) + pad * 2;
  g.imageSmoothingQuality = 'high';
  g.drawImage(picture, x0 / scale, y0 / scale, (x1 - x0) / scale, (y1 - y0) / scale, pad, pad, canvas.width - pad * 2, canvas.height - pad * 2);
  const image = g.getImageData(0, 0, canvas.width, canvas.height), d = image.data, lum = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const count = new Uint32Array(256);
  for (let y = pad; y < canvas.height - pad; y++) for (let x = pad; x < canvas.width - pad; x++) count[Math.round(lum((y * canvas.width + x) * 4))]++;
  const back = count.indexOf(Math.max(...count)), w = canvas.width, floor = bright ? Math.max(back, 255 - back) * 0.72 : 0;
  const ink = (x: number, y: number) => (x >= pad && x < w - pad && y >= pad && y < canvas.height - pad ? Math.max(0, Math.abs(lum((y * w + x) * 4) - back)) : 0);
  // Every group of words is brought to full contrast by itself, so that a bright button does not drown the rest.
  const peaks = Array.from({ length: w }, (_, x) => { let m = 0; for (let y = 0; y < canvas.height; y++) m = Math.max(m, ink(x, y)); return m; }), least = 22, tops = new Float32Array(w);
  let any = false;
  for (let x = 0; x < w;) {
    if (peaks[x] < least) { x++; continue; }
    let end = x; for (let k = x; k < w && k - end < TEXT_HEIGHT * 0.6; k++) if (peaks[k] >= least) end = k;
    const group = peaks.slice(x, end + 1).sort((a, b) => a - b), top = group[Math.floor(group.length * 0.8)];
    if (group.at(-1)! >= floor) { tops.fill(top, x, end + 1); any = true; }
    x = end + 1;
  }
  if (!any) return null;
  for (let y = 0; y < canvas.height; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = tops[x] ? 255 - Math.min(255, Math.max(0, ink(x, y) / tops[x] - 0.12) * 290) : 255; d[i + 3] = 255; }
  g.putImageData(image, 0, 0);
  return { canvas, zoom };
}

/** Sets words well apart, but not far apart: both help the recogniser. `back` turns a position in the result into one in the original. */
function respace(src: HTMLCanvasElement): { canvas: HTMLCanvasElement; back: (x: number) => number } {
  const { width, height } = src, d = src.getContext('2d')!.getImageData(0, 0, width, height).data, runs: [number, number][] = [], least = TEXT_HEIGHT * 0.17, space = Math.round(TEXT_HEIGHT * 0.55);
  for (let x = 0; x < width; x++) {
    let ink = false; for (let y = 0; y < height && !ink; y++) ink = d[(y * width + x) * 4] < 150;
    if (!ink) continue;
    const last = runs.at(-1); if (last && x - last[1] < least) last[1] = x + 1; else runs.push([x, x + 1]);
  }
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, starts: number[] = [];
  let at = space; for (const [a, b] of runs) { starts.push(at); at += b - a + space; }
  canvas.width = Math.max(1, at); canvas.height = height; g.fillStyle = '#fff'; g.fillRect(0, 0, at, height);
  runs.forEach(([a, b], i) => g.drawImage(src, a - 1, 0, b - a + 2, height, starts[i] - 1, 0, b - a + 2, height));
  return { canvas, back: x => { const i = Math.max(0, starts.findLastIndex(s => s <= x + 2)); return runs[i] ? runs[i][0] + Math.min(x - starts[i], runs[i][1] - runs[i][0]) : 0; } };
}
/** What a recogniser makes of thin letters, put right. */
const tidy = (text: string) => text.replace(/[|\[\]](?=$|['’])/g, 'I').replace(/^[|]$/, 'I').replace(/[‘’`]/g, "'").replace(/[^\p{L}\p{N}'.,!?&-]/gu, '');

/** Words in the picture, by staff and left to right, in the reading's coordinates. */
export async function readWords(picture: Picture, r: Reading & { scale: number }, read: TextReader, progress = (_: number) => {}): Promise<{ words: Word[][]; titles: Word[][] }> {
  const words: Word[][] = [], titles: Word[][] = [];
  const line = async (s: Reading['staves'][number], y0: number, y1: number, bright: boolean): Promise<Word[]> => {
    const zoom = TEXT_HEIGHT / s.gap, got = y1 - y0 > s.gap ? strip(picture, r.scale, s.x0, s.x1, Math.max(0, y0), Math.min(r.height, y1), zoom, bright) : null;
    if (!got) return [];
    const spaced = respace(got.canvas);
    return (await read(spaced.canvas)).map(w => ({ sure: w.sure, text: tidy(w.text), x0: s.x0 + (spaced.back(w.x0) - 12) / zoom, x1: s.x0 + (spaced.back(w.x1) - 12) / zoom })).filter(w => w.text);
  };
  for (const [i, s] of r.staves.entries()) {
    progress(i / r.staves.length);
    const top = s.lines[0], next = r.staves[i + 1];
    // Titles move up to make room for bends and the like, but stay below the words of the staff before.
    const above = r.staves[i - 1], roof = above ? above.lines.at(-1)! + ((above.stems ? r.foot : 0.6) + 2.2) * above.gap : 0, high: Word[] = [];
    for (const [a, b] of [[3.7, 1.85], [5.3, 3.6], [6.3, 4.6]]) high.push(...await line(s, Math.max(roof, top - s.gap * a), top - s.gap * b, true));
    titles.push(high);
    // Below the stems, or closer when the staff has none.
    const y0 = s.lines.at(-1)! + (s.stems ? r.foot + 0.12 : 0.6) * s.gap;
    const found = await line(s, y0, Math.min(y0 + s.gap * 2.1, next ? next.lines[0] - s.gap * 1.8 : Infinity), false);
    // Buttons and other drawings come out as nonsense.
    const mean = found.reduce((a, w) => a + w.sure, 0) / (found.length || 1);
    words.push(found.filter(w => w.sure >= (mean >= 60 ? 30 : 80)));
  }
  return { words, titles };
}

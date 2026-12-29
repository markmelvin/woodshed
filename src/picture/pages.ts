/** From picture files to a tab, with drawings to check it by. */
import { assemble, type Assembled, type Page } from './assemble';
import { readText, stopReading } from './ocr';
import { readPicture } from './read';
import { readWords } from './words';

export interface ReadPage extends Page { picture: ImageBitmap; scale: number; /** false when only the words could not be read */ worded: boolean }
/** A picture that holds no tab. */
export class NoTab extends Error {}
/** @param file a picture that was opened already is closed again if there is no tab in it */
export async function readPage(file: Blob | ImageBitmap, progress: (share: number) => void): Promise<ReadPage> {
  let picture: ImageBitmap;
  try { picture = file instanceof ImageBitmap ? file : await createImageBitmap(file); } catch { throw new Error('That file is not a picture this browser can open.'); }
  const reading = readPicture(picture);
  if (!reading.staves.length) { picture.close(); throw new NoTab('No tab was found in that picture. It should show whole lines of tab, straight and sharp, as a screenshot does.'); }
  try { return { picture, reading, scale: reading.scale, worded: true, ...await readWords(picture, reading, readText, progress) }; }
  catch { return { picture, reading, scale: reading.scale, worded: false, words: [], titles: [] }; }
}
export { firstBar } from './assemble';
export const done = stopReading;
export function combine(pages: ReadPage[]): Assembled {
  const out = assemble(pages);
  if (pages.some(p => !p.worded)) out.doubts.push('The words could not be read, because the text reader did not load.');
  return out;
}

const GAP = 15;
/** Each line of the picture with what was read from it underneath. Lines without notes are left out. */
export function drawings({ picture, reading, scale }: ReadPage): HTMLCanvasElement[] {
  return reading.staves.filter(s => s.bars.some(b => b.beats.length || b.covered)).map(s => {
    const k = GAP / s.gap, canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, dpr = Math.min(2, devicePixelRatio || 1);
    const left = s.x0 - s.gap, width = (s.x1 - left + s.gap) * k, up = GAP * 1.9, rows = (s.lines.length - 1) * GAP, height = up + rows + GAP * 3, below = height + GAP * 1.4;
    canvas.width = width * dpr; canvas.height = (below + rows + GAP) * dpr; canvas.style.width = `${width}px`; canvas.style.height = `${below + rows + GAP}px`;
    g.scale(dpr, dpr); g.fillStyle = '#fff'; g.fillRect(0, 0, width, below + rows + GAP);
    g.imageSmoothingQuality = 'high';
    g.drawImage(picture, left / scale, (s.lines[0] - up / k) / scale, width / k / scale, height / k / scale, 0, 0, width, height);
    const x = (v: number) => (v - left) * k, y = (row: number) => below + row * GAP;
    g.fillStyle = '#b9c4bd'; s.lines.forEach((_, i) => g.fillRect(x(s.x0), y(i), (s.x1 - s.x0) * k, 1));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const b of s.bars) {
      if (b.covered || !b.counted || b.unread) { g.fillStyle = 'rgba(224,120,20,.22)'; g.fillRect(x(b.x0), y(0) - 4, (b.x1 - b.x0) * k, rows + 8); }
      g.fillStyle = '#5c6b63'; g.fillRect(x(b.x0), y(0), 1, rows);
      if (b.number !== null) { g.font = '10px system-ui, sans-serif'; g.fillText(String(b.number), x(b.x0) + 12, y(0) - 11); }
      g.font = 'bold 13px system-ui, sans-serif';
      for (const q of b.beats) for (const n of q.notes) {
        const text = (n.held ? `(${n.fret})` : n.fret) + n.mark, w = g.measureText(text).width + 3, at = x(n.box.x + n.box.w / 2);
        g.fillStyle = n.sure ? '#fff' : '#ffd9ae'; g.fillRect(at - w / 2, y(n.row) - 7, w, 14);
        g.fillStyle = n.sure ? '#1d2420' : '#a34700'; g.fillText(text, at, y(n.row) + 1);
      }
    }
    return canvas;
  });
}

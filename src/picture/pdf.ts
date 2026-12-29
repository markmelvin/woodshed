/** Turns the pages of a PDF into pictures, on this device. */
import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { bestScale } from './read';

/** Wide enough to find the lines in; the page is then drawn again at the size that suits them. */
const WIDTH = 2000;
async function draw(page: PDFPageProxy, scale: number): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale }), canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  // Pictures in a PDF would be enlarged in blocks, which ruins small figures.
  const g = canvas.getContext('2d')!; Object.defineProperty(g, 'imageSmoothingEnabled', { get: () => true, set() {} }); g.imageSmoothingQuality = 'high';
  await page.render({ canvas, viewport, background: '#fff' }).promise;
  return canvas;
}
/** Takes the white margins off, so that the background is that of the tab: screenshots of dark pages are often printed on white paper. Null for an empty page. */
function trim(canvas: HTMLCanvasElement): Promise<ImageBitmap> | null {
  const { width, height } = canvas, d = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  if (x1 < 0) return null;
  // A dark page fills its corners. Around it nothing white may stay, while ink on white needs some room.
  const dark = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].filter(([x, y]) => d[(Math.min(y1 - 3, Math.max(y0 + 3, y)) * width + Math.min(x1 - 3, Math.max(x0 + 3, x))) * 4] < 128).length > 2;
  const pad = dark ? -2 : 20, left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
  return createImageBitmap(canvas, left, top, Math.min(width, x1 + pad) - left, Math.min(height, y1 + pad) - top);
}
/** The pages one at a time, as each takes a lot of memory. `picture` is null for an empty page. */
export async function* pdfPages(file: Blob): AsyncGenerator<{ picture: ImageBitmap | null; number: number; count: number }> {
  GlobalWorkerOptions.workerSrc = workerUrl;
  let task: PDFDocumentLoadingTask | undefined;
  try {
    task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const doc = await task.promise.catch(e => { throw new Error((e as Error)?.name === 'PasswordException' ? 'That PDF is locked with a password. Save a copy without one first.' : 'That PDF could not be opened. It may be damaged.'); });
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number), one = page.getViewport({ scale: 1 }), scale = Math.min(WIDTH / one.width, 6000 / one.height);
      let canvas = await draw(page, scale), picture = await trim(canvas);
      const more = picture ? bestScale(picture) : 1;
      if (Math.abs(more - 1) > 0.02) { picture?.close(); canvas.width = 0; canvas = await draw(page, scale * more); picture = await trim(canvas); }
      canvas.width = canvas.height = 0; page.cleanup();
      yield { picture, number, count: doc.numPages };
    }
  } finally { await task?.destroy(); }
}

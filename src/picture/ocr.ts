/** Reads printed words with Tesseract, in this browser. Its files are served with the app and only fetched when first needed. */
import { createWorker, PSM, type Worker } from 'tesseract.js';
import type { TextReader } from './words';

let worker: Promise<Worker> | undefined;
function start(): Promise<Worker> {
  const at = (path: string) => new URL(`ocr/${path}`, document.baseURI).href;
  worker ??= (async () => {
    const w = await createWorker('eng', 1, { workerPath: at('worker.min.js'), corePath: at('tesseract-core-simd-lstm.wasm.js'), langPath: at('').replace(/\/$/, ''), gzip: true, cacheMethod: 'none' });
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
    return w;
  })().catch(e => { worker = undefined; throw e; });
  return worker;
}
export const readText: TextReader = async line => {
  const { data } = await (await start()).recognize(line, {}, { blocks: true });
  return (data.blocks ?? []).flatMap(b => b.paragraphs).flatMap(p => p.lines).flatMap(l => l.words).map(w => ({ text: w.text, x0: w.bbox.x0, x1: w.bbox.x1, sure: w.confidence }));
};
/** Frees its memory. */
export function stopReading(): void { const w = worker; worker = undefined; void w?.then(x => x.terminate(), () => {}); }

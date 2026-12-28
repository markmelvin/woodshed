import { alphaTab } from '@coderline/alphatab-vite';
import { copyFileSync, mkdirSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The text reader fetches its parts by address, so they are served as they are.
mkdirSync('public/ocr', { recursive: true });
for (const file of ['tesseract.js/dist/worker.min.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz']) copyFileSync(`node_modules/${file}`, `public/ocr/${file.split('/').at(-1)}`);

export default defineConfig({
  base: './', // works under any GitHub Pages path
  plugins: [alphaTab()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, rollupOptions: { input: ['index.html', 'player.html'] } },
  test: { include: ['test/**/*.test.ts'] },
});

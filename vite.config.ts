import { alphaTab } from '@coderline/alphatab-vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // works under any GitHub Pages path
  plugins: [alphaTab()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, rollupOptions: { input: ['index.html', 'player.html'] } },
  test: { include: ['test/**/*.test.ts'] },
});

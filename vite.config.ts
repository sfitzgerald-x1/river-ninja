import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Multi-page build: index.html (build gallery), game.html (integrated game) and every pages/*.html POC.
const root = process.cwd();
const pages = existsSync(resolve(root, 'pages')) ? readdirSync(resolve(root, 'pages')).filter((f) => f.endsWith('.html')) : [];
const input: Record<string, string> = {
  index: resolve(root, 'index.html'),
  game: resolve(root, 'game.html'),
};
for (const p of pages) input[p.replace(/\.html$/, '')] = resolve(root, 'pages', p);

export default defineConfig({
  base: './',
  build: { outDir: 'dist', rollupOptions: { input } },
  // maxWorkers: locally, cap test parallelism so one full run can't take every core on the shared machine (many agents
  // run here); CI keeps vitest's default (a higher cap than the runner's cores slows the timed tests past their limits)
  test: { include: ['src/**/*.test.ts'], environment: 'node', maxWorkers: process.env.CI ? undefined : 6 },
} as never);

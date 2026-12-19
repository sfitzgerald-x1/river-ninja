import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// Multi-page build: index.html (build gallery), game.html (integrated game) and every pages/*.html POC.
const root = process.cwd();
const pages = existsSync(resolve(root, 'pages')) ? readdirSync(resolve(root, 'pages')).filter((f) => f.endsWith('.html')) : [];
const input: Record<string, string> = {
  index: resolve(root, 'index.html'),
  game: resolve(root, 'game.html'),
};
for (const p of pages) input[p.replace(/\.html$/, '')] = resolve(root, 'pages', p);

// Share card: X / Open Graph need ABSOLUTE URLs. VITE_GAME_URL (the published game page, e.g. the River artifact) is set
// at build time; the card image sits beside it as share-card.png (public/). Without it the tags fall back to relative paths
// (fine locally; X only fetches cards from a public address anyway).
function shareCard(): Plugin {
  const esc = (v: string): string =>
    v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return {
    name: 'river-ninja-share-card',
    transformIndexHtml(html) {
      if (!html.includes('%SHARE_CARD_URL%') && !html.includes('%GAME_PAGE_URL%')) return html; // only game.html
      let page = './game.html';
      let image = './share-card.png';
      const env = process.env.VITE_GAME_URL ?? '';
      if (env) {
        try {
          const base = new URL(env); // must be absolute http(s) with a host for X / OG
          if ((base.protocol !== 'https:' && base.protocol !== 'http:') || !base.host) throw new Error('not http(s)');
          const img = new URL('share-card.png', base).href;
          page = base.href; // assign both only once both resolved
          image = img;
        } catch {
          console.warn(`[share-card] VITE_GAME_URL is not an absolute http(s) URL (${env}); using relative card URLs`);
        }
      }
      return html.replace(/%SHARE_CARD_URL%/g, () => esc(image)).replace(/%GAME_PAGE_URL%/g, () => esc(page));
    },
  };
}

export default defineConfig({
  plugins: [shareCard()],
  base: './',
  build: { outDir: 'dist', rollupOptions: { input } },
  // maxWorkers: locally, cap test parallelism so one full run can't take every core on the shared machine (many agents
  // run here); CI keeps vitest's default (a higher cap than the runner's cores slows the timed tests past their limits)
  // testTimeout: the simulation suites (boss benches, level builds, ability cycles) take 1–3 s locally but have run past
  // vitest's 5 s default on loaded CI runners (#159, #163); 30 s keeps a real hang visible without flaking on load.
  test: { include: ['src/**/*.test.ts'], environment: 'node', maxWorkers: process.env.CI ? undefined : 6, testTimeout: 30_000 },
} as never);

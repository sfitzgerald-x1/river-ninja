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
  return {
    name: 'river-ninja-share-card',
    transformIndexHtml(html) {
      const page = process.env.VITE_GAME_URL ?? '';
      const image = page ? new URL('share-card.png', page).href : './share-card.png';
      return html.replaceAll('%SHARE_CARD_URL%', image).replaceAll('%GAME_PAGE_URL%', page || './game.html');
    },
  };
}

export default defineConfig({
  plugins: [shareCard()],
  base: './',
  build: { outDir: 'dist', rollupOptions: { input } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
} as never);

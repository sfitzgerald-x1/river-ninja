import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';

// What `vite build` ships: these pages only. The other pages/*.html are test pages (POCs): the dev server serves them all,
// but they stay out of dist/. RN_POC_PAGES=1 builds them too (to measure pages/perf.html on a production build).
const root = process.cwd();
const shipped = ['index.html', 'game.html', 'pages/sound.html'];
for (const p of ['demo-capture.html', 'evo.html']) if (existsSync(resolve(root, p))) shipped.push(p); // (not on every branch)
if (process.env.RN_POC_PAGES === '1') {
  for (const f of readdirSync(resolve(root, 'pages'))) if (f.endsWith('.html') && f !== 'sound.html') shipped.push(`pages/${f}`);
}
const input: Record<string, string> = {};
for (const p of shipped) input[p.replace(/^pages\//, '').replace(/\.html$/, '')] = resolve(root, p);

// Share card: X / Open Graph need ABSOLUTE URLs. VITE_GAME_URL (the published game page, e.g. the River artifact) is set
// at build time; the card image sits beside it as share-card.jpg (public/). Without it the tags fall back to relative paths
// (fine locally; X only fetches cards from a public address anyway).
function shareCard(): Plugin {
  const esc = (v: string): string =>
    v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return {
    name: 'river-ninja-share-card',
    transformIndexHtml(html) {
      if (!html.includes('%SHARE_CARD_URL%') && !html.includes('%GAME_PAGE_URL%')) return html; // only game.html
      let page = './game.html';
      let image = './share-card.jpg';
      const env = process.env.VITE_GAME_URL ?? '';
      if (env) {
        try {
          const base = new URL(env); // must be absolute http(s) with a host for X / OG
          if ((base.protocol !== 'https:' && base.protocol !== 'http:') || !base.host) throw new Error('not http(s)');
          const img = new URL('share-card.jpg', base).href;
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

// Prebuilt default level (user: "Loading time … investigate if there is anything we can optimize"; design: the perf
// thread's brief "prebuilt / cached default level"). Building the journey takes ≈ 3.2 s of the cold load on the player's
// main thread. At `vite build` the default level (the journey, seed 1) is built once here, in Node, through
// Vite's module runner, and emitted as a content-hashed JSON asset; the game fetches it and parses it (src/game/
// prebuiltLevel.ts). Generated on every build and never committed, so an asset can't go stale against the code it ships
// with. The dev server and vitest get no assets (an empty map): they build in place as always. RN_NO_PREBUILT=1 skips it.
function prebuiltLevels(): Plugin {
  const assets: { id: string; fileName: string; json: string }[] = [];
  let debugBuild = false; // as the game decides it (debugGate.ts debugAllowed): a DEV build or VITE_DEBUG=1 (shell or .env)
  return {
    name: 'river-ninja-prebuilt-levels',
    apply: 'build',
    configResolved(config) {
      debugBuild = !!config.env.DEV || config.env.VITE_DEBUG === '1'; // the game's debugAllowed(): DEV or VITE_DEBUG=1
    },
    async config() {
      if (process.env.RN_NO_PREBUILT === '1') return;
      const { runnerImport } = await import('vite');
      const run = async <T,>(file: string): Promise<T> =>
        (await runnerImport<T>(resolve(root, file), { configFile: false, logLevel: 'error' } as never)).module;
      // (one import for the builder and the writer: a second runnerImport would have its own copy of world/stretch and lose the stretch record)
      const pre = await run<{ buildJourney(seed: number): unknown; prebuiltJson(level: unknown): string }>('src/game/prebuiltBuild.ts');
      const map: Record<string, string> = {};
      for (const [id, build] of [['journey', pre.buildJourney]] as const) {
        const t0 = Date.now();
        const json = pre.prebuiltJson(build(1));
        const hash = createHash('sha1').update(json).digest('hex').slice(0, 12);
        const fileName = `assets/level-${id}-1-${hash}.json`;
        assets.push({ id, fileName, json });
        map[id] = `./${fileName}`;
        console.log(`[prebuilt-levels] ${fileName}: ${(json.length / 1e6).toFixed(2)} MB, built in ${Date.now() - t0} ms`);
      }
      return { define: { __PREBUILT_LEVELS__: JSON.stringify(map) } };
    },
    transformIndexHtml(html) {
      // only the game page: start downloading the asset this page will fetch (the same choice as prebuiltAssetFor:
      // the journey's default seed, whatever ?level= says, never ?test / ?nocache), so no other page pays for an unused download
      if (!assets.length || !html.includes('id="boot-veil"')) return html;
      const map = JSON.stringify(Object.fromEntries(assets.map((a) => [a.id, `./${a.fileName}`])));
      const pick =
        // ?test is a debug parameter: only debug builds (VITE_DEBUG=1) honour it (debugGate.ts), so only they skip on it
        `(function(){var q=new URLSearchParams(location.search);if(${debugBuild ? "q.has('test')||" : ''}q.has('nocache'))return;` +
        `var s=q.get('seed');if(s!==null&&Math.floor(Number(s))!==1)return;var m=${map};` +
        `var h=m.journey;if(!h)return;var l=document.createElement('link');` +
        `l.rel='preload';l.as='fetch';l.crossOrigin='anonymous';l.href=h;document.head.appendChild(l);})();`;
      return { html, tags: [{ tag: 'script', children: pick, injectTo: 'head' }] };
    },
    generateBundle() {
      for (const a of assets) this.emitFile({ type: 'asset', fileName: a.fileName, source: a.json });
    },
  };
}

// Gzipped models: the live host sends .glb files uncompressed. The build writes `<file>.glb.gz` beside every .glb of
// public/ and points the page's model preloads at it; src/render/loadGlb.ts reads it, and falls back to the plain file,
// which still ships. The dev server, vitest and scripts/single-file.mjs don't use this and read the plain files.
export function glbGzip(): Plugin {
  const dir = resolve(root, 'public');
  return {
    name: 'river-ninja-glb-gzip',
    apply: 'build',
    config: () => ({ define: { __GLB_GZ__: 'true' } }),
    // the preload must name the URL loadGlb asks for, or the browser downloads both copies
    transformIndexHtml: (html: string) =>
      html.replace(/<link\b[^>]*\brel="preload"[^>]*>/g, (tag) => tag.replace(/(\bhref="[^"]*\.glb)"/, '$1.gz"')),
    generateBundle() {
      for (const name of readdirSync(dir, { recursive: true }) as string[]) {
        if (!name.endsWith('.glb')) continue;
        const source = gzipSync(readFileSync(resolve(dir, name)), { level: 9 });
        this.emitFile({ type: 'asset', fileName: `${name.replace(/\\/g, '/')}.gz`, source });
      }
    },
  };
}

function gitBuildSha(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

export default defineConfig({
  define: { __BUILD__: JSON.stringify(gitBuildSha()) },
  plugins: [shareCard(), prebuiltLevels(), glbGzip()],
  base: './',
  build: { outDir: 'dist', rollupOptions: { input } },
  // The dev server looks for dependencies to pre-bundle in the build's input unless told otherwise: name every page, or a
  // test page's first visit would find new ones and reload.
  optimizeDeps: { entries: ['*.html', 'pages/*.html'] },
  // maxWorkers: locally, cap test parallelism so one full run can't take every core on the shared machine (many agents
  // run here); CI keeps vitest's default (a higher cap than the runner's cores slows the timed tests past their limits)
  // Keep the local timeout at 30 s. On GitHub, give individual tests enough time to finish so the fast-suite
  // file budget, not a loaded runner's default per-test timeout, decides ordinary timing regressions.
  test: { include: ['src/**/*.test.ts'], setupFiles: ['src/mechanics/shared/nearCheck.setup.ts'], environment: 'node', maxWorkers: process.env.CI ? undefined : 6, testTimeout: process.env.GITHUB_ACTIONS === 'true' ? 120_000 : 30_000 },
} as never);

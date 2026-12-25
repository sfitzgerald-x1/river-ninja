#!/usr/bin/env node
// Build ONE self-contained HTML file of the game (game.html) for publishing as a single shareable artifact:
// the bundled JS, the CSS, the coverage worker and the runtime assets (models/*.glb, models/clips.json,
// nature/*.glb, sfx/*) are all inlined. A tiny shim in the page serves the inlined assets to fetch() and the inlined
// worker to `new Worker(...)` by file name, so the game code runs unchanged.
//
// Usage: node scripts/single-file.mjs [out.html] [--param key=value ...]   (default dist-single/river-ninja.html)
//   --param adds default URL parameters the page applies when they are absent (e.g. --param level=ascent --param debug),
//   for hosts where the viewer cannot edit the query string. Parameters in the real URL always win.
// The output is a build artifact: it is git-ignored and never committed.
import { build } from 'vite';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const root = process.cwd();
const argv = process.argv.slice(2);
const params = [];
for (let i = argv.indexOf('--param'); i >= 0; i = argv.indexOf('--param')) params.push(...argv.splice(i, 2).slice(1));
const out = resolve(argv[0] ?? 'dist-single/river-ninja.html');
const tmp = join(tmpdir(), `rn-single-${process.pid}`);

await build({
  root,
  configFile: false,
  base: './',
  logLevel: 'warn',
  build: {
    outDir: tmp,
    emptyOutDir: true,
    assetsInlineLimit: 1e9,
    cssCodeSplit: false,
    modulePreload: false,
    chunkSizeWarningLimit: 1e9,
    rollupOptions: { input: resolve(root, 'game.html'), output: { codeSplitting: false } },
  },
});

const read = (p) => readFileSync(join(tmp, p));
let html = read('game.html').toString('utf8');

// Images and video do not go through the fetch shim. Only embed the landscape posters.
const posters = {};
for (const id of ['sakura', 'ridge', 'maple', 'bamboo', 'winter']) {
  posters[id] = `data:image/webp;base64,${read(`loading/${id}.webp`).toString('base64')}`;
}
const marker = 'var offline = null;';
if (!html.includes(marker)) throw new Error('single-file: loading scene marker is missing');
html = html.replace(marker, () => `var offline = ${JSON.stringify(posters)};`);

// Runtime assets the game fetches by URL (GLTFLoader / fetch), keyed "<dir>/<file>".
const assets = {};
for (const dir of ['models', 'nature', 'sfx']) {
  let files = [];
  try { files = readdirSync(join(tmp, dir)); } catch { continue; }
  for (const f of files) if (/\.(glb|json|bin)$/.test(f)) assets[`${dir}/${f}`] = read(join(dir, f)).toString('base64');
}
// Worker bundles (self-contained IIFEs), keyed by emitted file name.
const workers = {};
for (const f of readdirSync(join(tmp, 'assets'))) if (/\.worker-[^/]*\.js$/.test(f)) workers[f] = read(join('assets', f)).toString('utf8');

const scriptRe = /<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/;
const cssRe = /<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/;
const js = html.match(scriptRe);
if (!js) throw new Error('single-file: no module entry script in game.html');
const css = html.match(cssRe);
const safe = (s) => s.replace(/<\/(script|style)/gi, '<\\/$1');

// The bundle resolves asset folders with `new URL('../models/', import.meta.url)`; an inline script's import.meta.url
// is the page URL, which may be opaque (about:srcdoc, blob:) where an artifact is embedded. Give it a stable http base.
const code = read(js[1]).toString('utf8').replaceAll('import.meta.url', 'globalThis.__rnBase');

const defaults = Object.fromEntries(params.map((p) => { const [k, ...v] = p.split('='); return [k, v.join('=')]; }));
const shim = `<script>(()=>{
try {
  const D = ${JSON.stringify(defaults)}, q = new URLSearchParams(location.search);
  let add = false;
  for (const k in D) if (!q.has(k)) { q.set(k, D[k]); add = true; }
  if (add) history.replaceState(history.state, '', location.pathname + '?' + q + location.hash);
} catch {}
globalThis.__rnBase = /^https?:/.test(location.href) ? location.href : 'https://river-ninja.invalid/app/game.html';
const A = ${JSON.stringify(assets)};
const W = ${JSON.stringify(workers)};
const cache = {};
const bytes = (k) => cache[k] ??= Uint8Array.from(atob(A[k]), (c) => c.charCodeAt(0));
const key = (u) => { const s = String(u).split(/[?#]/)[0]; for (const k in A) if (s.endsWith('/' + k)) return k; };
const f0 = globalThis.fetch.bind(globalThis);
globalThis.fetch = (u, o) => {
  const k = key(u instanceof Request ? u.url : u);
  if (!k) return f0(u, o);
  const type = k.endsWith('.json') ? 'application/json' : 'model/gltf-binary';
  return Promise.resolve(new Response(bytes(k), { status: 200, headers: { 'Content-Type': type } }));
};
const W0 = globalThis.Worker;
if (W0) globalThis.Worker = function (u, o) {
  const s = String(u);
  for (const n in W) if (s.includes(n)) return new W0(URL.createObjectURL(new Blob([W[n]], { type: 'text/javascript' })), o);
  return new W0(u, o);
};
})();</script>`;

html = html.replace(js[0], () => `${shim}\n<script type="module">${safe(code)}</script>`);
if (css) html = html.replace(css[0], () => `<style>${safe(read(css[1]).toString('utf8'))}</style>`);
if (/(src|href)="\.\/assets\//.test(html)) throw new Error('single-file: an asset reference was left un-inlined');

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
rmSync(tmp, { recursive: true, force: true });
console.log(`single-file: ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB; ${Object.keys(assets).length} assets, ${Object.keys(workers).length} worker)`);

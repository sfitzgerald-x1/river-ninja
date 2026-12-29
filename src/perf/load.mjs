#!/usr/bin/env node
// Cold-load breakdown of the game: pages/perf.html (the real game entry, instrumented; NOT the scripted run) in
// Playwright's own headless Chromium with ANGLE on Metal, from navigation to the first playable frame (the player's
// spawn). Reports, per run:
//   - the page's load marks (module start, level build + its BUILD_PROFILE phases, world.init, boot, first frame, the
//     GPU warm-up, interactive) and the program count;
//   - the network/parse waterfall from Resource Timing (bytes and time per resource, by type);
//   - a CPU profile (V8 sampling, 200 µs) from navigation to interactive: the top functions by INCLUSIVE time within the
//     game's own sources, and by SELF time overall, each named by file:line.
// Usage (a server on PERF_BASE, dev `vite` or `vite preview` of a production build; --page perf needs that build made
// with RN_POC_PAGES=1, as the shipped build leaves pages/perf.html out):
//   PERF_BASE=http://127.0.0.1:5189/ node src/perf/load.mjs [--page perf|game] [--level journey|ascent] [--runs 2] [--out dir] [--query "a=b"]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const base = process.env.PERF_BASE ?? 'http://127.0.0.1:5189/';
const level = opt('--level', 'journey');
const runs = Number(opt('--runs', '1'));
const out = opt('--out', join(process.env.TMPDIR ?? '/tmp', 'rn-perf-load'));
const extra = opt('--query', '');
// --page game: the REAL game.html (its preloads, the prebuilt level, the boot veil), timed from the outside: each boot
// stage's text (#boot-stage), the level ready mark (__rnLevelAt / __rnLevelSource) and PLAYABLE = the veil fading.
// --page perf (default): the instrumented perf page (per-phase marks, BUILD_PROFILE, warm-up stats) — note that it
// cannot use the prebuilt level (the asset path is relative to game.html), so it always builds.
const pageKind = opt('--page', 'perf');
mkdirSync(out, { recursive: true });

const url =
  pageKind === 'game'
    ? `${base}game.html${['menu=0', level === 'ascent' ? 'level=ascent' : '', extra].filter(Boolean).join('&').replace(/^./, (c) => `?${c}`)}`
    : `${base}pages/perf.html?overlay=0${level === 'ascent' ? '&level=ascent' : ''}${extra ? `&${extra}` : ''}`;
/** game.html, from the outside: boot-stage texts with their times, and the moment the veil starts fading. */
const watchBoot = () => {
  const w = window;
  w.__rnLoad = { stages: [], playable: 0 };
  let last = '';
  new MutationObserver(() => {
    const s = document.getElementById('boot-stage')?.textContent ?? '';
    if (s && s !== last) {
      last = s;
      w.__rnLoad.stages.push({ text: s, at: performance.now() });
    }
    const v = document.getElementById('boot-veil');
    if (!w.__rnLoad.playable && v && v.style.opacity === '0') w.__rnLoad.playable = performance.now();
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
};
const launchArgs = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
const fmt = (v, d = 0) => (v === undefined || v === null || Number.isNaN(v) ? '—' : Number(v).toFixed(d));

for (let run = 1; run <= runs; run++) {
  // a fresh browser each run: a COLD load (no HTTP cache, no compiled-code cache, no GPU program cache)
  const browser = await chromium.launch({ headless: true, args: launchArgs });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  if (pageKind === 'game') await page.addInitScript(watchBoot);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'commit' });
  let res = null;
  while (Date.now() - t0 < 180000) {
    res = await page.evaluate((kind) => {
      const p = kind === 'game' ? null : window.__perf;
      const g = kind === 'game' ? window.__rnLoad : null;
      if (kind === 'game' ? !g?.playable : !p?.load?.interactiveMs) return null;
      const nav = performance.getEntriesByType('navigation')[0];
      const resources = performance.getEntriesByType('resource').map((r) => ({
        name: r.name.replace(location.origin, ''),
        type: r.initiatorType,
        start: r.startTime,
        end: r.responseEnd,
        bytes: r.transferSize || r.encodedBodySize,
        body: r.decodedBodySize,
      }));
      const navInfo = { domContentLoaded: nav?.domContentLoadedEventEnd, load: nav?.loadEventEnd, responseEnd: nav?.responseEnd };
      if (g) return { game: { ...g, levelSource: window.__rnLevelSource, levelAt: window.__rnLevelAt }, nav: navInfo, resources };
      return { load: p.load, warm: p.warm, level: p.level, gpu: p.gpu, nav: navInfo, resources };
    }, pageKind);
    if (res || errors.length) break;
    await page.waitForTimeout(100);
  }
  const { profile } = await cdp.send('Profiler.stop');
  await browser.close();
  if (!res) {
    console.error(`load: no ${pageKind === 'game' ? 'veil fade' : 'interactive mark'} within 180 s${errors.length ? ` — page errors: ${errors.join(' | ')}` : ''}`);
    process.exit(1);
  }
  writeFileSync(join(out, `load-${pageKind}-${level}-${run}.json`), JSON.stringify(res, null, 1));
  writeFileSync(join(out, `load-${pageKind}-${level}-${run}.cpuprofile`), JSON.stringify(profile));

  if (res.game) {
    const G = res.game;
    console.log(`== ${level} cold load of game.html ${run}/${runs}  ${url}`);
    const marks = [`html ${fmt(res.nav.responseEnd)}`, ...G.stages.map((s) => `"${s.text}" ${fmt(s.at)}`)];
    console.log(`marks (ms from navigation): ${marks.join(' → ')} → PLAYABLE (veil fades) ${fmt(G.playable)}`);
    console.log(`level ready at ${fmt(G.levelAt)} ms (source: ${G.levelSource ?? '?'})`);
    // stage durations: from each stage's text to the next mark
    const pts = [...G.stages.map((s) => [s.text, s.at]), ['playable', G.playable]];
    console.log(`stages: ${pts.slice(0, -1).map(([t, a], i) => `${t} ${fmt(pts[i + 1][1] - a)} ms`).join(' | ')}`);
  } else {
  const L = res.load;
  console.log(`== ${level} cold load ${run}/${runs}  [${res.gpu}]  ${url}`);
  console.log(
    `marks (ms from navigation): html ${fmt(res.nav.responseEnd)} → perf module ${fmt(L.moduleStartMs)} → game booted ${fmt(L.bootedMs)} → first frame ${fmt(L.firstFrameMs)} → INTERACTIVE ${fmt(L.interactiveMs)}`,
  );
  const build = Object.entries(L)
    .filter(([k]) => k.startsWith('build:'))
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k.slice(6)} ${fmt(v)}`);
  console.log(`level build ${fmt(L.buildLevelMs)} ms${build.length ? ` (${build.join(', ')})` : ''}; world.init ${fmt(L.worldInitMs)} ms; GPU warm-up ${fmt(L.warmMs)} ms (+${res.warm?.programs ?? '—'} programs, ${res.warm?.objects ?? '—'} objects); programs at spawn ${L.programs}`);
  console.log(`level: decor ${res.level.decor}, solids ${res.level.solids}, zones ${res.level.zones}, actors ${res.level.actors}`);
  }

  // --- network / parse: by type, and the largest / latest resources
  const R = res.resources;
  const by = {};
  for (const r of R) {
    const k = /\.(glb|gltf)$/.test(r.name) ? 'models' : /\.(png|jpe?g|webp|ktx2)$/.test(r.name) ? 'images' : /\.(js|ts|mjs|tsx)(\?|$)|\/@|node_modules/.test(r.name) ? 'scripts' : r.type;
    const e = (by[k] ??= { n: 0, bytes: 0, body: 0, end: 0 });
    e.n++;
    e.bytes += r.bytes;
    e.body += r.body;
    e.end = Math.max(e.end, r.end);
  }
  console.log(
    `network: ${R.length} requests, ${fmt(R.reduce((a, r) => a + r.bytes, 0) / 1024)} KiB transferred; ` +
      Object.entries(by)
        .map(([k, e]) => `${k} ${e.n} × ${fmt(e.bytes / 1024)} KiB (decoded ${fmt(e.body / 1024)}) done @${fmt(e.end)}`)
        .join(' | '),
  );
  for (const r of [...R].sort((a, b) => b.bytes - a.bytes).slice(0, 6)) console.log(`  ${fmt(r.bytes / 1024).padStart(6)} KiB  ${fmt(r.start).padStart(6)}–${fmt(r.end).padEnd(6)} ms  ${r.name.slice(0, 100)}`);

  // --- CPU profile: inclusive (own sources) and self (everything), nav → interactive
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const lab = (n) => {
    const f = n.callFrame;
    const file = f.url.replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '').replace(/^.*\/(src|node_modules)\//, '$1/');
    return `${f.functionName || '(anon)'} ${file}${f.url ? `:${f.lineNumber + 1}` : ''}`;
  };
  const own = (n) => /\/src\//.test(n.callFrame.url) || /\/assets\//.test(n.callFrame.url);
  const self = new Map();
  const incl = new Map();
  let total = 0;
  profile.samples.forEach((id, i) => {
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000;
    total += dt;
    const n = nodes.get(id);
    self.set(lab(n), (self.get(lab(n)) ?? 0) + dt);
    const seen = new Set();
    for (let c = id; c !== undefined; c = parent.get(c)) {
      const m = nodes.get(c);
      if (!own(m) || !m.callFrame.functionName) continue;
      const k = lab(m);
      if (seen.has(k)) continue;
      seen.add(k);
      incl.set(k, (incl.get(k) ?? 0) + dt);
    }
  });
  const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k);
  console.log(`cpu profile: ${fmt(total)} ms sampled (main thread, navigation → interactive; idle included as "(idle)")`);
  console.log('  inclusive, game sources:');
  for (const [k, v] of top(incl, 30)) console.log(`    ${fmt(v).padStart(6)} ms  ${k.slice(0, 140)}`);
  console.log('  self, everything:');
  for (const [k, v] of top(self, 16)) console.log(`    ${fmt(v).padStart(6)} ms  ${k.slice(0, 140)}`);
  if (errors.length) console.log(`page errors: ${errors.join(' | ')}`);
}

#!/usr/bin/env node
// GPU benchmark: run pages/perf.html?run=1 in Playwright's own headless Chromium with ANGLE on Metal (the real GPU, not
// SwiftShader), at 1920×1080, and write the report. Never touches the user's Chrome, never takes focus.
//
//   PERF_BASE=http://127.0.0.1:5189/ node src/perf/bench.mjs [--level journey|ascent] [--speed 9] [--out DIR]
//        [--trace] [--shot-at 0.5] [--runs 1] [--unlimited]
//
// --trace records a Chrome trace (timeline + V8 CPU samples + GC) into DIR/trace-<level>.json (open it in DevTools'
//   Performance panel for the flame chart) and prints GC pauses and the hottest functions inside frames over 33 ms.
//   Tracing costs time: use the untraced run's numbers, the traced run for attribution.
// --unlimited lifts vsync / the 60 Hz frame cap (frame time = real work, not the display interval).
import { benchUrl } from './benchUrl.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  if (i < 0) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
// --level journey|ascent (default: what --query says, else the journey); see benchUrl below for the label
const levelFlag = opt('--level', null);
const speed = opt('--speed', '9');
const out = resolve(opt('--out', join(process.env.TMPDIR || '/tmp', 'rn-perf')));
const shotAt = Number(opt('--shot-at', '25')); // seconds of play before the overlay screenshot
const runs = Number(opt('--runs', '1'));
const extra = opt('--query', '');
const foliage = opt('--foliage', '');
const trace = flag('--trace');
const heap = flag('--heap'); // V8 sampling heap profile over the run: who allocates (GC churn), incl. collected objects
const unlimited = flag('--unlimited');
const base = process.env.PERF_BASE || 'http://127.0.0.1:5189/';
// the page URL and the level it REALLY plays (from the merged query): every artifact is labelled with that level
let page0;
try {
  page0 = benchUrl({ base, speed, level: levelFlag, foliage, extra });
} catch (e) {
  console.error(`bench: ${e.message}`);
  process.exit(2);
}
const level = page0.level;
mkdirSync(out, { recursive: true });

const launchArgs = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
if (unlimited) launchArgs.push('--disable-gpu-vsync', '--disable-frame-rate-limit');

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

for (let run = 1; run <= runs; run++) {
  const tag = `${level}${foliage ? '-foliage' + foliage : ''}${runs > 1 ? '-' + run : ''}`;
  const browser = await chromium.launch({ headless: true, args: launchArgs });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => (errors.push(String(e)), console.error('page error:', e.stack ?? String(e))));
  page.on('crash', () => console.error('bench: the page crashed'));
  let closing = false;
  browser.on('disconnected', () => closing || console.error('bench: the browser disconnected'));
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
  const url = page0.url;
  if (trace)
    await browser.startTracing(page, {
      path: join(out, `trace-${level}.json`),
      categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'v8', 'v8.execute', 'disabled-by-default-v8.cpu_profiler', 'disabled-by-default-v8.gc', 'blink.user_timing', 'gpu'],
    });
  let cdp = null;
  if (heap) {
    cdp = await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
  }
  let heapOn = false;
  const navStart = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  // screenshot the overlay part-way through
  let shot = false;
  const t0 = Date.now();
  let lastLog = t0;
  for (;;) {
    const st = await page.evaluate(() => {
      const p = window.__perf;
      if (!p) return { done: false, s: 0 };
      return { done: p.done, frames: p.probe.count, spawn: p.cap.spawnAt, where: p.probe.where };
    });
    if (Date.now() - lastLog > 10000) {
      lastLog = Date.now();
      console.log(`  … ${((Date.now() - t0) / 1000).toFixed(0)} s: ${st.frames ?? 0} frames, ${st.spawn ? 'playing' : 'loading'} ${st.where ?? ''}`);
    }
    if (st.done) break;
    if (cdp && !heapOn && st.spawn) {
      heapOn = true;
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    }
    if (!shot && st.spawn && Date.now() - t0 > 4000) {
      const est = await page.evaluate(() => window.__perf.probe.count);
      if (est > 60 * shotAt) {
        await page.screenshot({ path: join(out, `overlay-${tag}.png`) });
        shot = true;
      }
    }
    if (Date.now() - t0 > 15 * 60 * 1000) throw new Error('bench: timed out');
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!shot) await page.screenshot({ path: join(out, `overlay-${tag}.png`) });
  const res = await page.evaluate(() => ({ report: window.__perf.report, load: window.__perf.load, notes: window.__perf.probe.events.filter((e) => e.kind === 'note').map((e) => `${e.t.toFixed(0)} ms #${e.frame}: ${e.detail}`), rekeys: window.__perf.rekeys, census: window.__perf.census, gpu: window.__perf.gpu, warm: window.__perf.warm, level: window.__perf.level, error: window.__perf.error, warnings: window.__perf.warnings, programKeys: window.__perf.programKeys?.(), castersSinceSpawn: window.__perf.castersSinceSpawn, keysAtSpawn: window.__perf.keysAtSpawn, allPrograms: window.__perf.probe.events.filter((e) => e.kind === 'program').map((e) => ({ frame: e.frame, t: e.t, ms: e.ms, detail: e.detail, added: e.added, net: e.net, keys: e.keys, created: e.created })), csv: window.__perf.csv(), nav: performance.getEntriesByType('navigation')[0]?.toJSON?.() }));
  if (trace) await browser.stopTracing();
  let heapTop = null;
  if (cdp && heapOn) {
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const by = new Map();
    let total = 0;
    const walk = (n) => {
      total += n.selfSize;
      if (n.selfSize) {
        const f = n.callFrame;
        const k = `${f.functionName || '(anon)'} ${f.url.replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '')}:${f.lineNumber + 1}`;
        by.set(k, (by.get(k) ?? 0) + n.selfSize);
      }
      for (const c of n.children) walk(c);
    };
    walk(profile.head);
    heapTop = { total, top: [...by].sort((a, b) => b[1] - a[1]).slice(0, 25) };
  }
  closing = true;
  await browser.close();
  if (res.error) {
    console.error(res.error);
    process.exit(1);
  }
  if (res.report?.until && !res.report.until.reached) {
    console.error(`bench: the run never entered "${res.report.until.section}"`);
    process.exitCode = 1;
  }
  const r = res.report;
  writeFileSync(join(out, `report-${tag}.json`), JSON.stringify({ url, gpu: res.gpu, load: res.load, warm: res.warm, rekeys: res.rekeys, census: res.census, programKeys: res.programKeys, keysAtSpawn: res.keysAtSpawn,
      // a SNAPSHOT diff (spawn vs the report): casters that appeared and went away in between are not in it
      shadowCastersSpawnToEnd: { note: 'shadow casters present at the report but not at spawn (a spawn-to-end snapshot: transient casters are missed)', list: res.castersSinceSpawn ?? [] }, allPrograms: res.allPrograms, level: res.level, unlimited, ...r }, null, 1));
  writeFileSync(join(out, `frames-${tag}.csv`), res.csv);
  const f = r.frames;
  const st = r.steady;
  const sy = r.systems;
  console.log(`\n== ${r.label}  [${res.gpu}]  ${unlimited ? 'uncapped' : 'vsync'}  ${fmt(r.durationS)} s, ${f.frames} frames  (wall ${fmt((Date.now() - navStart) / 1000)} s)`);
  const lv = res.level ?? {};
  if (lv.routeNotes) console.log(`route: starts at ${fmt(lv.routeStart ?? 0, 0)} m; sections: ${lv.routeNotes.join(' → ')}`);
  console.log(`load: buildLevel ${fmt(res.load.buildLevelMs, 0)} ms; module ${fmt(res.load.moduleStartMs, 0)} ms → booted ${fmt(res.load.bootedMs, 0)} ms → first frame ${fmt(res.load.firstFrameMs, 0)} ms → interactive ${fmt(res.load.interactiveMs, 0)} ms (from navigation start)`);
  console.log(`notes: ${res.notes.slice(0, 8).join(' | ')}`);
  if (res.warm) console.log(`warm-up: ${fmt(res.warm.ms, 0)} ms, +${res.warm.programs} programs (${res.warm.drawPrograms} in draws), ${res.warm.objects} objects, ${res.warm.batches} empty batches filled, ${res.warm.extras} extra scenes`);
  if (lv.stress) console.log(`synthetic foliage: +${lv.stress.added} (${Object.entries(lv.stress.byKind).map(([k, v]) => `${k} ${v}`).join(', ')})`);
  console.log(`level: ${lv.decor} decor (${Object.entries(lv.byKind ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}), ${lv.solids} solids, ${lv.zones} zones, ${lv.actors} actors`);
  console.log(`frame  mean ${fmt(f.mean)}  p95 ${fmt(f.p95)}  p99 ${fmt(f.p99)}  max ${fmt(f.max)} ms   >33 ms: ${f.over33}  >50 ms: ${f.over50}   fps ${fmt(f.fps)}`);
  console.log(`steady (after 2 s) mean ${fmt(st.mean)}  p95 ${fmt(st.p95)}  p99 ${fmt(st.p99)}  max ${fmt(st.max)}   >33: ${st.over33}  >50: ${st.over50}`);
  console.log('system      mean    p95    p99    max   (ms per frame)');
  for (const [k, v] of Object.entries(sy)) console.log(`${k.padEnd(10)} ${fmt(v.mean, 2).padStart(6)} ${fmt(v.p95, 2).padStart(6)} ${fmt(v.p99, 2).padStart(6)} ${fmt(v.max, 1).padStart(6)}`);
  console.log(`renderer: draws mean ${fmt(r.renderer.callsMean, 0)} max ${r.renderer.callsMax}  tris mean ${fmt(r.renderer.trisMeanK, 0)}k max ${fmt(r.renderer.trisMaxK, 0)}k  programs ${r.renderer.programs}  textures ${r.renderer.textures}`);
  console.log(`heap: ${fmt(r.heap.startMB)} → ${fmt(r.heap.endMB)} MB, alloc ≈ ${fmt(r.heap.allocMBps, 2)} MB/s, GC drops ${r.heap.gcDrops}`);
  // programs CREATED during the run (new by identity: each is a compile — a first sight or a new variant), and the net
  // cache growth separately (an eviction in the same frame offsets a creation). The frame events count; the render-call
  // attribution events of the same creations (which object drew each) are listed, not counted.
  const growth = r.events.filter((e) => e.kind === 'program' && e.net !== undefined && (e.added ?? 0) > 0);
  const added = r.programs?.created ?? growth.reduce((n, e) => n + e.added, 0);
  // net: the cache's size at the window's end minus just before it (eviction-only frames included), from the report
  const net = r.programs?.net;
  console.log(`programs created during the run: +${added} in ${growth.length} frame(s) (net program-cache change ${net === null || net === undefined ? 'unknown' : `${net >= 0 ? '+' : ''}${net}`})`);
  for (const e of r.events.filter((e) => e.kind === 'program').slice(0, 12)) console.log(`  #${e.frame} ${fmt(e.ms ?? 0)} ms frame: ${e.detail.slice(0, 220)}`);
  if (r.fight) console.log(`fight: ${JSON.stringify(r.fight)}`);
  if (r.until) console.log(`until "${r.until.query}": ${r.until.reached ? `REACHED the entry of ${r.until.section} (${fmt(r.until.entryAt, 0)} m) at frame #${r.until.frame}` : `NOT REACHED (${r.until.section}, entry ${fmt(r.until.entryAt, 0)} m)`}`);
  console.log(`hitches (${r.hitches.length} > 33 ms):`);
  for (const h of r.hitches.slice(0, 40))
    console.log(`  #${h.frame} ${fmt(h.ms)} ms @ ${h.where}  cpu ${fmt(h.cpu)} steps ${h.steps}  ${h.top.map(([c, v]) => `${c} ${fmt(v)}`).join(', ')}${h.events.length ? '  | ' + h.events.join(' ; ') : ''}`);
  const lf = r.longFrames.filter((l) => l.duration > 50);
  console.log(`long animation frames > 50 ms: ${lf.length}`);
  const bySrc = new Map();
  for (const l of lf) for (const s of l.scripts) bySrc.set(`${s.src} ${s.fn} (${s.invoker})`, (bySrc.get(`${s.src} ${s.fn} (${s.invoker})`) ?? 0) + s.ms);
  for (const [k, v] of [...bySrc].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${fmt(v, 0)} ms  ${k}`);
  if (res.castersSinceSpawn?.length) console.log(`shadow casters at the end but not at spawn (snapshot; transient ones missed): ${res.castersSinceSpawn.length} — ${res.castersSinceSpawn.slice(0, 12).map((c) => `${c.name} <${c.parent}> ${c.variant}`).join(' · ')}${res.castersSinceSpawn.length > 12 ? ` … (all ${res.castersSinceSpawn.length} in report-*.json: shadowCastersSpawnToEnd)` : ''}`);
  if (res.warnings?.length) for (const w of res.warnings) console.log(`warning: ${w}`);
  if (lv.far) console.log(`far ground ${lv.far.variant}: ${lv.far.fields} fields, ${lv.far.verts} vertices, ${lv.far.tris} triangles, ${(lv.far.bytes / 2 ** 20).toFixed(2)} MiB of buffers, world.init ${lv.far.buildMs.toFixed(0)} ms (${lv.far.material})`);
  if (res.census) {
    const c = res.census;
    console.log(`census at the frame with the most draw calls (${c.calls} calls in all passes; ${c.at}, camera yaw ${fmt(c.yaw, 2)}): main pass ${c.draws} draws, ${fmt(c.tris / 1e6, 2)} M triangles`);
    for (const r of c.rows.slice(0, 14)) console.log(`  ${String(r.draws).padStart(4)} draws ${fmt(r.tris / 1000).padStart(6)}k tris  ${r.owner}  — ${r.top.join(' · ')}`);
  }
  if (res.rekeys?.length) {
    console.log(`program re-keys per frame (three recomputing a material's program key: state mismatch between objects sharing it):`);
    for (const k of res.rekeys.slice(0, 10)) console.log(`  ${fmt(k.perFrame, 2).padStart(7)}  ${k.material}  ← ${k.objects}`);
  }
  if (heapTop) {
    const secs = r.durationS;
    console.log(`allocation (sampled, incl. collected): ${fmt(heapTop.total / 1048576 / secs, 1)} MB/s; top allocators (MB/s):`);
    for (const [k, v] of heapTop.top) console.log(`  ${fmt(v / 1048576 / secs, 2).padStart(6)}  ${k}`);
    writeFileSync(join(out, `heap-${tag}.json`), JSON.stringify(heapTop, null, 1));
  }
  if (errors.length) console.log('page errors:\n  ' + errors.slice(0, 10).join('\n  '));
  if (trace) {
    const { analyzeTrace } = await import('./trace.mjs');
    await analyzeTrace(join(out, `trace-${level}.json`));
  }
  console.log(`report: ${join(out, `report-${tag}.json`)}  screenshot: ${join(out, `overlay-${tag}.png`)}`);
}

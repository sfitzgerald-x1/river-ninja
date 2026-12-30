#!/usr/bin/env node
// One-command artist cost printer + clockless static download/size gate.
//
// Usage:
//   # Clockless CI / static download-size check (no browser, deterministic):
//   node src/perf/costGate.mjs --dist dist --skip-browser
//
//   # Full artist cost card (static sizes + live GPU/CPU/tris/draws/programs):
//   PERF_BASE=http://127.0.0.1:5189/ node src/perf/costGate.mjs --dist dist
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Deterministic download-size ceilings (KiB, gzipped unless noted) — excludes loading/*.mp4|webm.
// Calibrated on main 178c5d20 (~3% margin above post-swarm main); raising any limit requires Captain's explicit approval.
export const SIZE_BUDGETS_KIB = {
  runtimeGzTotal: 18_840, // 360 more for the start menu's three still pictures, of which a visitor loads one (Captain, 28 Dec); before: 18_480, 120 more for the far ground's worker, the wider autumn and the livelier archers (Captain, 27 Dec); before: 18_360, 200 more for the sounds of the dragon's circle (26 Dec); before: 18_160: 18_060, with room for the last pieces (Captain, 26 Dec); before: 16_030, spring's birds (180), summer's cicadas and birds (345), autumn's birds (130) and the garden's sounds (1_350), each fetched only near its season (Captain, 25 Dec); before: 14_080 and the new look's 1_950, which computers fetch at the start now; before: 13_500 and the three still pictures of the garden's loading screen (577 KiB, fetched by nobody without the garden);   // non-video runtime files on disk (gzipped; ~13,081 KiB on 178c5d20)
  levelJsonGz: 1_160,       // assets/level-journey-1-*.json (gzipped; ~1,094 KiB on 178c5d20)
  jsGzTotal: 2_280,         // 20 more: the watchtower's timber stair, rail and climbing ivy took the last 5 (Captain, 30 Dec); before: 2_260, the rooms, the tunnel and the coarser far ground took the last of 2_200; room for the wider autumn (Captain, 27 Dec); before: 2_135, the hills and the brooks' sources (9), with room for the maze's hunters, the drill yard and the tunnel (Captain, 26 Dec); before: 2_120 and the garden's fight in tides (4), with room for the ward at the watchtower and the village's exit (Captain, 26 Dec); before: 2_100 and the seasons' sounds (2), with a little room (Captain, 25 Dec); before: 2_080 and the bandits' ways worked out ahead (5), with a little room (Captain, 25 Dec); before: all .js bundles (gzipped; 2,010 + 70 KiB garden lazy-loaded drawing share, Captain 96bd331a)
  glbGzTotal: 1_975,        // all .glb models (gzipped; ~1,713 KiB on 178c5d20, per Captain/Characters limit)
  // public/look/** is fetched by computers at the start and by phones only on request. It has a ceiling of its own and counts in runtimeGzTotal too.
  lookTotal: 1_950,         // all of public/look (~1,871 KiB)
};

export const RENDER_BUDGETS = {
  desktopFrameP95Ms: 11.1,  // 60 fps with >= 1/3 headroom
  desktopGpuMs: 5.5,
  worldDraws: 420,
  worldTrisM: 5.0,
  totalTrisM: 6.0,
  programsAtStart: 200,
  programsCreatedInPlay: 0,
};

const DEFAULT_VIEWS = {
  start: 'at=0,0&lookYaw=0',
  cherry: 'at=-56.6,-151.8&lookYaw=0',
  kfort: 'at=28,-146&lookYaw=-1.04720',
  mden: 'at=58,241&lookYaw=0.68&skip=2',
};

function parseArgs(argv) {
  const opts = {
    dist: 'dist',
    base: process.env.PERF_BASE || '',
    views: ['start', 'cherry', 'kfort', 'mden'],
    hold: 10,
    skipBrowser: false,
    out: 'shots/cost-gate',
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--dist') opts.dist = next();
    else if (a === '--base') opts.base = next();
    else if (a === '--views') opts.views = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--hold') opts.hold = Math.max(4, Number(next()));
    else if (a === '--out') opts.out = next();
    else if (a === '--skip-browser') opts.skipBrowser = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: node src/perf/costGate.mjs [--dist dist] [--base http://127.0.0.1:5189/] [--views start,cherry,kfort,mden] [--skip-browser]');
      process.exit(0);
    } else throw new Error(`unknown flag: ${a}`);
  }
  return opts;
}

function scanDist(distDir) {
  if (!fs.existsSync(distDir)) throw new Error(`dist dir not found: ${distDir} (run \`npm run build\` first)`);
  let runtimeRaw = 0, runtimeGz = 0, jsGz = 0, glbGz = 0, levelJsonGz = 0, look = 0;
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(fp); continue; }
      const rel = path.relative(distDir, fp).replace(/\\/g, '/');
      const ext = path.extname(ent.name).toLowerCase();
      if (ext === '.mp4' || ext === '.webm') continue; // loading videos counted separately
      if (ent.name.endsWith('.glb.gz') && fs.existsSync(fp.slice(0, -3))) continue; // pre-gzipped twin of .glb
      const buf = fs.readFileSync(fp);
      const raw = buf.length;
      const gz = (ext === '.webp' || ext === '.png' || ext === '.jpg' || ext === '.bin') ? raw : zlib.gzipSync(buf, { level: 6 }).length;
      if (rel.startsWith('look/')) look += gz;
      runtimeRaw += raw;
      runtimeGz += gz;
      if (ext === '.js') jsGz += gz;
      if (ext === '.glb') glbGz += gz;
      if (/^assets\/level-journey-1-.*\.json$/.test(rel)) levelJsonGz = Math.max(levelJsonGz, gz);
    }
  }
  walk(distDir);
  return {
    runtimeRawKiB: +(runtimeRaw / 1024).toFixed(1),
    runtimeGzKiB: +(runtimeGz / 1024).toFixed(1),
    levelJsonGzKiB: +(levelJsonGz / 1024).toFixed(1),
    jsGzKiB: +(jsGz / 1024).toFixed(1),
    glbGzKiB: +(glbGz / 1024).toFixed(1),
    lookKiB: +(look / 1024).toFixed(1),
  };
}

function main() {
  const opts = parseArgs(process.argv);
  let failed = false;

  const sz = scanDist(opts.dist);
  console.log('=== 1. DOWNLOAD SIZE GATE (clockless, non-video runtime assets) ===');
  const checks = [
    ['Runtime total (gz)', sz.runtimeGzKiB, SIZE_BUDGETS_KIB.runtimeGzTotal],
    ['level-journey-1.json (gz)', sz.levelJsonGzKiB, SIZE_BUDGETS_KIB.levelJsonGz],
    ['JS bundles (gz)', sz.jsGzKiB, SIZE_BUDGETS_KIB.jsGzTotal],
    ['GLB models (gz)', sz.glbGzKiB, SIZE_BUDGETS_KIB.glbGzTotal],
    ['New look', sz.lookKiB, SIZE_BUDGETS_KIB.lookTotal],
  ];
  for (const [label, val, lim] of checks) {
    const ok = val <= lim;
    if (!ok) failed = true;
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(28)} ${String(val).padStart(8)} KiB  (limit <= ${lim} KiB)`);
  }

  if (!opts.skipBrowser && opts.base) {
    console.log('\n=== 2. ARTIST COST CARD (GPU / CPU / triangles / draw calls / programs) ===');
    console.log('| view | GPU / CPU (ms) | world draws (<=420) | world tris (<=5.0M) | total tris (<=6.0M) | progs (created) | verdict |');
    console.log('|---|---|---|---|---|---|---|');
    for (const v of opts.views) {
      const q = `${DEFAULT_VIEWS[v] ?? v}&hold=${opts.hold}&census=1`;
      const outDir = path.join(opts.out, v);
      fs.rmSync(outDir, { recursive: true, force: true });
      fs.mkdirSync(outDir, { recursive: true });
      const r = spawnSync(
        process.execPath,
        ['src/perf/bench.mjs', '--level', 'journey', '--unlimited', '--query', q, '--out', outDir],
        { env: { ...process.env, PERF_BASE: opts.base }, encoding: 'utf8', timeout: 240_000 },
      );
      if (r.status !== 0) { failed = true; console.log(`| ${v} | ERROR | - | - | - | - | FAIL |`); continue; }
      const J = JSON.parse(fs.readFileSync(path.join(outDir, 'report-journey.json'), 'utf8'));
      const s = J.systems;
      const ce = J.census;
      const nonw = ce.rows.filter((x) => /ninja|player|shogun|leader|ink drop|ink ribbon|ink stamp|scarf/i.test(x.owner));
      const wd = ce.draws - nonw.reduce((a, x) => a + x.draws, 0);
      const wtM = (ce.tris - nonw.reduce((a, x) => a + x.tris, 0)) / 1e6;
      const totM = ce.tris / 1e6;
      const gpu = (s.gpuScene?.mean ?? 0) + (s.gpuPost?.mean ?? 0);
      const cpu = s.cpu?.mean ?? 0;
      const progs = J.renderer?.programs ?? 0;
      const created = J.programs?.created ?? 0;
      const ok = wd <= RENDER_BUDGETS.worldDraws && wtM <= RENDER_BUDGETS.worldTrisM && totM <= RENDER_BUDGETS.totalTrisM && created === 0;
      if (!ok) failed = true;
      console.log(`| ${v} | ${gpu.toFixed(2)} / ${cpu.toFixed(2)} | ${wd} | ${wtM.toFixed(2)}M | ${totM.toFixed(2)}M | ${progs} (+${created}) | ${ok ? 'PASS' : 'OVER'} |`);
    }
  }
  if (failed) process.exit(1);
}

main();

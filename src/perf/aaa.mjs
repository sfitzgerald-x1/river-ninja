#!/usr/bin/env node
// Alternating A/B/A/B benchmark for `look=today` vs `look=aaa` (and per-effect `&fx=` shares).
// Reports median of N paired diffs for GPU (gpuScene + gpuPost), CPU per part, and checks Captain's budgets:
//   <= +3.5 ms GPU, <= +0.5 ms CPU, 0 new shader programs during play, 0 new textures during play.
//
// Usage:
//   PERF_BASE=http://127.0.0.1:5189/ node src/perf/aaa.mjs [--tier high] [--rounds 3] [--hold 12] \
//     [--views town,garden,palace,camp] [--fx env,pbr,grade,ssao,contact] [--out shots/aaa]
//     [--gpu-budget 3.5] [--cpu-budget 0.5] [--skip-fx]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_VIEWS = {
  spawn: 'at=0,0&lookYaw=0',
  town: 'at=-23,31&lookYaw=0',
  garden: 'at=32,81.6,842.5&lookYaw=-0.08727',
  palace: 'at=0,114,918&lookYaw=3.14159',
  camp: 'at=-56.605,-151.849&lookYaw=0',
  bamboo: 'at=-48,595&lookYaw=0.3',
  bridge: 'at=28,-146&lookYaw=-1.04720',
};
const DEFAULT_FX = ['env', 'pbr', 'grade', 'ssao', 'contact'];
const CPU_PARTS = ['cpu', 'world', 'scene', 'shadow', 'post', 'chars', 'step'];

function parseArgs(argv) {
  const opts = {
    base: process.env.PERF_BASE || 'http://127.0.0.1:5189/',
    tier: 'high',
    rounds: 3,
    hold: 12,
    views: Object.keys(DEFAULT_VIEWS),
    fx: DEFAULT_FX,
    fxView: null,
    out: 'shots/aaa',
    gpuBudget: 3.5,
    cpuBudget: 0.5,
    skipFx: false,
    level: 'journey',
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${a}`);
      return argv[++i];
    };
    if (a === '--base') opts.base = next();
    else if (a === '--tier') opts.tier = next();
    else if (a === '--rounds') opts.rounds = Math.max(1, Number(next()));
    else if (a === '--hold') opts.hold = Math.max(2, Number(next()));
    else if (a === '--views') opts.views = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--fx') opts.fx = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--fx-view') opts.fxView = next();
    else if (a === '--out') opts.out = next();
    else if (a === '--gpu-budget') opts.gpuBudget = Number(next());
    else if (a === '--cpu-budget') opts.cpuBudget = Number(next());
    else if (a === '--level') opts.level = next();
    else if (a === '--skip-fx') opts.skipFx = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: PERF_BASE=http://127.0.0.1:5189/ node src/perf/aaa.mjs [--tier high] [--rounds 3] [--hold 12] [--views town,garden,palace,camp] [--fx env,pbr,grade,ssao,contact] [--fx-view town] [--out shots/aaa] [--gpu-budget 3.5] [--cpu-budget 0.5] [--skip-fx]');
      process.exit(0);
    } else throw new Error(`unknown flag: ${a}`);
  }
  return opts;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function runBench(base, level, query, outDir) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const r = spawnSync(
    process.execPath,
    ['src/perf/bench.mjs', '--level', level, '--unlimited', '--query', query, '--out', outDir],
    { env: { ...process.env, PERF_BASE: base }, encoding: 'utf8', timeout: 240_000 },
  );
  if (r.status !== 0) {
    throw new Error(`bench failed (${r.status}) for ${query}:\n${(r.stderr || r.stdout || '').slice(-600)}`);
  }
  const repPath = path.join(outDir, `report-${level}.json`);
  const J = JSON.parse(fs.readFileSync(repPath, 'utf8'));
  const s = J.systems || {};
  const gpu = (s.gpuScene?.mean ?? 0) + (s.gpuPost?.mean ?? 0);
  const parts = {};
  for (const k of CPU_PARTS) parts[k] = s[k]?.mean ?? 0;
  const texEvents = (J.events || []).filter((e) => e.kind === 'texture').length;
  return {
    gpu,
    gpuScene: s.gpuScene?.mean ?? 0,
    gpuPost: s.gpuPost?.mean ?? 0,
    parts,
    programsCreated: J.programs?.created ?? 0,
    programsNet: J.programs?.net ?? 0,
    texEvents,
    calls: J.renderer?.callsMean ?? 0,
    trisK: J.renderer?.trisMeanK ?? 0,
    p50: J.frames?.p50 ?? 0,
    p95: J.frames?.p95 ?? 0,
  };
}

function measurePairSet(opts, label, viewQuery, fxParam) {
  const baseRuns = [];
  const candRuns = [];
  const baseQ = `${viewQuery}&hold=${opts.hold}&look=today&tier=${opts.tier}&fx=none`;
  const candQ = `${viewQuery}&hold=${opts.hold}&look=aaa&tier=${opts.tier}${fxParam ? `&fx=${fxParam}` : ''}`;
  for (let r = 1; r <= opts.rounds; r++) {
    const order = r % 2 === 1 ? ['today', 'aaa'] : ['aaa', 'today'];
    for (const side of order) {
      const q = side === 'today' ? baseQ : candQ;
      const outDir = path.join(opts.out, label, `${side}-r${r}`);
      const m = runBench(opts.base, opts.level, q, outDir);
      if (side === 'today') baseRuns.push(m);
      else candRuns.push(m);
    }
  }
  const dGpu = candRuns.map((c, i) => c.gpu - baseRuns[i].gpu);
  const dParts = {};
  for (const k of CPU_PARTS) dParts[k] = median(candRuns.map((c, i) => c.parts[k] - baseRuns[i].parts[k]));
  const maxProg = Math.max(...candRuns.map((c) => c.programsCreated));
  const maxTex = Math.max(...candRuns.map((c) => c.texEvents));
  return {
    label,
    fx: fxParam || 'all',
    rounds: opts.rounds,
    baseGpuMed: median(baseRuns.map((x) => x.gpu)),
    candGpuMed: median(candRuns.map((x) => x.gpu)),
    dGpuMed: median(dGpu),
    dGpuPairs: dGpu.map((v) => +v.toFixed(2)),
    dParts,
    baseCpuMed: median(baseRuns.map((x) => x.parts.cpu)),
    candCpuMed: median(candRuns.map((x) => x.parts.cpu)),
    programsCreatedMax: maxProg,
    texEventsMax: maxTex,
    dCallsMed: median(candRuns.map((c, i) => c.calls - baseRuns[i].calls)),
    dTrisKMed: median(candRuns.map((c, i) => c.trisK - baseRuns[i].trisK)),
  };
}

const fmt = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;

function main() {
  const opts = parseArgs(process.argv);
  fs.mkdirSync(opts.out, { recursive: true });
  const results = { tier: opts.tier, rounds: opts.rounds, budgets: { gpu: opts.gpuBudget, cpu: opts.cpuBudget }, views: [], fx: [] };
  let failed = false;

  console.log(`AAA look A/B/A/B (${opts.rounds} pairs, tier=${opts.tier}, hold=${opts.hold}s, budgets: GPU <= +${opts.gpuBudget} ms, CPU <= +${opts.cpuBudget} ms, 0 new programs/textures)\n`);
  console.log('| case | ΔGPU (med, pairs) | ΔCPU (world / scene / shadow / post) | Δdraws / ΔtrisK | progs / tex | verdict |');
  console.log('|---|---|---|---|---|---|');

  const printRow = (r, checkBudget) => {
    const okGpu = r.dGpuMed <= opts.gpuBudget;
    const okCpu = r.dParts.cpu <= opts.cpuBudget;
    const okProg = r.programsCreatedMax === 0;
    const okTex = r.texEventsMax === 0;
    const ok = okGpu && okCpu && okProg && okTex;
    if (checkBudget && !ok) failed = true;
    const reasons = [];
    if (!okGpu) reasons.push(`GPU>${opts.gpuBudget}`);
    if (!okCpu) reasons.push(`CPU>${opts.cpuBudget}`);
    if (!okProg) reasons.push(`progs+${r.programsCreatedMax}`);
    if (!okTex) reasons.push(`tex+${r.texEventsMax}`);
    const verdict = ok ? 'PASS' : `OVER (${reasons.join(', ')})`;
    console.log(
      `| ${r.label} | **${fmt(r.dGpuMed)} ms** (${r.dGpuPairs.map(fmt).join(', ')}) | **${fmt(r.dParts.cpu)} ms** (${fmt(r.dParts.world)} / ${fmt(r.dParts.scene)} / ${fmt(r.dParts.shadow)} / ${fmt(r.dParts.post)}) | ${fmt(r.dCallsMed)} / ${fmt(r.dTrisKMed)}k | ${r.programsCreatedMax} / ${r.texEventsMax} | ${verdict} |`,
    );
  };

  for (const name of opts.views) {
    const q = DEFAULT_VIEWS[name] ?? name;
    const r = measurePairSet(opts, `view-${name}`, q, '');
    results.views.push(r);
    printRow(r, true);
  }

  if (!opts.skipFx && opts.fx.length > 0) {
    const fxViewName = opts.fxView || opts.views[0];
    const fxViewQuery = DEFAULT_VIEWS[fxViewName] ?? fxViewName;
    for (const fx of opts.fx) {
      const r = measurePairSet(opts, `fx-${fx}@${fxViewName}`, fxViewQuery, fx);
      results.fx.push(r);
      printRow(r, false);
    }
  }

  const outJson = path.join(opts.out, 'aaa-summary.json');
  fs.writeFileSync(outJson, JSON.stringify(results, null, 2));
  console.log(`\nWrote ${outJson}`);
  if (failed) process.exit(1);
}

main();

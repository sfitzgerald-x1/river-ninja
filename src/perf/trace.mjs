// Analyse a Chrome trace recorded by bench.mjs --trace: GC pauses, long rAF callbacks, compile / upload work, and the
// hottest JS functions (self time from the V8 sampling profiler) overall and inside long frames.
//   node src/perf/trace.mjs $TMPDIR/rn-perf/trace-ascent.json
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

const KEEP = /^(FireAnimationFrame|MinorGC|MajorGC|Profile|ProfileChunk)$|^V8\.GC|^BlinkGC|Scavenge|MarkCompact/;

/** Stream the trace (one event per line, as Chrome writes it; uncapped runs exceed 1 GB) keeping only what we use. */
async function loadEvents(path) {
  const out = [];
  const rl = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (let line of rl) {
    const m = line.match(/"name":"([^"]*)"/);
    if (!m || !KEEP.test(m[1])) continue;
    line = line.trim().replace(/,$/, '').replace(/^\{"traceEvents":\[/, '');
    if (line.endsWith(']}')) line = line.slice(0, -2);
    try {
      out.push(JSON.parse(line));
    } catch {
      /* a partial line (metadata wrapper): skip */
    }
  }
  return out;
}

export async function analyzeTrace(path, { longMs = 33, top = 15 } = {}) {
  const evs = await loadEvents(path);
  // the renderer main thread: the one running FireAnimationFrame
  const rafs = evs.filter((e) => e.name === 'FireAnimationFrame' && e.ph === 'X');
  const tid = mode(rafs.map((e) => `${e.pid}:${e.tid}`));
  const main = evs.filter((e) => `${e.pid}:${e.tid}` === tid);
  const long = rafs.filter((e) => `${e.pid}:${e.tid}` === tid && e.dur / 1000 > longMs).map((e) => [e.ts, e.ts + e.dur]);
  console.log(`\n-- trace ${path}`);
  console.log(`rAF callbacks: ${rafs.length}, over ${longMs} ms: ${long.length}`);

  // GC
  const gcs = main.filter((e) => e.ph === 'X' && (e.name === 'MinorGC' || e.name === 'MajorGC'));
  const inLong = (ts) => long.some(([a, b]) => ts >= a && ts <= b);
  const gcSum = (k) => gcs.filter((e) => e.name === k).reduce((s, e) => s + e.dur / 1000, 0);
  const minors = gcs.filter((e) => e.name === 'MinorGC');
  const majors = gcs.filter((e) => e.name === 'MajorGC');
  console.log(`GC: ${minors.length} minor (${fmt(gcSum('MinorGC'))} ms total, max ${fmt(Math.max(0, ...minors.map((e) => e.dur / 1000)))} ms), ${majors.length} major (${fmt(gcSum('MajorGC'))} ms, max ${fmt(Math.max(0, ...majors.map((e) => e.dur / 1000)))} ms); in long frames: ${gcs.filter((e) => inLong(e.ts)).length}`);

  // the biggest single pauses, and the GC inside every long frame
  const big = [...gcs].sort((a, b) => b.dur - a.dur).slice(0, 6);
  for (const e of big) {
    const d = e.args?.data ?? e.args ?? {};
    const before = d.usedHeapSizeBefore ?? d.usedHeapSizeBefore;
    const after = d.usedHeapSizeAfter;
    console.log(`  ${e.name} ${fmt(e.dur / 1000)} ms at +${fmt((e.ts - (rafs[0]?.ts ?? e.ts)) / 1e6, 1)} s${before ? ` (${fmt(before / 1048576, 0)} → ${fmt(after / 1048576, 0)} MB)` : ''}${inLong(e.ts) ? '  ← inside a long frame' : ''}`);
  }
  // V8's own GC phase events (incremental marking steps, finalisation) on the main thread inside long frames
  const phases = new Map();
  for (const e of main) if (e.ph === 'X' && /^V8\.GC|^BlinkGC|Scavenge|MarkCompact/.test(e.name) && inLong(e.ts)) phases.set(e.name, (phases.get(e.name) ?? 0) + e.dur / 1000);
  if (phases.size) console.log(`GC phases inside long frames: ${[...phases].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${fmt(v)} ms`).join(', ')}`);
  for (const [a, b] of long) {
    const inside = gcs.filter((e) => e.ts >= a && e.ts <= b).reduce((s, e) => s + e.dur / 1000, 0);
    console.log(`  long frame at +${fmt((a - (rafs[0]?.ts ?? a)) / 1e6, 1)} s: ${fmt((b - a) / 1000)} ms rAF callback, GC inside ${fmt(inside)} ms`);
  }

  // CPU profile → self time per function
  const nodes = new Map();
  let t = 0;
  const samples = [];
  for (const e of evs) {
    if (e.name === 'Profile' && e.args?.data?.startTime != null) t = e.args.data.startTime;
    if (e.name !== 'ProfileChunk') continue;
    const d = e.args?.data;
    const cp = d?.cpuProfile;
    for (const n of cp?.nodes ?? []) nodes.set(n.id, n);
    const deltas = d?.timeDeltas ?? [];
    (cp?.samples ?? []).forEach((id, i) => {
      t += deltas[i] ?? 0;
      samples.push([t, id]);
    });
  }
  if (!samples.length) {
    console.log('no CPU samples in the trace');
    return;
  }
  samples.sort((a, b) => a[0] - b[0]);
  const parentOf = new Map();
  for (const n of nodes.values()) if (n.parent != null) parentOf.set(n.id, n.parent);
  for (const n of nodes.values()) for (const c of n.children ?? []) parentOf.set(c, n.id);
  const label = (n) => {
    const cf = n.callFrame ?? {};
    const url = (cf.url || '').replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '');
    return `${cf.functionName || '(anon)'} ${url}${url ? ':' + ((cf.lineNumber ?? 0) + 1) : ''}`;
  };
  const self = new Map();
  const via = new Map(); // self function → (first game-source caller up the stack → ms)
  const gameCaller = (id) => {
    for (let cur = parentOf.get(id); cur != null; cur = parentOf.get(cur)) {
      const n = nodes.get(cur);
      const url = n?.callFrame?.url ?? '';
      if (/\/src\//.test(url) && !/perf\/instrument/.test(url)) return label(n);
    }
    return '(no game frame)';
  };
  const selfLong = new Map();
  const fileLong = new Map();
  let li = 0;
  for (let i = 0; i < samples.length; i++) {
    const [ts, id] = samples[i];
    const dt = i + 1 < samples.length ? Math.min(samples[i + 1][0] - ts, 5000) / 1000 : 0;
    const n = nodes.get(id);
    if (!n) continue;
    const k = label(n);
    if (k.startsWith('(idle)') || k.startsWith('(program)')) continue;
    self.set(k, (self.get(k) ?? 0) + dt);
    if (!/\/src\//.test(k)) {
      const m = via.get(k) ?? new Map();
      const c = gameCaller(id);
      m.set(c, (m.get(c) ?? 0) + dt);
      via.set(k, m);
    }
    while (li < long.length && long[li][1] < ts) li++;
    if (li < long.length && ts >= long[li][0] && ts <= long[li][1]) {
      selfLong.set(k, (selfLong.get(k) ?? 0) + dt);
      // inclusive by game module (first src/ frame up the stack)
      const seen = new Set();
      for (let cur = id; cur != null; cur = parentOf.get(cur)) {
        const url = nodes.get(cur)?.callFrame?.url ?? '';
        const m = url.match(/\/src\/([^?]+)/);
        if (m && !seen.has(m[1])) {
          seen.add(m[1]);
          fileLong.set(m[1], (fileLong.get(m[1]) ?? 0) + dt);
        }
      }
    }
  }
  const print = (title, m) => {
    console.log(title);
    for (const [k, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log(`  ${fmt(v, 1).padStart(8)} ms  ${k}`);
  };
  print('hottest functions (self time, whole run):', self);
  console.log('library hot spots by the game code that called them (whole run):');
  for (const [k, v] of [...self].filter(([k]) => via.has(k)).sort((a, b) => b[1] - a[1]).slice(0, 6)) {
    const callers = [...via.get(k)].sort((a, b) => b[1] - a[1]).slice(0, 4);
    console.log(`  ${fmt(v, 0)} ms ${k.split(' ')[0]} ← ${callers.map(([c, ms]) => `${c} ${fmt(ms, 0)}`).join(' · ')}`);
  }
  print(`hottest functions inside frames > ${longMs} ms (self):`, selfLong);
  print(`game modules on the stack inside frames > ${longMs} ms (inclusive):`, fileLong);
}

function mode(arr) {
  const m = new Map();
  for (const a of arr) m.set(a, (m.get(a) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
}

if (import.meta.url === `file://${process.argv[1]}`) await analyzeTrace(process.argv[2]);

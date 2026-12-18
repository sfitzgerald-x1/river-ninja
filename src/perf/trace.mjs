// Analyse a Chrome trace recorded by bench.mjs --trace: frame intervals, GC pauses (attributed by overlap, with their
// phases per long frame), and the hottest JS functions (self time from the V8 sampling profiler) overall and inside
// long frames.
//   node src/perf/trace.mjs $TMPDIR/rn-perf/trace-ascent.json
//
// The file is streamed through a JSON event scanner that does not depend on line breaks (Chrome writes one event per
// line, but compact or pretty-printed JSON — a single 1 GB line, or events spread over many — parse the same) and
// keeps only compact records of the events used here; a truncated trace (no closing bracket, a cut-off event) is
// reported from what was read, with a warning.
import { createReadStream } from 'node:fs';

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

/** Event names the analysis uses (cheap text pre-filter before JSON.parse). */
const WANT = /"(FireAnimationFrame|MinorGC|MajorGC|Profile|ProfileChunk|V8\.GC[^"]*|BlinkGC[^"]*|[^"]*Scavenge[^"]*|[^"]*MarkCompact[^"]*)"/;
const PHASE = /^V8\.GC|^BlinkGC|Scavenge|MarkCompact/;

/**
 * Incremental scanner for the trace JSON: `{"traceEvents":[{…},…], …}` or a bare `[{…},…]`. Feed string chunks with
 * `push`; each event object whose text may match `want` is parsed and handed to `onEvent`, which returns whether it
 * used it (counted as `kept`). Objects larger than
 * `maxEventBytes` are skipped (counted). `end()` reports whether the input was complete.
 */
export class TraceScanner {
  constructor(onEvent, { want = WANT, maxEventBytes = 64 << 20 } = {}) {
    this.onEvent = onEvent;
    this.want = want;
    this.maxEventBytes = maxEventBytes;
    this.depth = 0;
    this.inString = false;
    this.escape = false;
    this.root = '';
    this.eventsDepth = -1; // depth of the array that holds the events (1 = bare array, 2 = "traceEvents")
    this.key = ''; // the last string token at depth 1 (key detection), bounded
    this.keyOpen = false;
    this.parts = null; // the event being captured (text pieces), or null
    this.partsLen = 0;
    this.oversize = false;
    this.events = 0; // events seen
    this.kept = 0; // events the consumer used (onEvent returned true)
    this.skippedLarge = 0;
    this.badJson = 0;
    this.closed = false; // the events array closed
  }

  push(chunk) {
    let start = this.parts ? 0 : -1; // capture start within this chunk
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (this.inString) {
        if (this.escape) this.escape = false;
        else if (c === 92) this.escape = true; // backslash
        else if (c === 34) {
          this.inString = false; // quote
          this.keyOpen = false;
        } else if (this.keyOpen && this.key.length < 64) this.key += chunk[i];
        continue;
      }
      if (c === 34) {
        this.inString = true;
        if (this.depth === 1 && this.root === '{' && !this.parts) {
          this.key = '';
          this.keyOpen = true;
        }
        continue;
      }
      if (c === 123 || c === 91) {
        // { or [
        if (this.depth === 0) {
          this.root = c === 123 ? '{' : '[';
          if (c === 91) this.eventsDepth = 1;
        } else if (c === 91 && this.depth === 1 && this.root === '{' && this.key === 'traceEvents' && this.eventsDepth < 0) this.eventsDepth = 2;
        else if (c === 123 && this.depth === this.eventsDepth && !this.closed) {
          this.parts = [];
          this.partsLen = 0;
          this.oversize = false;
          start = i;
        }
        this.depth++;
        continue;
      }
      if (c === 125 || c === 93) {
        // } or ]
        this.depth--;
        if (c === 125 && this.parts && this.depth === this.eventsDepth) {
          this.take(chunk, start, i + 1);
          this.finishEvent();
          start = -1;
        } else if (c === 93 && this.depth === this.eventsDepth - 1 && this.eventsDepth > 0) this.closed = true;
      }
    }
    if (this.parts && start >= 0) this.take(chunk, start, chunk.length);
  }

  take(chunk, a, b) {
    if (this.oversize) return;
    this.partsLen += b - a;
    if (this.partsLen > this.maxEventBytes) {
      this.oversize = true;
      this.parts.length = 0;
      return;
    }
    this.parts.push(chunk.slice(a, b));
  }

  finishEvent() {
    this.events++;
    const parts = this.parts;
    this.parts = null;
    if (this.oversize) {
      this.skippedLarge++;
      return;
    }
    const text = parts.length === 1 ? parts[0] : parts.join('');
    // cheap pre-filter on the raw text, only where it cannot miss: a \u escape can spell any name, so such events are
    // always parsed; the collector then decides on the DECODED name
    if (!this.want.test(text) && !text.includes('\\u')) return;
    let e;
    try {
      e = JSON.parse(text);
    } catch {
      this.badJson++;
      return;
    }
    if (this.onEvent(e)) this.kept++;
  }

  end() {
    const truncated = this.eventsDepth < 0 || !this.closed || this.depth !== 0 || this.parts !== null || this.inString;
    return { events: this.events, kept: this.kept, truncated, skippedLarge: this.skippedLarge, badJson: this.badJson, partial: this.parts !== null };
  }
}

/** Growable typed array (bounded retention for per-sample data). */
class Grow {
  constructor(T, n = 4096) {
    this.T = T;
    this.a = new T(n);
    this.n = 0;
  }
  push(v) {
    if (this.n === this.a.length) {
      const b = new this.T(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = v;
  }
}

/** Overlap (µs) of [s, e) with [a, b). */
export const overlap = (s, e, a, b) => Math.max(0, Math.min(e, b) - Math.max(s, a));

/** Collect compact records from the event stream: rAF callbacks, GC pauses + phases, CPU samples. */
export function collector({ maxPhases = 2_000_000 } = {}) {
  const rafs = new Map(); // thread → Grow(Float64) of ts, dur pairs
  const gcs = []; // { name, ts, dur, thread, before, after, type }
  const phases = []; // { name, ts, dur, thread }
  const profiles = new Map(); // `${pid}:${id}` → { thread (profiled), t, nodes: Map(id → { label, url, parent }), ids: Grow(Int32), ts: Grow(Float64) }
  let phasesDropped = 0;
  const thread = (e) => `${e.pid}:${e.tid}`;
  // a profile is keyed by process + id: its 'Profile' event sits on the PROFILED thread, its chunks on V8's sampler thread
  const profileOf = (e) => {
    const k = `${e.pid}:${e.id}`;
    let p = profiles.get(k);
    if (!p) profiles.set(k, (p = { thread: '', t: 0, nodes: new Map(), ids: new Grow(Int32Array), ts: new Grow(Float64Array) }));
    return p;
  };
  const label = (cf) => {
    const url = (cf?.url || '').replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '');
    return { label: `${cf?.functionName || '(anon)'} ${url}${url ? ':' + ((cf?.lineNumber ?? 0) + 1) : ''}`, url };
  };
  return {
    rafs,
    gcs,
    phases,
    profiles,
    get phasesDropped() {
      return phasesDropped;
    },
    onEvent(e) {
      const n = e.name;
      if (n === 'FireAnimationFrame' && e.ph === 'X') {
        let g = rafs.get(thread(e));
        if (!g) rafs.set(thread(e), (g = new Grow(Float64Array)));
        g.push(e.ts);
        g.push(e.dur ?? 0);
        return true;
      } else if ((n === 'MinorGC' || n === 'MajorGC') && e.ph === 'X') {
        const d = e.args?.data ?? e.args ?? {};
        gcs.push({ name: n, ts: e.ts, dur: e.dur ?? 0, thread: thread(e), before: d.usedHeapSizeBefore, after: d.usedHeapSizeAfter, type: d.type });
        return true;
      } else if (n === 'Profile') {
        const p = profileOf(e);
        p.thread = thread(e);
        if (e.args?.data?.startTime != null) p.t = e.args.data.startTime;
        return true;
      } else if (n === 'ProfileChunk') {
        const p = profileOf(e);
        const d = e.args?.data;
        const cp = d?.cpuProfile;
        for (const node of cp?.nodes ?? []) {
          const l = label(node.callFrame);
          p.nodes.set(node.id, { label: l.label, url: l.url, parent: node.parent ?? null });
          for (const c of node.children ?? []) {
            const ch = p.nodes.get(c);
            if (ch) ch.parent = node.id;
          }
        }
        const deltas = d?.timeDeltas ?? [];
        const samples = cp?.samples ?? [];
        for (let i = 0; i < samples.length; i++) {
          p.t += deltas[i] ?? 0;
          p.ids.push(samples[i]);
          p.ts.push(p.t);
        }
        return true;
      } else if (e.ph === 'X' && typeof n === 'string' && PHASE.test(n)) {
        if (phases.length < maxPhases) phases.push({ name: n, ts: e.ts, dur: e.dur ?? 0, thread: thread(e) });
        else phasesDropped++;
        return true;
      }
      return false;
    },
  };
}

/** Stream `path` through the scanner into a collector. */
export async function loadTrace(path) {
  const col = collector();
  const scan = new TraceScanner((e) => col.onEvent(e));
  for await (const chunk of createReadStream(path, { encoding: 'utf8', highWaterMark: 1 << 20 })) scan.push(chunk);
  return { col, info: scan.end() };
}

/** Analyse collected records (pure: unit-tested with synthetic traces). Returns the report lines' data. */
export function analyze(col, { longMs = 33, top = 15 } = {}) {
  // the renderer main thread: the one running the most rAF callbacks
  let mainThread = '';
  let most = -1;
  for (const [t, g] of col.rafs)
    if (g.n > most) {
      most = g.n;
      mainThread = t;
    }
  const raf = col.rafs.get(mainThread);
  // callbacks in timestamp order (trace files are not guaranteed chronological)
  const order = [];
  if (raf) for (let i = 0; i < raf.n; i += 2) order.push(i);
  order.sort((x, y) => raf.a[x] - raf.a[y]);
  const starts = order.map((i) => raf.a[i]);
  const durs = order.map((i) => raf.a[i + 1]);
  // frames = intervals between consecutive rAF callback starts (what the player sees); long = over longMs
  const long = [];
  for (let i = 1; i < starts.length; i++) if ((starts[i] - starts[i - 1]) / 1000 > longMs) long.push({ a: starts[i - 1], b: starts[i], cb: durs[i - 1] });
  const gcs = col.gcs.filter((g) => g.thread === mainThread);
  const phases = col.phases.filter((p) => p.thread === mainThread);
  const t0 = starts[0] ?? 0;
  // per long frame: GC (only the part overlapping the frame) and its phases
  const frames = long.map((f) => {
    let gc = 0;
    for (const g of gcs) gc += overlap(g.ts, g.ts + g.dur, f.a, f.b);
    const ph = new Map();
    for (const p of phases) {
      const o = overlap(p.ts, p.ts + p.dur, f.a, f.b);
      if (o > 0) ph.set(p.name, (ph.get(p.name) ?? 0) + o);
    }
    return { at: (f.a - t0) / 1e6, ms: (f.b - f.a) / 1000, callbackMs: f.cb / 1000, gcMs: gc / 1000, phases: [...ph].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => [k, v / 1000]) };
  });
  const sum = (name) => gcs.filter((g) => g.name === name).reduce((s, g) => s + g.dur / 1000, 0);
  const max = (name) => gcs.filter((g) => g.name === name).reduce((s, g) => Math.max(s, g.dur / 1000), 0);
  const gcInLong = frames.reduce((s, f) => s + f.gcMs, 0);
  const biggest = [...gcs].sort((x, y) => y.dur - x.dur).slice(0, 6).map((g) => {
    let inLong = 0;
    for (const f of long) inLong += overlap(g.ts, g.ts + g.dur, f.a, f.b);
    return { name: g.name, ms: g.dur / 1000, at: (g.ts - t0) / 1e6, before: g.before, after: g.after, type: g.type, inLongMs: inLong / 1000 };
  });
  // CPU samples of the main thread: self time per function, run-wide and inside long frames; game modules on the stack
  const self = new Map();
  const selfLong = new Map();
  const fileLong = new Map();
  const via = new Map();
  for (const p of col.profiles.values()) {
    if (p.thread !== mainThread) continue;
    const order = Array.from({ length: p.ids.n }, (_, i) => i).sort((x, y) => p.ts.a[x] - p.ts.a[y]);
    let li = 0;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const ts = p.ts.a[i];
      const next = k + 1 < order.length ? p.ts.a[order[k + 1]] : ts;
      const dt = Math.min(next - ts, 5000) / 1000;
      const node = p.nodes.get(p.ids.a[i]);
      if (!node || node.label.startsWith('(idle)') || node.label.startsWith('(program)')) continue;
      self.set(node.label, (self.get(node.label) ?? 0) + dt);
      if (!/(^|\/)src\//.test(node.url)) {
        let caller = '(no game frame)';
        for (let cur = node.parent; cur != null; cur = p.nodes.get(cur)?.parent ?? null) {
          const n = p.nodes.get(cur);
          if (n && /(^|\/)src\//.test(n.url) && !/perf\/instrument/.test(n.url)) {
            caller = n.label;
            break;
          }
        }
        const m = via.get(node.label) ?? new Map();
        m.set(caller, (m.get(caller) ?? 0) + dt);
        via.set(node.label, m);
      }
      while (li < long.length && long[li].b <= ts) li++;
      if (li < long.length && ts >= long[li].a && ts < long[li].b) {
        selfLong.set(node.label, (selfLong.get(node.label) ?? 0) + dt);
        const seen = new Set();
        for (let cur = p.ids.a[i]; cur != null; cur = p.nodes.get(cur)?.parent ?? null) {
          const m = (p.nodes.get(cur)?.url ?? '').match(/(?:^|\/)src\/([^?]+)/);
          if (m && !seen.has(m[1])) {
            seen.add(m[1]);
            fileLong.set(m[1], (fileLong.get(m[1]) ?? 0) + dt);
          }
        }
      }
    }
  }
  const sorted = (m) => [...m].sort((x, y) => y[1] - x[1]).slice(0, top);
  return {
    mainThread,
    callbacks: starts.length,
    longFrames: frames,
    gc: { minor: gcs.filter((g) => g.name === 'MinorGC').length, minorMs: sum('MinorGC'), minorMax: max('MinorGC'), major: gcs.filter((g) => g.name === 'MajorGC').length, majorMs: sum('MajorGC'), majorMax: max('MajorGC'), inLongMs: gcInLong, biggest },
    self: sorted(self),
    via: sorted(self)
      .filter(([k]) => via.has(k))
      .slice(0, 6)
      .map(([k, v]) => [k, v, [...via.get(k)].sort((x, y) => y[1] - x[1]).slice(0, 4)]),
    selfLong: sorted(selfLong),
    fileLong: sorted(fileLong),
    phasesDropped: col.phasesDropped,
  };
}

export async function analyzeTrace(path, opts = {}) {
  const longMs = opts.longMs ?? 33;
  const { col, info } = await loadTrace(path);
  console.log(`\n-- trace ${path}`);
  if (info.truncated) console.warn(`WARNING: the trace is TRUNCATED or not a trace file (${info.partial ? 'cut off inside an event' : 'no closing bracket'}): reporting from the ${info.events} events read`);
  if (info.skippedLarge) console.warn(`WARNING: ${info.skippedLarge} event(s) over the size bound were skipped`);
  if (info.badJson) console.warn(`WARNING: ${info.badJson} event(s) failed to parse`);
  if (!info.kept) console.warn('WARNING: no usable events (FireAnimationFrame / GC / Profile) in this trace');
  else if (!col.rafs.size) console.warn('WARNING: no FireAnimationFrame callbacks: frame and long-frame attribution is empty');
  const r = analyze(col, { longMs, top: opts.top ?? 15 });
  if (r.phasesDropped) console.warn(`WARNING: ${r.phasesDropped} GC phase events beyond the retention bound were dropped`);
  console.log(`frames (rAF intervals on ${r.mainThread || '?'}): ${r.callbacks}, over ${longMs} ms: ${r.longFrames.length}`);
  const g = r.gc;
  console.log(`GC: ${g.minor} minor (${fmt(g.minorMs)} ms, max ${fmt(g.minorMax)} ms), ${g.major} major (${fmt(g.majorMs)} ms, max ${fmt(g.majorMax)} ms); inside long frames (overlap): ${fmt(g.inLongMs)} ms`);
  for (const b of g.biggest)
    console.log(`  ${b.name} ${fmt(b.ms)} ms at +${fmt(b.at)} s${b.before ? ` (${fmt(b.before / 1048576, 0)} → ${fmt(b.after / 1048576, 0)} MB)` : ''}${b.type ? ` [${b.type}]` : ''}${b.inLongMs > 0 ? `  ← ${fmt(b.inLongMs)} ms inside long frames` : ''}`);
  for (const f of r.longFrames)
    console.log(`  long frame at +${fmt(f.at)} s: ${fmt(f.ms)} ms (rAF callback ${fmt(f.callbackMs)} ms), GC ${fmt(f.gcMs)} ms${f.phases.length ? ': ' + f.phases.map(([k, v]) => `${k} ${fmt(v)}`).join(', ') : ''}`);
  const print = (title, list) => {
    console.log(title);
    for (const [k, v] of list) console.log(`  ${fmt(v, 1).padStart(8)} ms  ${k}`);
  };
  print('hottest functions (self time, whole run):', r.self);
  console.log('library hot spots by the game code that called them (whole run):');
  for (const [k, v, callers] of r.via) console.log(`  ${fmt(v, 0)} ms ${k.split(' ')[0]} ← ${callers.map(([c, ms]) => `${c} ${fmt(ms, 0)}`).join(' · ')}`);
  print(`hottest functions inside frames > ${longMs} ms (self):`, r.selfLong);
  print(`game modules on the stack inside frames > ${longMs} ms (inclusive):`, r.fileLong);
  return { info, report: r };
}

if (import.meta.url === `file://${process.argv[1]}`) await analyzeTrace(process.argv[2]);

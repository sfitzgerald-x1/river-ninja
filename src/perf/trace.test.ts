// The trace analyser's scanner and attribution (node script src/perf/trace.mjs), on synthetic traces.
import { describe, expect, it } from 'vitest';
import { analyze, collector, overlap, TraceScanner } from './trace.mjs';

/** A small synthetic trace: rAF callbacks every 16.7 ms on the main thread with one 80 ms gap, GC around it. */
function events() {
  const ev: Record<string, unknown>[] = [{ name: 'thread_name', ph: 'M', pid: 1, tid: 2, args: { name: 'CrRendererMain' } }];
  let ts = 1_000_000;
  for (let i = 0; i < 20; i++) {
    ev.push({ name: 'FireAnimationFrame', ph: 'X', pid: 1, tid: 2, ts, dur: 3000, args: { data: { id: i } } });
    ts += i === 9 ? 80_000 : 16_700; // frame 9 → 10: an 80 ms interval
  }
  const longStart = 1_000_000 + 9 * 16_700;
  // a major GC that STARTS before the long frame (inside frame 8 → 9) and runs 30 ms into it
  ev.push({ name: 'MajorGC', ph: 'X', pid: 1, tid: 2, ts: longStart - 10_000, dur: 40_000, args: { usedHeapSizeBefore: 200 << 20, usedHeapSizeAfter: 80 << 20, type: 'finalize' } });
  ev.push({ name: 'V8.GCFinalizeMC', ph: 'X', pid: 1, tid: 2, ts: longStart - 10_000, dur: 40_000 });
  // a minor GC inside the long frame
  ev.push({ name: 'MinorGC', ph: 'X', pid: 1, tid: 2, ts: longStart + 50_000, dur: 2_000, args: {} });
  ev.push({ name: 'V8.GC_SCAVENGER', ph: 'X', pid: 1, tid: 2, ts: longStart + 50_000, dur: 2_000 });
  // another thread's GC: ignored
  ev.push({ name: 'MajorGC', ph: 'X', pid: 9, tid: 9, ts: longStart, dur: 70_000, args: {} });
  // CPU samples on the main thread: a game function inside the long frame
  ev.push({ name: 'Profile', ph: 'P', pid: 1, tid: 2, id: '0x1', args: { data: { startTime: longStart + 1000 } } });
  ev.push({
    name: 'ProfileChunk',
    ph: 'P',
    pid: 1,
    tid: 77, // V8's sampler thread: linked to the main thread's 'Profile' by pid + id
    id: '0x1',
    args: {
      data: {
        cpuProfile: {
          nodes: [
            { id: 1, callFrame: { functionName: '(root)', url: '' } },
            { id: 2, parent: 1, callFrame: { functionName: 'update', url: 'http://x/src/render/world/grove.ts', lineNumber: 9 } },
            { id: 3, parent: 2, callFrame: { functionName: 'multiplyMatrices', url: 'http://x/node_modules/three.js', lineNumber: 0 } },
          ],
          samples: [2, 3, 3, 2],
        },
        timeDeltas: [0, 1000, 1000, 1000],
      },
    },
  });
  return ev;
}

function scan(text: string, chunk = 7) {
  const col = collector();
  const s = new TraceScanner((e) => col.onEvent(e));
  for (let i = 0; i < text.length; i += chunk) s.push(text.slice(i, i + chunk));
  return { col, info: s.end() };
}

describe('trace scanner', () => {
  const ev = events();
  const kept = ev.filter((e) => e.name !== 'thread_name').length;
  it('parses compact one-line, one-event-per-line, pretty-printed and bare-array traces the same (chunked at 7 chars)', () => {
    const forms = [
      JSON.stringify({ traceEvents: ev, metadata: { x: '{"traceEvents":[' } }),
      '{"traceEvents":[\n' + ev.map((e) => JSON.stringify(e)).join(',\n') + '\n],\n"metadata":{}}',
      JSON.stringify({ displayTimeUnit: 'ns', traceEvents: ev }, null, 2),
      JSON.stringify(ev),
    ];
    for (const text of forms) {
      const { info } = scan(text);
      expect(info).toMatchObject({ events: ev.length, kept, truncated: false, badJson: 0 });
    }
  });

  it('flags a truncated trace (cut inside an event, or no closing bracket) and keeps what it read', () => {
    const text = JSON.stringify({ traceEvents: ev });
    const cut = scan(text.slice(0, Math.floor(text.length * 0.6)));
    expect(cut.info.truncated).toBe(true);
    expect(cut.info.kept).toBeGreaterThan(0);
    expect(scan(text.slice(0, text.lastIndexOf(']'))).info.truncated).toBe(true);
    expect(scan('{"not":"a trace"}').info).toMatchObject({ truncated: true, kept: 0 });
  });

  it('bounds retained data: an event over the size limit is skipped and counted', () => {
    const big = { name: 'MajorGC', ph: 'X', pid: 1, tid: 2, ts: 1, dur: 1, args: { blob: 'x'.repeat(5000) } };
    const s = new TraceScanner(() => true, { maxEventBytes: 1000 });
    s.push(JSON.stringify({ traceEvents: [big, ev[1]] }));
    expect(s.end()).toMatchObject({ events: 2, kept: 1, skippedLarge: 1, truncated: false });
  });

  it('strings containing braces and escaped quotes do not confuse the depth tracking', () => {
    const tricky = [{ name: 'MinorGC', ph: 'X', pid: 1, tid: 2, ts: 5, dur: 1, args: { s: '}]{["\\"}' } }, ev[1]];
    const { info } = scan(JSON.stringify({ traceEvents: tricky }), 3);
    expect(info).toMatchObject({ events: 2, kept: 2, truncated: false, badJson: 0 });
  });
});

describe('trace scanner: decoded names, used-record counts', () => {
  it('an event whose name is spelled with \\u escapes is still recognised (decoded name)', () => {
    const text = '{"traceEvents":[{"name":"FireAnimationFram\\u0065","ph":"X","pid":1,"tid":2,"ts":10,"dur":1},{"name":"\\u004dinorGC","ph":"X","pid":1,"tid":2,"ts":20,"dur":1}]}';
    const { col, info } = scan(text);
    expect(info).toMatchObject({ events: 2, kept: 2, truncated: false });
    expect(col.rafs.size).toBe(1);
  });
  it('an unrelated event mentioning a wanted name in its args is not counted as used', () => {
    const text = JSON.stringify({ traceEvents: [{ name: 'RunTask', ph: 'X', pid: 1, tid: 2, ts: 1, dur: 1, args: { note: 'Profile ProfileChunk MajorGC' } }] });
    const { info } = scan(text);
    expect(info).toMatchObject({ events: 1, kept: 0 });
  });
});

describe('trace attribution', () => {
  it('callbacks are ordered by timestamp, not file order (0, 80, 40 ms → two 40 ms frames)', () => {
    const ev = [0, 80_000, 40_000].map((ts) => ({ name: 'FireAnimationFrame', ph: 'X', pid: 1, tid: 2, ts, dur: 1000 }));
    const { col } = scan(JSON.stringify({ traceEvents: ev }));
    const r = analyze(col, { longMs: 33 });
    expect(r.longFrames.map((f) => f.ms)).toEqual([40, 40]);
  });

  it('long frames are rAF intervals; a GC is charged only the part overlapping each frame, phases per frame', () => {
    const { col } = scan(JSON.stringify({ traceEvents: events() }), 4096);
    const r = analyze(col, { longMs: 33 });
    expect(r.mainThread).toBe('1:2');
    expect(r.longFrames).toHaveLength(1);
    const f = r.longFrames[0];
    expect(f.ms).toBeCloseTo(80);
    // the major GC started 10 ms BEFORE the frame: 30 of its 40 ms overlap; plus the 2 ms minor GC inside
    expect(f.gcMs).toBeCloseTo(32);
    expect(f.phases).toEqual([
      ['V8.GCFinalizeMC', 30],
      ['V8.GC_SCAVENGER', 2],
    ]);
    expect(r.gc.major).toBe(1); // the other thread's GC is not counted
    expect(r.gc.biggest[0]).toMatchObject({ name: 'MajorGC', ms: 40, inLongMs: 30 });
    // CPU samples inside the long frame: self time and the game module on the stack
    expect(r.selfLong.map(([k]) => k.split(' ')[0]).sort()).toEqual(['multiplyMatrices', 'update']);
    expect(r.fileLong[0][0]).toBe('render/world/grove.ts');
  });

  it('overlap', () => {
    expect(overlap(0, 10, 5, 20)).toBe(5);
    expect(overlap(0, 10, 10, 20)).toBe(0);
    expect(overlap(12, 14, 10, 20)).toBe(2);
    expect(overlap(0, 30, 10, 20)).toBe(10);
  });
});

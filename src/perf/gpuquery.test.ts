// The probe's GPU timer queries: a disjoint discards every query in flight (finished or not), and a span closes its
// query even when the timed work throws. A mock WebGL2 context stands in for the GPU.
import { describe, expect, it } from 'vitest';
import { Probe } from './probe';

const TIME_ELAPSED = 0x88bf;
const DISJOINT = 0x8fbb;
const AVAILABLE = 0x8867;
const RESULT = 0x8866;

/** A mock context: queries become available when `finish()` says so, with `ns` nanoseconds; `disjoint` is the flag
 *  (cleared on read, as the extension does). */
function mockGl() {
  type Q = { id: number; ns: number; ready: boolean; deleted: boolean };
  let next = 0;
  let open: Q | null = null;
  const all: Q[] = [];
  const g = {
    disjoint: false,
    opens: 0,
    closes: 0,
    QUERY_RESULT_AVAILABLE: AVAILABLE,
    QUERY_RESULT: RESULT,
    getExtension: () => ({ TIME_ELAPSED_EXT: TIME_ELAPSED, GPU_DISJOINT_EXT: DISJOINT }),
    createQuery: (): Q => {
      const q = { id: next++, ns: 0, ready: false, deleted: false };
      all.push(q);
      return q;
    },
    deleteQuery: (q: Q) => void (q.deleted = true),
    beginQuery: (_t: number, q: Q) => {
      g.opens++;
      open = q;
      q.ready = false;
    },
    endQuery: () => {
      g.closes++;
      open = null;
    },
    getParameter: (p: number) => {
      if (p !== DISJOINT) return 0;
      const d = g.disjoint;
      g.disjoint = false;
      return d;
    },
    getQueryParameter: (q: Q, p: number) => (p === AVAILABLE ? q.ready : q.ns),
    finish(ns: number) {
      for (const q of all) if (!q.deleted && !q.ready && q !== open) ((q.ready = true), (q.ns = ns));
    },
    get open() {
      return open;
    },
  };
  return g;
}

describe('probe GPU queries', () => {
  it('a disjoint discards the queries still pending: they are never published once the flag clears', () => {
    const p = new Probe(64);
    const gl = mockGl();
    expect(p.attachGl(gl as unknown as WebGL2RenderingContext)).toBe(true);
    // frame 0: a span opens and closes; its result is NOT ready when the disjoint is observed
    p.gpuSpan('gpuScene', () => undefined);
    gl.disjoint = true;
    p.endFrame(16); // polls: disjoint seen, the pending query is unavailable
    // the result lands later (9 ms, garbage after the disjoint) and the flag has cleared
    gl.finish(9e6);
    p.endFrame(16);
    p.endFrame(16);
    expect(p.at('gpuScene', 0)).toBe(0); // never published
    expect(p.gpuDisjoint).toBe(1);
    // a clean frame afterwards is published
    p.gpuSpan('gpuScene', () => undefined);
    p.endFrame(16);
    gl.finish(2e6);
    p.endFrame(16);
    expect(p.at('gpuScene', 3)).toBeCloseTo(2);
  });

  it('a span closes its query when the timed work throws (and the next span can open)', () => {
    const p = new Probe(64);
    const gl = mockGl();
    p.attachGl(gl as unknown as WebGL2RenderingContext);
    expect(() => p.gpuSpan('gpuPost', () => {
      throw new Error('render failed');
    })).toThrow('render failed');
    expect(gl.opens).toBe(1);
    expect(gl.closes).toBe(1);
    expect(gl.open).toBeNull();
    p.gpuSpan('gpuScene', () => undefined);
    expect(gl.opens).toBe(2); // not blocked by a query left open
    expect(gl.closes).toBe(2);
  });
});

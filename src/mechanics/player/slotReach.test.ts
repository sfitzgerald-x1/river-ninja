// SLOT CANYON (lead request): chained wall runs across a long pit between two faces. MEASURE=1 prints the tables
// (SLOT_W selects widths, SLOT_PART: chain | kit | jump | bridge); the always-on part pins a few chains.
import { describe, expect, it } from 'vitest';
import { chainScripts, unlimitedScripts, denseBridgeSlot, denseJumpSlot, kickWindows, measureChain, missOf, screenSlot, slotRun, withKit, type SlotScript } from './slotReach';

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = !!env.MEASURE;
const WIDTHS = env.SLOT_W ? env.SLOT_W.split(',').map(Number) : [2.6, 3.0, 3.5, 4.0];
const PARTS = (env.SLOT_PART ?? 'chain,kit,jump,bridge').split(',');
const strip = (s: SlotScript) => ({ e: s.entry, k: s.kicks, a: Math.round((s.across * 180) / Math.PI), f: s.finalKick, dj: s.dj, dash: s.dash });

describe.skipIf(!MEASURE)('SLOT CANYON: the measurement (MEASURE=1)', () => {
  for (const w of WIDTHS) {
    if (PARTS.includes('chain') || PARTS.includes('kit'))
      it(`chained runs, width ${w} m`, { timeout: 7_200_000 }, () => {
        for (const entry of ['sprint', 'jump'] as const)
          for (const k of [1, 2, 3]) {
            const t0 = Date.now();
            const sc = screenSlot(w, chainScripts(k, entry));
            const row: Record<string, unknown> = { w, entry, k, scripts: sc.length, miss: missOf(sc) };
            for (const rel of [0, 1]) {
              const c = measureChain(w, rel, sc);
              row[`alone${rel}`] = { max: c.max, comfortable: c.comfortable, best: strip(c.best), runs: c.runs.map((q) => [+q.time.toFixed(2), +q.length.toFixed(2), +q.speed.toFixed(1), +q.y0.toFixed(2), +q.yMax.toFixed(2)]), maxY: c.maxY };
              if (rel === 0 && c.comfortable > 0) row.kickWindows = kickWindows(w, rel, c.best, c.comfortable).map((x) => [x.window.length ? Math.min(...x.window) : null, x.window.length ? Math.max(...x.window) : null, x.window.length]);
              if (PARTS.includes('kit')) {
                const top = sc.map((f) => ({ f, p: Math.max(...f.res.traj.map((q) => (q.y >= rel - 2.15 ? q.z : 0)), 0) })).sort((a, b) => b.p - a.p).slice(0, 6).map((x) => x.f.s);
                const ck = measureChain(w, rel, screenSlot(w, withKit(top)), 6);
                row[`kit${rel}`] = { max: ck.max, comfortable: ck.comfortable, best: strip(ck.best) };
              }
            }
            row.seconds = Math.round((Date.now() - t0) / 1000);
            console.info(`SLOT ${JSON.stringify(row)}`);
          }
        for (const entry of ['sprint', 'jump'] as const) {
          const sc = screenSlot(w, unlimitedScripts(entry));
          const row: Record<string, unknown> = { w, entry, k: 'unlimited' };
          for (const rel of [0, 1]) {
            const c = measureChain(w, rel, sc);
            row[`alone${rel}`] = { max: c.max, comfortable: c.comfortable, best: strip(c.best), runs: c.runs.length, maxY: c.maxY };
          }
          console.info(`SLOT ${JSON.stringify(row)}`);
        }
      });
    if (PARTS.includes('jump'))
      it(`the jump kit alone in the slot, width ${w} m (dense)`, { timeout: 7_200_000 }, () => {
        const t0 = Date.now();
        console.info(`SLOTJUMP ${JSON.stringify({ w, ...denseJumpSlot(w, [0, 1]), seconds: Math.round((Date.now() - t0) / 1000) })}`);
      });
    if (PARTS.includes('bridge'))
      it(`one-wall bridge + the full kit in the slot, width ${w} m (dense)`, { timeout: 7_200_000 }, () => {
        const t0 = Date.now();
        const b = denseBridgeSlot(w, [0, 1]);
        const cells = Object.fromEntries(Object.entries(b.cells).map(([k, c]) => [k, { max: c.max, best: strip(c.best) }]));
        console.info(`SLOTBRIDGE ${JSON.stringify({ w, scripts: b.scripts, cells, seconds: Math.round((Date.now() - t0) / 1000) })}`);
      });
  }
});

describe('SLOT CANYON: chained runs (always on)', () => {
  it('3.0 m slot, sprint entry, two exchanges at 0.45 s: three runs, each 12.5 m/s, never above the 4.5 m lift cap, no wedge', () => {
    const res = slotRun(3.0, Infinity, 0, { entry: 'sprint', kicks: [0.45, 0.45], across: Math.PI / 4, finalKick: null, dj: null, dash: null }, { record: true });
    expect(res.runs.length).toBe(3);
    for (const q of res.runs) expect(q.speed).toBeGreaterThan(12);
    expect(res.maxY).toBeLessThanOrEqual(4.5 + 0.01);
    expect(res.embedded).toBe(0);
    expect(res.stuckRun).toBeLessThan(10);
    expect(res.fell).toBe(true);
  });
});

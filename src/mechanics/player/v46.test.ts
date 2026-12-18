// v4.11: the fire check's cost (review of v4.10: 7.09 ms median for one phaseEnd with 30 live patches overlapping
// water — the 5 cm grid per patch, per candidate, per height). Now: a distance broad phase, the grid over footprint ∩
// patch box on a WORLD-aligned lattice whose water answers are memoised for the whole search (shared by every patch,
// candidate and height), the dry-overlap answer memoised per plan position and patch, the first dry point exits.
import { describe, expect, it } from 'vitest';
import type { Level, River, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { createCombatKit } from '../combat/kit';
import { fireField } from '../shared/fire';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const at = (z: number, x = 0): Vec3 => ({ x, y: 0.001, z });
const channel = (lo: number, hi: number, depth = 0.25): River => ({ points: [{ x: -5, y: (lo + hi) / 2 }, { x: 5, y: (lo + hi) / 2 }], widths: [hi - lo, hi - lo], surfaceY: [depth, depth], flow: 0 });

/** The reviewer's cost fixture: a channel z 5.25–6.7, `n` patches of radius 2.4 at z 6.9 (their wet overlap is graded). */
function fixture(n: number) {
  const r = rig(at(0), { combat: createCombatKit().combat, settle: 2, level: (l: Level) => { flatLevel([])(l); l.rivers = [channel(5.25, 6.7)]; } } as never);
  const c: SimContext = r.sim.context(inp({}), 1 / 60);
  for (let i = 0; i < n; i++)
    expect(fireField(r.sim.physics).ignite(c, { ownerId: 910 + i, faction: 'enemy', pos: at(6.9, (i - 14.5) * 0.002), radius: 2.4, duration: 30, hitKind: 'enemyFire' } as never)).not.toBeNull();
  const m = r.p.body as unknown as { phaseEnd: (d: { x: number; z: number }, ph: unknown, ctx: SimContext) => Vec3 | null; fireGridSamples: number };
  const ph = r.sim.physics;
  return { r, m, ph, run: () => m.phaseEnd({ x: 0, z: 1 }, ph, c) };
}

describe('v4.11: the fire check is cheap without weakening the rule', () => {
  it('the cost fixture (30 wet overlapping patches): the end is unchanged (z 6), the grid samples and water queries are pinned', () => {
    const f = fixture(30);
    let calls = 0;
    const orig = f.ph.waterAt;
    f.ph.waterAt = function (...a: Parameters<typeof orig>) {
      calls++;
      return orig.apply(this, a);
    };
    f.m.fireGridSamples = 0;
    const end = f.run();
    f.ph.waterAt = orig;
    expect(end!.z).toBeCloseTo(6, 8);
    // (pinned: one search — the v4.10 grid took 22,680 lattice samples and > 60,000 water queries here)
    expect(f.m.fireGridSamples).toBe(EXPECTED_SAMPLES);
    expect(calls).toBeLessThanOrEqual(EXPECTED_CALLS);
  });
  it.skipIf(!MEASURE)('MEASURE: median phaseEnd cost with 0 and 30 patches', () => {
    for (const n of [0, 30]) {
      const f = fixture(n);
      for (let i = 0; i < 75; i++) f.run();
      const ts: number[] = [];
      for (let i = 0; i < 121; i++) {
        const t = performance.now();
        f.run();
        ts.push(performance.now() - t);
      }
      ts.sort((a, b) => a - b);
      console.log('PHASE_COST', JSON.stringify({ patches: n, medianMs: ts[60], p90Ms: ts[108] }));
      if (n === 30) expect(ts[60]).toBeLessThanOrEqual(1);
    }
  });
});
/** (measured: the footprint's 27 × 28 lattice once — 756 samples; 790 water queries including the named points) */
const EXPECTED_SAMPLES = 756;
const EXPECTED_CALLS = 790;

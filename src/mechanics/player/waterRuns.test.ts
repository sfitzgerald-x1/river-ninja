// M-WATER on the real level: the A2 river just below the falls (five points, both banks), the pond ↔ river seam, and
// the seam's positive controls, sprinted with the real player. The MOTOR's part is asserted (no footing loss, stop,
// airborne tick at a join within tolerance, missed entry, drift or timeout); the LEVEL's part (a boundary-water return,
// a bank) is reported. Seed 1 always; 2, 3, 7, 42 under MEASURE. A NEGATIVE control proves the harness can fail.
import { describe, expect, it } from 'vitest';
import type { Level, River, Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { buildAscent } from '../../world/ascent';
import { thawLevel } from '../shared/testing/frozenLevel';
import { ASCENT_POND_SEAM } from './fixtures/ascentPondSeam';
import { LOCAL } from './motor';
import { rig } from './testkit';
import { a2SeamControls, a2Trials, MOTOR_FAILURES, waterTrial, type WaterTrialResult } from './waterRuns';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
/** Trials the world blocks on purpose (none today): a 'noEntry' there is not a motor failure. Name them one by one. */
const WORLD_BLOCKED = new Set<string>();

const motorFailures = (res: WaterTrialResult[]) =>
  res
    .filter((r) => (MOTOR_FAILURES.includes(r.end) && !(r.end === 'noEntry' && WORLD_BLOCKED.has(r.name))) || r.airAtJoin > 0)
    .map((r) => `${r.name}: ${r.end}${r.airAtJoin ? ` (+${r.airAtJoin} airborne at a join)` : ''} ${r.detail}`);
const show = (seed: number, res: WaterTrialResult[]) =>
  console.log(`WATER seed ${seed}\n` + res.map((r) => `  ${r.end.padEnd(10)} ${r.name} ${r.detail}${r.joins.length ? ` joins ${r.joins.map((j) => `${j.from}→${j.to} ${j.dy >= 0 ? '+' : ''}${j.dy.toFixed(3)}${j.skimmedThrough ? '' : ' (air)'}`).join(', ')}` : ''}`).join('\n'));

function level(seed: number) {
  const L = buildAscent(seed);
  L.spawns.enemies = [];
  return L;
}
/** The seam controls' level: a FROZEN crop of main's ascent (seed 1) around the A2 pond ↔ raised-river seam, with the
 *  user's +0.140 / +0.109 m upward joins (W-TESTS: a pinned behaviour never stands on the live level — the seam head
 *  makes the river meet the pond flush, leaving no upward join for the controls). Water bit-identical to the live
 *  level along both controls' lines (1 cm) and over the crop (18,972 samples). */
function seamLevel() {
  const L = thawLevel(ASCENT_POND_SEAM);
  L.spawns.enemies = [];
  return L;
}
function check(seed: number) {
  const L = level(seed);
  const res = [...a2Trials(), ...(seed === 1 ? a2SeamControls() : [])].map((t) => waterTrial(L, t));
  show(seed, res);
  expect(motorFailures(res)).toEqual([]);
}

describe('M-WATER on the ascent (A2): no footing loss / stop the motor causes', () => {
  it('seed 1', () => check(1), 60_000);
  for (const seed of [2, 3, 7, 42]) it.skipIf(!MEASURE)(`seed ${seed} (MEASURE)`, () => check(seed), 120_000);
});

describe('the seam positive controls (seed 1, frozen crop): a real upward join, run through without a break', () => {
  // (the game steps at a fixed 60 Hz; at 30 Hz the first water a control touches can already be the raised river)
  for (const hz of [60])
    it(`at ${hz} Hz: each control crosses pond → raised river with a skim on both sides of the join`, () => {
      const L = seamLevel();
      const all: WaterTrialResult[] = [];
      for (const t of a2SeamControls()) {
        const r = waterTrial(L, t, { hz });
        all.push(r);
        const up = r.joins.find((j) => j.dy > 0.05);
        expect(up, `${t.name}: ${r.end} ${r.detail} joins ${JSON.stringify(r.joins)}`).toBeDefined();
        expect(up!.dy).toBeLessThanOrEqual(0.15);
        expect(up!.skimmedThrough, t.name).toBe(true);
        expect(r.airAtJoin, t.name).toBe(0);
        expect(MOTOR_FAILURES.includes(r.end), `${t.name}: ${r.end} ${r.detail}`).toBe(false);
      }
      show(1, all);
    }, 60_000);
});

describe('NEGATIVE control: the harness can fail', () => {
  it('with the join allowance forced to 0 (test-only), the seam controls (frozen crop) are reported as motor failures', () => {
    const L = seamLevel();
    const keep = LOCAL.waterRunStep;
    try {
      (LOCAL as { waterRunStep: number }).waterRunStep = 0;
      const res = a2SeamControls().map((t) => waterTrial(L, t));
      show(1, res);
      expect(motorFailures(res).length).toBe(res.length);
    } finally {
      (LOCAL as { waterRunStep: number }).waterRunStep = keep;
    }
  }, 60_000);
});

/** Run `f` with the join allowance forced to `tol` (test-only), restoring it after. */
function withJoinStep<T>(tol: number, f: () => T): T {
  const keep = LOCAL.waterRunStep;
  try {
    (LOCAL as { waterRunStep: number }).waterRunStep = tol;
    return f();
  } finally {
    (LOCAL as { waterRunStep: number }).waterRunStep = keep;
  }
}
const band = (z0: number, z1: number, s = 0): River => ({ points: [{ x: -40, y: (z0 + z1) / 2 }, { x: 40, y: (z0 + z1) / 2 }], widths: [z1 - z0, z1 - z0], surfaceY: [s, s], flow: 0 });
/** A synthetic water fixture (a bank at y 0.3 for z < 0), built through the test rig's base level. */
function fixture(o: { pool: River[]; h: (x: number, z: number) => number; solids?: Solid[]; zones?: Zone[] }): Level {
  const r = rig({ x: 0, y: 0.3, z: -6 }, {
    level: (l) => {
      l.solids = o.solids ?? [];
      l.zones = o.zones ?? [];
      l.checkpoints = [];
      l.rivers = o.pool;
      l.terrain = terrainFromFn(-40, -40, 0.25, 321, 481, o.h);
      l.bounds = box3(-80, -50, -50, 80, 80, 80);
      l.forts = [];
      l.spawns.enemies = [];
      l.decor = [];
    },
  });
  return r.sim.physics.level;
}
const failed = (r: WaterTrialResult) => MOTOR_FAILURES.includes(r.end) || r.airAtJoin > 0;

describe('the harness records an airborne loss at a join the moment it happens (review: it must not be erased later)', () => {
  it('the seam controls (frozen crop) with their targets extended to z −50 and the join allowance at 0: both reported (2 / 2)', () => {
    const L = seamLevel();
    const res = withJoinStep(0, () => a2SeamControls().map((t) => waterTrial(L, { ...t, to: { ...t.to, z: -50 } })));
    show(1, res);
    expect(res.filter(failed).length).toBe(2);
  }, 60_000);
  it('a low roof (underside 1.75 m) over a +0.12 m join with a shallow bed: the lost run is reported, not a clean bank', () => {
    const L = fixture({
      pool: [band(-0.5, 6), band(6, 35, 0.12)],
      h: (_x, z) => (z < 0 ? 0.3 : z >= 5 ? Math.min(0.3, -0.22 + Math.max(0, z - 9) * 0.25) : -2),
      solids: [{ id: 99, box: box3(-3, 1.75, 5, 3, 3, 8), material: 'stone' } as Solid],
    });
    const r = waterTrial(L, { name: 'low roof', start: { x: 0, z: -6 }, from: { x: 0, z: 0 }, to: { x: 0, z: 22 } });
    expect(failed(r), `${r.end} air ${r.airAtJoin} ${r.detail}`).toBe(true);
  });
  it('the same join without the roof: clean (the control)', () => {
    const L = fixture({ pool: [band(-0.5, 6), band(6, 35, 0.12)], h: (_x, z) => (z < 0 ? 0.3 : z >= 5 ? Math.min(0.3, -0.22 + Math.max(0, z - 9) * 0.25) : -2) });
    const r = waterTrial(L, { name: 'no roof', start: { x: 0, z: -6 }, from: { x: 0, z: 0 }, to: { x: 0, z: 22 } });
    expect(failed(r), `${r.end} air ${r.airAtJoin} ${r.detail}`).toBe(false);
  });
  it('an airborne loss at a join followed by a delayed boundary-zone return: still reported', () => {
    const L = fixture({ pool: [band(-0.5, 6), band(6, 60, 0.12)], h: (_x, z) => (z < 0 ? 0.3 : -2), zones: [{ id: 1, kind: 'deepWater', box: box3(-5, -2, 7, 5, 2, 10) } as Zone] });
    const r = withJoinStep(0, () => waterTrial(L, { name: 'zone after a join', start: { x: 0, z: -6 }, from: { x: 0, z: 0 }, to: { x: 0, z: 12 } }));
    expect(failed(r), `${r.end} air ${r.airAtJoin} ${r.detail}`).toBe(true);
  });
});

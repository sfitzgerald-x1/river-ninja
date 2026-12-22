// THE KING's PLANNER WARM, RIVER-NEAR (Perf's diff, the lead's ruling 165e28db): the warm lists the river segments that can
// reach its disc, each cell narrows that list to its own sample box, and waterAtNear tests only those. The ruling's three
// conditions: (1) the warmed grids are bit-equal with and without the narrowing at every step of the warm-up (the same
// samples on the same steps) on his real fort; (3) the bound: a segment left out provably cannot reach any sample —
// pinned with samples just inside and just outside it; (2) his fights: the 60 + 60 hashes (outside this file). The warm
// runs only while he is DORMANT: the comparisons hold the player at the journey's spawn (his real fort on it), where he
// warms from step 0.
// THE DOMAIN: river points within ± RIVER_DOMAIN (1e5 m) of the origin — far outside any level. There the float error of
// a segment's projection is below 1e-9 m against the 1 cm margin, so a segment left out provably cannot reach a sample; a
// level with a river point beyond it takes the full query (riverSegmentsNear answers null), as main does.
// NO ALLOCATION ADDED: both buffers are sized once (two entries per river segment) on the first warm and never grow.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import * as A from '../../world/ascent';
import { RIVER_DOMAIN, RIVER_NEAR, riverSegmentsBuffer, riverSegmentsNear, narrowSegments, waterAtNear } from './common';
import { GroundPlanner } from './groundPath';
import { BANDIT_AI, H, R } from './bandit';
import { isKing } from './king';
import { flatLevel } from './testkit';

type Store = { y: Float32Array; off: Uint8Array; state: Uint8Array; top: Uint8Array; eKnown: Uint8Array; eOk: Uint8Array };
const storeOf = (p: unknown): Store | null => (p ? ((p as { store: Store }).store ?? null) : null);
function hashStore(s: Store | null): string {
  if (!s) return '-';
  let h = 2166136261 >>> 0;
  const mix = (b: Uint8Array) => {
    for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619) >>> 0;
  };
  mix(new Uint8Array(s.y.buffer, s.y.byteOffset, s.y.byteLength));
  mix(s.off);
  mix(s.state);
  mix(s.top);
  mix(s.eKnown);
  mix(s.eOk);
  return h.toString(16);
}

/** The journey (his real fort on it), the player held at its spawn: the King dormant and WARMING his grids from step 0.
 *  `each(step, king)` after every step. */
function journeyWarm(seed: number, steps: number, each: (i: number, k: { planner: unknown; henchPlanner: unknown }) => void): void {
  const L = (A.buildJourney as (s: number) => Level)(seed);
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as { health: { invuln: number } };
  components.spawnEnemies(sim, L);
  const k = sim.actors.find(isKing) as unknown as { planner: unknown; henchPlanner: unknown };
  for (let i = 0; i < steps; i++) {
    player.health.invuln = 5;
    sim.step(emptyInput(), FIXED_DT);
    each(i, k);
  }
}

describe("the King's planner warm with river-near: the same warmed grids on every step", () => {
  for (const seed of [1, 2, 3])
    it(`the journey seed ${seed} (his real fort), the player at the spawn: both grids hashed every step for 40 s while he warms — identical with and without the narrowing`, { timeout: 600_000 }, () => {
      const run = (on: boolean) => {
        RIVER_NEAR.on = on;
        const rows: string[] = [];
        try {
          journeyWarm(seed, 2400, (_i, k) => rows.push(`${hashStore(storeOf(k.planner))}/${hashStore(storeOf(k.henchPlanner))}`));
        } finally {
          RIVER_NEAR.on = true;
        }
        return rows;
      };
      const off = run(false);
      const on = run(true);
      const changes = on.map((r, i) => (i > 0 && r !== on[i - 1] ? i : -1)).filter((i) => i >= 0);
      console.log(`[warm river] journey seed ${seed}: ${on.length} steps compared; the grids change on ${changes.length} steps (first ${changes[0]}, last ${changes.at(-1)})`);
      expect(changes.length).toBeGreaterThan(30); // he really warmed
      for (let i = 0; i < on.length; i++) if (on[i] !== off[i]) expect(on[i], `step ${i}`).toBe(off[i]);
    });
});

describe('the near bound: a segment left out cannot reach any sample of the box', () => {
  // a river through a fort's approach: one straight segment along z = 0 from x = -50 to 50, 6 m wide (half 3 m + 1 cm)
  const level = (): Level => {
    const lv = flatLevel();
    lv.bounds = box3(-100, -30, -100, 100, 60, 100);
    lv.terrain = terrainFromFn(-100, -100, 2, 101, 101, () => 0);
    (lv as unknown as { rivers: unknown[] }).rivers = [{ points: [{ x: -50, y: 0 }, { x: 50, y: 0 }], widths: [6, 6], surfaceY: [0.5, 0.5], flow: 0 }];
    return lv;
  };
  it('the segment is listed for a box whose edge is just inside its reach (3.01 m) and left out just outside; every sample in the box answers as with every segment', () => {
    const phys = new PhysicsWorld(level());
    const reach = 3 + 0.01;
    const buf = riverSegmentsBuffer(phys);
    for (const [edge, listed] of [
      [reach - 0.001, true],
      [reach + 0.001, false],
    ] as const) {
      // a 1.42 m cell box whose near edge is `edge` m from the river's centre line
      expect(riverSegmentsNear(phys, -0.71, edge, 0.71, edge + 1.42, buf)).toBe(buf);
      expect(buf.n > 0, `edge ${edge}`).toBe(listed);
      const cell = narrowSegments(phys, buf, -0.71, edge, 0.71, edge + 1.42, riverSegmentsBuffer(phys));
      // every sample of the box (a 0.05 m lattice), with the list and without: the same answer
      for (let x = -0.71; x <= 0.71 + 1e-9; x += 0.05)
        for (let z = edge; z <= edge + 1.42 + 1e-9; z += 0.05) {
          const a = waterAtNear(phys, x, z, cell);
          const b = waterAtNear(phys, x, z);
          expect(a === null ? null : a.surfaceY, `(${x.toFixed(2)}, ${z.toFixed(3)})`).toBe(b === null ? null : b.surfaceY);
        }
    }
    // and the water itself: a point just inside the river's half-width (2.999 m) is wet with the narrowed list as with
    // every segment; between the half-width and the reach (3.005 m) dry in both (the 1 cm is the broad phase's margin)
    const near = riverSegmentsNear(phys, -1, 2.99, 1, 3.02, riverSegmentsBuffer(phys))!;
    expect(waterAtNear(phys, 0, 2.999, near)?.surfaceY).toBe(waterAtNear(phys, 0, 2.999)?.surfaceY);
    expect(waterAtNear(phys, 0, 2.999, near)).not.toBeNull();
    expect(waterAtNear(phys, 0, 3.005, near)).toBeNull();
    expect(waterAtNear(phys, 0, 3.005)).toBeNull();
  });
});

describe('the narrowing adds no allocation, and keeps to its domain', () => {
  it("the journey seed 1, 2,400 steps of his warm: both of his planners' river buffers are allocated once, on their first warm, and never replaced or grown", { timeout: 300_000 }, () => {
    type Bufs = { nearBuf: { segs: Int32Array } | null; cellBuf: { segs: Int32Array } | null };
    const seen = new Map<string, { near: Int32Array; cell: Int32Array; len: number }>();
    let checks = 0;
    journeyWarm(1, 2400, (_i, k) => {
      for (const [name, p] of [['his', k.planner as Bufs | null], ['henchmen', k.henchPlanner as Bufs | null]] as const) {
        if (!p || !p.nearBuf || !p.cellBuf) continue;
        const s = seen.get(name);
        if (!s) seen.set(name, { near: p.nearBuf.segs, cell: p.cellBuf.segs, len: p.nearBuf.segs.length });
        else {
          expect(p.nearBuf.segs).toBe(s.near);
          expect(p.cellBuf.segs).toBe(s.cell);
          expect(p.nearBuf.segs.length).toBe(s.len);
          expect(p.cellBuf.segs.length).toBe(s.len);
          checks++;
        }
      }
    });
    console.log(`[warm river] buffers: ${[...seen].map(([k, v]) => `${k} ${v.len} entries`).join(', ')}; ${checks} step checks, never replaced or grown`);
    expect(seen.size).toBe(2);
  });

  it("the reviewer's river at absurd coordinates ((1e17, 0) → (5, 0), 2 m wide) takes the full query and answers as main does", () => {
    const lv = flatLevel();
    lv.bounds = box3(-100, -30, -100, 100, 60, 100);
    lv.terrain = terrainFromFn(-100, -100, 2, 101, 101, () => 0);
    (lv as unknown as { rivers: unknown[] }).rivers = [{ points: [{ x: 1e17, y: 0 }, { x: 5, y: 0 }], widths: [2, 2], surfaceY: [2, 2], flow: 0 }];
    const phys = new PhysicsWorld(lv);
    expect(RIVER_DOMAIN).toBe(1e5);
    // outside the domain: no list (the full query runs)
    expect(riverSegmentsNear(phys, -1, -1, 1, 1, riverSegmentsBuffer(phys))).toBeNull();
    // and his planner's warm on that level answers (0, 0) as the full query does (main's answer, float rounding and all)
    const full = waterAtNear(phys, 0, 0);
    const pl = new GroundPlanner(phys, R, H, BANDIT_AI.maxDrop);
    pl.warm({ x: 0, y: 0, z: 0 }, 6, 1e9);
    const cell = pl.cell(0, 0);
    RIVER_NEAR.on = false;
    try {
      const pl0 = new GroundPlanner(new PhysicsWorld(lv), R, H, BANDIT_AI.maxDrop);
      pl0.warm({ x: 0, y: 0, z: 0 }, 6, 1e9);
      const c0 = pl0.cell(0, 0);
      console.log(`[warm river] absurd river: full query at (0, 0) ${full ? `wet, surface ${full.surfaceY}` : 'dry'}; cell (0, 0) ok ${cell.ok} y ${cell.y} (narrowing off: ok ${c0.ok} y ${c0.y})`);
      expect({ ok: cell.ok, y: cell.y, x: cell.x, z: cell.z }).toEqual({ ok: c0.ok, y: c0.y, x: c0.x, z: c0.z });
    } finally {
      RIVER_NEAR.on = true;
    }
  });
});

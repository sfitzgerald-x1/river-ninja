// THE KING's PLANNER WARM, RIVER-NEAR (Perf's diff, the lead's ruling 165e28db): the warm lists the river segments that can
// reach its disc, each cell narrows that list to its own sample box, and waterAtNear tests only those. The ruling's three
// conditions: (1) the warmed grids are bit-equal with and without the narrowing, the same number of cells sampled on every
// call of the warm-up; (3) the bound: a segment left out provably cannot reach any sample — pinned with samples just inside
// and just outside it; (2) his fights: the 60 + 60 hashes (outside this file).
// HOW (1) IS DRIVEN: the two planners are built and warmed directly, as BanditKing.warmGrids does it (same constructor
// arguments, same post, radius and budget, his grid first and the henchmen's from the call his completes on), over his real
// fort in the journey. No sim runs in those rows. Each cell is written once, in a fixed scan order, so equal counts on every call and equal
// finished grids mean equal grids after every call: the grids are hashed once, at the end.
// THE WIRING (last row): in a running sim over the bench copy of his fort, BanditKing.update warms both planners with the
// river buffers while he is DORMANT, over many steps, and then stops.
// NOT PROVEN HERE: what other queries
// add to the grids during or after it (passage bits, cells outside the disc, a gate's cells sampled afresh).
// THE DOMAIN: river points within ± RIVER_DOMAIN (1e5 m) of the origin — far outside any level. There the float error of
// a segment's projection is below 1e-9 m against the 1 cm margin, so a segment left out provably cannot reach a sample; a
// level with a river point beyond it takes the full query (riverSegmentsNear answers null), as main does.
// NO ALLOCATION ADDED: both buffers are sized once (two entries per river segment) on the first warm and never grow
// (checked on every call of seed 1's narrowed warm).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import * as A from '../../world/ascent';
import { stubShuriken } from '../shared/testing/stubs';
import { BANDIT_KING } from '../shared/tuning';
import { RIVER_DOMAIN, RIVER_NEAR, riverSegmentsBuffer, riverSegmentsNear, narrowSegments, waterAtNear } from './common';
import { fortBenchLevel } from './fortBench';
import { GRID, GroundPlanner } from './groundPath';
import { BANDIT_AI, H, R } from './bandit';
import { KING_AI, KING_H, KING_R, makeBanditKing } from './king';
import { setup } from './kingkit';
import { flatLevel } from './testkit';

type Store = { y: Float32Array; off: Uint8Array; state: Uint8Array; top: Uint8Array; eKnown: Uint8Array; eOk: Uint8Array; index(i: number, j: number): number };
type Bufs = { nearBuf: { segs: Int32Array; n: number } | null; cellBuf: { segs: Int32Array; n: number } | null };
type KingWarm = { warmed: boolean; planner: GroundPlanner | null; henchPlanner: GroundPlanner | null };
const storeOf = (p: GroundPlanner): Store => (p as unknown as { store: Store }).store;
const bufsOf = (p: GroundPlanner): Bufs => p as unknown as Bufs;
function hashStore(s: Store): string {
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

const kingPlanner = (phys: PhysicsWorld) => new GroundPlanner(phys, KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth);
const henchPlanner = (phys: PhysicsWorld) => new GroundPlanner(phys, R, H, BANDIT_AI.maxDrop);

/** The King's post in the level: the real King made from his spawn (never updated). */
function kingPost(L: Level): Vec3 {
  const spawns = L.spawns.enemies.filter((e) => e.boss === 'banditKing');
  expect(spawns.length).toBe(1);
  return makeBanditKing(spawns[0], L, { shuriken: stubShuriken }).debugInfo().post;
}

/** The grid indices of the cells his warm covers round `post`. */
function warmDisc(post: Vec3): [number, number][] {
  const n = Math.ceil(KING_AI.warmRadius / GRID.cell);
  const ci = Math.round(post.x / GRID.cell);
  const cj = Math.round(post.z / GRID.cell);
  const out: [number, number][] = [];
  for (let di = -n; di <= n; di++) for (let dj = -n; dj <= n; dj++) if (di * di + dj * dj <= n * n) out.push([ci + di, cj + dj]);
  return out;
}

/** Both grids warmed to completion over their own PhysicsWorld (planners of one PhysicsWorld share their grids), in the
 *  order of BanditKing.warmGrids. `each` runs after every call pair. */
function warmBoth(L: Level, post: Vec3, on: boolean, each?: (king: GroundPlanner, hench: GroundPlanner) => void) {
  const phys = new PhysicsWorld(L);
  const king = kingPlanner(phys);
  const hench = henchPlanner(phys);
  // a planner needs at most ⌈cells / budget⌉ calls, and one more when the budget ends exactly on its last cell
  const limit = 2 * (Math.ceil(warmDisc(post).length / KING_AI.warmBudget) + 1);
  const sampled: { king: number; hench: number }[] = [];
  let done = false;
  const was = RIVER_NEAR.on;
  RIVER_NEAR.on = on;
  try {
    while (!done && sampled.length < limit) {
      const a = king.warm(post, KING_AI.warmRadius, KING_AI.warmBudget);
      const b = a && hench.warm(post, KING_AI.warmRadius, KING_AI.warmBudget);
      done = a && b;
      sampled.push({ king: king.stats().sampled, hench: hench.stats().sampled });
      each?.(king, hench);
    }
  } finally {
    RIVER_NEAR.on = was;
  }
  expect(done, `both grids warmed within ${limit} calls (narrowing ${on ? 'on' : 'off'})`).toBe(true);
  return { phys, king, hench, sampled };
}

describe("the King's planner warm with river-near: the same warmed grids, call by call", () => {
  for (const seed of [1, 2, 3])
    it(`the journey seed ${seed} (his real fort): both grids warmed to completion — the same cells sampled on every call and identical grids with and without the narrowing${seed === 1 ? '; the river buffers are allocated once and never replaced or grown' : ''}`, { timeout: 120_000 }, () => {
      const L = (A.buildJourney as (s: number) => Level)(seed);
      const post = kingPost(L);
      const seen = new Map<string, { near: Int32Array; cell: Int32Array; checks: number }>();
      const checkBuffers = (king: GroundPlanner, hench: GroundPlanner) => {
        for (const [name, p] of [['king', king], ['hench', hench]] as const) {
          const { nearBuf, cellBuf } = bufsOf(p);
          if (!nearBuf || !cellBuf) continue; // (the henchmen's, before their first warm)
          const s = seen.get(name);
          if (!s) seen.set(name, { near: nearBuf.segs, cell: cellBuf.segs, checks: 0 });
          else {
            // (a typed array's length is fixed: the same array is the same capacity)
            expect(nearBuf.segs === s.near && cellBuf.segs === s.cell, `${name}: the same two buffers`).toBe(true);
            s.checks++;
          }
        }
      };
      const off = warmBoth(L, post, false);
      const on = warmBoth(L, post, true, seed === 1 ? checkBuffers : undefined);

      // the same cells on the same calls, each planner by itself
      expect(on.sampled.map((r) => r.king)).toEqual(off.sampled.map((r) => r.king));
      expect(on.sampled.map((r) => r.hench)).toEqual(off.sampled.map((r) => r.hench));

      const disc = warmDisc(post);
      const capacity = riverSegmentsBuffer(on.phys).segs.length;
      const hashes: string[] = [];
      for (const which of ['king', 'hench'] as const) {
        for (const [run, w] of [['off', off], ['on', on]] as const) {
          const st = storeOf(w[which]);
          // the whole disc was sampled, nothing else, and each cell once (`sampled` counts writes)
          const inside = disc.map(([i, j]) => st.index(i, j)).filter((n) => n >= 0);
          expect(inside.length, `${which} ${run}: the disc lies on the terrain`).toBe(disc.length);
          expect(inside.every((n) => st.state[n] !== 0), `${which} ${run}: every cell of the disc sampled`).toBe(true);
          expect(st.state.reduce((k, v) => k + (v !== 0 ? 1 : 0), 0), `${which} ${run}: no cell outside it`).toBe(disc.length);
          expect(w[which].stats().sampled, `${which} ${run}: each cell written once`).toBe(disc.length);
        }
        const calls = on.sampled.filter((r, i) => r[which] !== (i ? on.sampled[i - 1][which] : 0)).length;
        expect(calls, `${which}: warmed over many calls`).toBeGreaterThan(30);
        // the narrowing was off in one run, and in the other listed some of the level's segments and left some out
        expect(bufsOf(off[which]).nearBuf).toBeNull();
        const near = bufsOf(on[which]).nearBuf!;
        expect(near.n).toBeGreaterThan(0);
        expect(near.n).toBeLessThan(capacity);
        const a = hashStore(storeOf(on[which]));
        expect(a).toMatch(/^[0-9a-f]+$/);
        expect(a, `${which}: the finished grid`).toBe(hashStore(storeOf(off[which])));
        hashes.push(`${which} ${a} (${calls} calls, ${near.n / 2} of ${capacity / 2} river segments)`);
      }
      if (seed === 1)
        for (const which of ['king', 'hench'] as const) {
          const s = seen.get(which)!;
          expect(s.checks, `${which}: buffer checks`).toBeGreaterThan(30);
          expect([s.near.length, s.cell.length]).toEqual([capacity, capacity]);
        }
      console.log(`[warm river] journey seed ${seed}: ${disc.length} cells a grid; ${hashes.join('; ')}`);
    });

  it("a cell only its 0.7 m offset fits, that offset in deep water: no way with the narrowing as without it (the cell's box reaches every offset)", () => {
    // a wall leaves the King's body only the +0.7 m offset of cell (0, 0); the river's edge lies at x = 0.65, so its
    // segment reaches that offset (2 m deep: no way for him) and none nearer the cell's centre
    const level = (wet: boolean): Level => {
      const lv = flatLevel([{ id: 1, box: box3(-6, -1, -20, -0.1, 12, 20), material: 'stone' }]);
      if (wet) lv.rivers = [{ points: [{ x: 10.65, y: -30 }, { x: 10.65, y: 30 }], widths: [20, 20], surfaceY: [2, 2], flow: 0 }];
      return lv;
    };
    const warmed = (wet: boolean, on: boolean) => {
      const p = kingPlanner(new PhysicsWorld(level(wet)));
      const was = RIVER_NEAR.on;
      RIVER_NEAR.on = on;
      try {
        expect(p.warm({ x: 0, y: 0, z: 0 }, 6, 1e9)).toBe(true);
      } finally {
        RIVER_NEAR.on = was;
      }
      return { cell: p.cell(0, 0), hash: hashStore(storeOf(p)) };
    };
    const dry = warmed(false, true).cell;
    expect({ ok: dry.ok, x: dry.x }).toEqual({ ok: true, x: 0.7 }); // the fixture: the body stands at that offset when dry
    const off = warmed(true, false);
    const on = warmed(true, true);
    expect(off.cell.ok).toBe(false);
    expect(on.cell.ok).toBe(false);
    expect(on.hash).toBe(off.hash);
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

describe('the narrowing keeps to its domain', () => {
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

describe('the wiring: the running King warms his grids while he waits', () => {
  it('the bench fort, the player at the level spawn: he stays dormant, both planners warm over many steps with their river buffers, then nothing more is sampled', { timeout: 120_000 }, () => {
    const was = RIVER_NEAR.on;
    RIVER_NEAR.on = true;
    try {
      const lv = fortBenchLevel();
      const w = setup(lv.spawns.enemies, lv.spawns.player, lv);
      const king = w.king();
      const k = king as unknown as KingWarm;
      let steps = 0;
      while (!k.warmed && steps < 1200) {
        w.step();
        steps++;
      }
      expect(k.warmed, `warmed within ${steps} steps`).toBe(true);
      expect(king.currentState()).toBe('dormant');
      expect(steps).toBeGreaterThan(30);
      const sampled = [k.planner, k.henchPlanner].map((p) => {
        expect(p).not.toBeNull();
        expect(bufsOf(p!).nearBuf).not.toBeNull();
        expect(bufsOf(p!).cellBuf).not.toBeNull();
        return p!.stats().sampled;
      });
      for (const n of sampled) expect(n).toBeGreaterThan(1000);
      for (let i = 0; i < 60; i++) w.step();
      expect(king.currentState()).toBe('dormant');
      expect([k.planner!.stats().sampled, k.henchPlanner!.stats().sampled]).toEqual(sampled);
    } finally {
      RIVER_NEAR.on = was;
    }
  });
});

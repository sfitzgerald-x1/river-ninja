// THE KING's PLANNER WARM, RIVER-NEAR (Perf's diff, the lead's ruling 165e28db): the warm lists the river segments that can
// reach its disc, each cell narrows that list to its own sample box, and waterAtNear tests only those. The ruling's three
// conditions: (1) the warmed grids are bit-equal with and without the narrowing at every step of the warm-up (the same
// samples on the same steps) on his real fort; (3) the bound: a segment left out provably cannot reach any sample —
// pinned with samples just inside and just outside it; (2) his fights: the 60 + 60 hashes (outside this file).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { fight } from './bots';
import { RIVER_NEAR, riverSegmentsNear, narrowSegments, waterAtNear, type RiverSegments } from './common';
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

describe("the King's planner warm with river-near: the same warmed grids on every step", () => {
  for (const seed of [1, 2, 3])
    it(`his real fort, seed ${seed}: both grids hashed every step for 40 s — identical with and without the narrowing`, { timeout: 600_000 }, () => {
      const run = (on: boolean) => {
        RIVER_NEAR.on = on;
        const rows: string[] = [];
        try {
          fight('decent', seed, {
            camp: 'fort',
            maxTime: 40,
            audit: false,
            onStep: (w) => {
              const k = w.sim.actors.find(isKing) as unknown as { planner: unknown; henchPlanner: unknown } | undefined;
              rows.push(k ? `${hashStore(storeOf(k.planner))}/${hashStore(storeOf(k.henchPlanner))}` : '-');
            },
          });
        } finally {
          RIVER_NEAR.on = true;
        }
        return rows;
      };
      const off = run(false);
      const on = run(true);
      const changes = on.map((r, i) => (i > 0 && r !== on[i - 1] ? i : -1)).filter((i) => i >= 0);
      console.log(`[warm river] seed ${seed}: ${on.length} steps compared; the grids change on ${changes.length} steps (first ${changes[0]}, last ${changes.at(-1)})`);
      expect(on.length).toBe(off.length);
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
    const buf: RiverSegments = { segs: [], n: 0 };
    for (const [edge, listed] of [
      [reach - 0.001, true],
      [reach + 0.001, false],
    ] as const) {
      // a 1.42 m cell box whose near edge is `edge` m from the river's centre line
      riverSegmentsNear(phys, -0.71, edge, 0.71, edge + 1.42, buf);
      expect(buf.n > 0, `edge ${edge}`).toBe(listed);
      const cell = narrowSegments(phys, buf, -0.71, edge, 0.71, edge + 1.42, { segs: [], n: 0 });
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
    const near = riverSegmentsNear(phys, -1, 2.99, 1, 3.02, { segs: [], n: 0 });
    expect(waterAtNear(phys, 0, 2.999, near)?.surfaceY).toBe(waterAtNear(phys, 0, 2.999)?.surfaceY);
    expect(waterAtNear(phys, 0, 2.999, near)).not.toBeNull();
    expect(waterAtNear(phys, 0, 3.005, near)).toBeNull();
    expect(waterAtNear(phys, 0, 3.005)).toBeNull();
  });
});

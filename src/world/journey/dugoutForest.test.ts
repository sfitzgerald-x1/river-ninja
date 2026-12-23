// THE DUGOUT BEHIND D5, THE FOREST's PART (the user: "The entrance should be thickly covered in bamboo to hide it"): its gap and its bay are open
// snow, before the gap the thicket is as thick as anywhere, no trail leads there, and the hunt ends at the rock's face. All of it on `DUGOUT.on`.
// THE GROUND is World Terrain's. This test cuts the bay into a copy of the finished ground itself, so that it holds with his cut and without it.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney } from '../ascent/journey';
import { DUGOUT } from '../dugoutOn';
import { FOREST_HUNT, huntBoundsOf, huntReach, inPolygon } from './forestHunt';
import { FOREST_DESIGN } from './forestHunt.design';

const T = 900_000;
/** gap and bay: x, z, radius, written out again */
const OPEN = [[-50, 648, 3], [-53, 648, 3.4], [-58, 648, 6.5], [-63, 648, 6.5], [-69, 648, 3.6]];
/** nobody stands and nobody hides here */
const KEEP = { x0: -72, x1: -40, z0: 641, z1: 655 };
const inKeep = (x: number, z: number) => x >= KEEP.x0 && x <= KEEP.x1 && z >= KEEP.z0 && z <= KEEP.z1;

function switched<R>(on: boolean, f: () => R): R {
  const was = DUGOUT.on;
  DUGOUT.on = on;
  try {
    return f();
  } finally {
    DUGOUT.on = was;
  }
}
/** the same level with the bay (x -70 ... -54, z 642 ... 654) and the gap (to x -46, z 646 ... 650) as low as the ground before the gap */
function cut(L: Level): Level {
  const t = { ...L.terrain, heights: [...L.terrain.heights] };
  const y = new Heightfield(L.terrain).height(-43, 653);
  for (let r = 0; r < t.rows; r++)
    for (let c = 0; c < t.cols; c++) {
      const [x, z] = [t.originX + c * t.cellSize, t.originZ + r * t.cellSize];
      if ((x >= -70 && x <= -54 && z >= 642 && z <= 654) || (x > -54 && x <= -44 && z >= 646 && z <= 650)) t.heights[r * t.cols + c] = y;
    }
  return { ...L, terrain: t };
}

describe('the dugout behind D5: the forest leaves its gap and its bay open and hides the way there', () => {
  it('the design: five discs more with it on, D5 3 m wide instead of 4, and nothing else', () => {
    const [on, off] = [true, false].map((s) => switched(s, () => ({ nodes: FOREST_DESIGN.nodes, opens: FOREST_DESIGN.opens, trails: FOREST_DESIGN.trails })));
    expect(on.opens.filter((q) => !off.opens.includes(q)).map((q) => [q.x, q.z, q.r])).toEqual(OPEN);
    expect(off.opens.every((q) => on.opens.includes(q))).toBe(true);
    const radius = (list: typeof on) => list.nodes.filter((n) => n.id === 'D5').map((n) => [n.x, n.z, n.r]);
    expect([radius(on), radius(off)], 'D5: one place, two sizes').toEqual([[[-37, 650, 3]], [[-37, 650, 4]]]);
    const others = (list: typeof on) => list.nodes.map((n) => (n.id === 'D5' ? n.id : n));
    expect([others(on), on.trails]).toEqual([others(off), off.trails]);
  });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the bay is no hunting ground, its floor is open, and before the gap the growth is thick`, () => {
      const L = switched(true, () => buildJourney(seed));
      const C = cut(L);
      const has = (s: boolean, x: number, z: number) => switched(s, () => huntReach(C)).has(x, z);
      // (without the edge the hunt would run into the bay: that is what it is for)
      expect(has(false, -58, 648), 'a body walks into the bay').toBe(true);
      expect(has(true, -58, 648), 'and has left the hunt there').toBe(false);
      expect(has(true, -43, 653), 'the ground before the gap still belongs to it').toBe(true);
      const bounds = switched(true, () => huntBoundsOf(huntReach(C)));
      for (const [x, z] of [[-55, 648], [-58, 648], [-63, 644], [-63, 652], [-69, 648]]) expect(inPolygon(bounds, x, z), `the hunt's outline at (${x}, ${z})`).toBe(false);
      // nobody in the way, and no trail
      const hunt = L.hunts!.find((h) => h.id === FOREST_HUNT.id)!;
      expect(L.spawns.enemies.filter((e) => e.ambush?.hunt === hunt.id && inKeep(e.pos.x, e.pos.z)).map((e) => e.id), 'hunters').toEqual([]);
      expect(L.zones.filter((q) => q.tag === 'hunter-hide' && q.box.max.x > KEEP.x0 && q.box.min.x < KEEP.x1 && q.box.max.z > KEEP.z0 && q.box.min.z < KEEP.z1).map((q) => q.id), 'hides').toEqual([]);
      // (D5's own clearing ends at x -40, 3 m from its middle; its trail comes from the east)
      expect((L.paths ?? []).filter((p) => hunt.trails.includes(p.id) && p.points.some((q) => q.x < -41 && inKeep(q.x, q.z))).map((p) => p.id), 'trails').toEqual([]);
      // the curtain's ground, x -47.5 ... -40, z 643 ... 655, lies off every trail: more than its half width (2.5 m) from its line
      const lines = (L.paths ?? []).filter((p) => hunt.trails.includes(p.id)).map((p) => p.points);
      const toLine = (x: number, z: number) =>
        Math.min(...lines.flatMap((ps) => ps.slice(1).map((b, i) => {
          const a = ps[i];
          const [dx, dz] = [b.x - a.x, b.z - a.z];
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
          return Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
        })));
      let least = Infinity;
      for (let x = -47.5; x <= -40; x += 0.5) for (let z = 643; z <= 655; z += 0.5) least = Math.min(least, toLine(x, z));
      expect(least, 'the curtain, m from the nearest trail').toBeGreaterThan(2.5);
      const world = new PhysicsWorld(L);
      const depth = (x: number, z: number) => denseDepth({ level: L, physics: world }, { x, y: world.terrain.height(x, z), z });
      // at the dead end he turns round free of the growth: a circle of 2.5 m round its middle, where a body is 0.4 m wide
      const turning = Array.from({ length: 16 }, (_, k) => depth(-37 + 2.9 * Math.cos((k * Math.PI) / 8), 650 + 2.9 * Math.sin((k * Math.PI) / 8)));
      expect(Math.max(...turning, depth(-37, 650)), 'growth in the dead end').toBe(0);
      // the gap itself, x -54 ... -48, z 646 ... 650, slows him nowhere
      let inGap = 0;
      for (let x = -54; x <= -48; x += 0.5) for (let z = 646; z <= 650; z += 0.5) inGap = Math.max(inGap, depth(x, z));
      expect(inGap, 'growth in the gap').toBe(0);
      const thick = [644, 646, 648, 650, 652].map((z) => ({ z, d: Math.max(...[-47, -46, -45, -44, -43].map((x) => depth(x, z))) }));
      console.log(`DUGOUT seed ${seed}: the curtain ${least.toFixed(2)} m from the nearest trail; the deepest growth before the gap, by row: ${thick.map((q) => `z ${q.z} ${q.d.toFixed(1)} m`).join(', ')}`);
      expect(thick.filter((q) => q.d < 2.5).map((q) => `z ${q.z}: ${q.d.toFixed(2)} m`), 'no gap in the curtain').toEqual([]);
    }, T);
});

// I-1 (iv), THE WEST WING: S3's stair tower, K6's storehouse alleys and the NW yard, S4's stairwell with G6, the west gap — the
// ladder, no slot / chimney, K6's two squads never both in sight of one floor cell (the enemies coder's rule), the main way walked
// end to end by the real player with every gate open, and a walk back to his court from the outward landings of its walls.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { longForm } from '../mode';
import { asBuilt } from './lift.testkit';
import { mainWay, WEST_WAY } from './palace';
import { WEST } from './westWing';
import { barrierTop, ladder, palaceSolids, slots } from './stage.testkit';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const SQ510: [number, number][] = [[-52, 882], [-52, 890], [-53, 897]];
// (511 re-posted in the north alley with the second snake: proposed to the enemies coder)
const SQ511: [number, number][] = [[-48, 916.8], [-42, 916.8], [-37.5, 916.8]];

function walk(L: Level, route: [number, number][], seed: number, what: string): { ok: boolean; at: string } {
  const sim = new Sim(L);
  const [x0, z0] = route[0];
  const p = createPlayer({ spawn: { x: x0, y: sim.physics.groundHeight(x0, z0, sim.physics.terrainHeight(x0, z0) + 8).y, z: z0 }, yaw: 0 });
  sim.add(p);
  for (let t = 0; t < 20; t++) sim.step(emptyInput(), FIXED_DT);
  const r = driveRoute(sim, p, route.map(([x, z]) => ({ x, z })), { legTimeout: 25 });
  const at = `(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`;
  console.log(`WEST WING seed ${seed} ${what}: ${r.legs}/${route.length - 1} legs, failure ${r.failure ?? 'none'}, at ${at}`);
  return { ok: !r.failure, at };
}

describe('the west wing (I-1 (iv))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = asBuilt(() => buildJourney(seed));
      const { mine } = palaceSolids(L);
      const W = WEST;
      // (A) THE LADDER: K6 (with the NW yard) and S4's stairwell — every barrier ≥ 8.2 m over the court's highest standable top
      const k6 = ladder(L, { x0: W.k6.x0, z0: W.k6.z0, x1: W.k6.x1, z1: 932 }, { x0: -60, z0: 864, x1: -21, z1: 936 });
      const k7 = ladder(L, { x0: W.s4.x0 + 0.8, z0: W.s4.z0 + 0.6, x1: W.s4.x1, z1: W.s4.z1 - 0.6 }, { x0: -34, z0: 902, x1: -21, z1: 936 });
      console.log(`WEST WING seed ${seed}: K6 highest ${k6.highest.toFixed(2)} (${k6.topTag}), ${k6.barriers} barriers; S4 highest ${k7.highest.toFixed(2)} (${k7.topTag}), ${k7.barriers} barriers`);
      expect(k6.low).toEqual([]);
      // (the terrace is ground, not a solid: every west-wing barrier stands ≥ 8.2 m over it, and over his court's walls, 81)
      const wingBarriers = mine.filter((q) => ['court-wall', 'granary', 'stair-tower', 'gatehouse'].includes(q.tag ?? '') && q.box.min.z > 870 && q.box.max.x < -21);
      expect(wingBarriers.filter((q) => barrierTop(L, q) < 81 + 8.2 - 1e-6).map((q) => `#${q.id} ${q.tag} ${q.box.max.y}`)).toEqual([]);
      expect(k7.low).toEqual([]);
      // (D) no slot, no chimney among the west wing's pieces and what stands by them
      const wing = mine.filter((s) => s.box.min.z > 864 && s.box.max.x < -21);
      const near = L.solids.filter((s) => s.box.max.x > -62 && s.box.min.x < -18 && s.box.max.z > 860 && s.box.min.z < 938);
      expect(slots(L, wing, near)).toEqual([]);
      // K6: NO FLOOR CELL SEES BOTH SQUADS (a 510 post and a 511 post each within 16 m with a clear line from the eye)
      const ph = new PhysicsWorld(L);
      const both: string[] = [];
      for (let x = W.k6.x0 + 0.25; x < W.k6.x1; x += 0.5)
        for (let z = W.k6.z0 + 0.25; z < W.k6.z1; z += 0.5) {
          const g = ph.groundHeight(x, z, 80).y;
          if (Math.abs(g - 72.5) > 0.6) continue; // (inside a granary or a wall: not floor)
          const eye = { x, y: g + 1.6, z };
          const sees = (posts: [number, number][]) => posts.some(([px, pz]) => Math.hypot(px - x, pz - z) <= 16 && ph.lineOfSight(eye, { x: px, y: 72.5 + 1.2, z: pz }));
          if (sees(SQ510) && sees(SQ511)) both.push(`(${x}, ${z})`);
        }
      console.log(`WEST WING seed ${seed}: K6 cells seeing both squads ${both.length}${both.length ? ': ' + both.slice(0, 12).join(' ') : ''}`);
      expect(both).toEqual([]);
      // THE MAIN WAY, the real player, every gate open: the sanmon → his door's approach (the drill yard, the hall, the lane, the garden,
      // the bridge, S3, K6, G6, S4, the west gap); its length
      const way = [[28, 789] as [number, number], ...mainWay(L), ...WEST_WAY];
      let len = 0;
      for (let i = 1; i < way.length; i++) len += Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]);
      console.log(`WEST WING seed ${seed}: the main way from the sanmon ${len.toFixed(0)} m`);
      expect(walk(L, way, seed, 'the main way').ok).toBe(true);
      // THE OUTWARD LANDINGS OF HIS COURT's WALLS (the lead's rule (5)): west — now S4's stairwell floor; south — the garden's floor
      expect(walk(L, [[-30, 912], [-30, 917], [-30, 919.5], [-30, 923.5], [-29, 926], [-25, 926], [-25, 923.5], [-25, 919.5], [-25, 912], [-21.5, 910.5], [-20, 910.5], [-8, 911]], seed, 'back from the west landing').ok).toBe(true);
      expect(walk(L, [[0, 903], [-10, 860], ...WEST_WAY.slice(1)], seed, 'back from the south landing').ok).toBe(true);
    });
});

// WATER IS SMOOTH TO RUN ON (the user, 18:09; the lead's rule): what core's `waterAt` gives a runner — no kerb outside a
// declared fall, nothing hidden just under the surface, banks a runner can leave and enter — on five seeds.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../core/physics';
import { buildAscentPreview } from './relief';
import { ascent1ADraft } from './relief.draft';
import { boundaryZoneProblems, shallowEdgeProblems, validateWater, waterEdgeProblems, waterRunProblems, withFalls } from './water';

const SEEDS = [1, 2, 3, 7, 42];
const count = (ps: string[], re: RegExp) => {
  const m = ps.find((p) => re.test(p))?.match(/in (\d+) 4 m cell|: (\d+) bar|: (\d+) ambiguous/);
  return m ? Number(m[1] ?? m[2] ?? m[3]) : 0;
};

describe('water a runner meets', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: no kerb, nothing hidden, banks a runner can use (known residuals named)`, () => {
      const p = buildAscentPreview(ascent1ADraft(), seed, { trees: false });
      const W = new PhysicsWorld(p.level);
      const falls = withFalls(p.level).falls ?? [];
      expect(validateWater(p.level, falls)).toEqual([]);
      const ps = waterRunProblems(p.level, (x, z) => W.waterAt(x, z), (x, z) => W.terrain.height(x, z), falls);
      for (const s of ps) console.log(`WATERRUN seed ${seed}: ${s.slice(0, 400)}`);
      // no ambiguous bank lip anywhere (the pond's shore is a ramp, the river's banks ramps or drops)
      expect(count(ps, /ambiguous/)).toBe(0);
      // RESIDUALS (named, a ratchet — they may only shrink): the A1 wading reach's 2.6 m riffle runs on a curved course
      // (core's waterAt takes the nearest segment: on the inside of a bend a 9° slope flips by slope × half-width × sin
      // turn) — it needs a straight course or a declared cascade in the river's points (the structures coder's); the
      // pond's wading shelves meeting deeper water at the inflow mouth and before the spill read as shallow bars
      expect(count(ps, /kerb/), 'kerb cells').toBeLessThanOrEqual(3);
      expect(count(ps, /bar\(s\)/), 'bars').toBeLessThanOrEqual(4);
      // no solid standing up out of runnable water (or within 1 m of it) — but stepping stones (crossings)
      expect(ps.filter((s) => /standing up out of/.test(s))).toEqual([]);
      // every deepWater zone is a BOUNDARY (tagged, ≥ 0.5 m above the surface, bank to bank); playable water has none
      const zs = p.level.zones.filter((z) => z.kind === 'deepWater');
      for (const z of zs) console.log(`WATERZONE seed ${seed}: zone ${z.id} ${z.tag} top ${z.box.max.y.toFixed(2)}`);
      expect(zs.every((z) => z.tag === 'closed-gorge'), 'only the culvert behind the gate (beyond the playable edge)').toBe(true);
      expect(boundaryZoneProblems(p.level, (x, z) => W.waterAt(x, z))).toEqual([]);
      // no water standing above its own bank; the edges deeper than 0.3 m reported
      const edge = waterEdgeProblems(p.level, falls);
      console.log(`WATEREDGE seed ${seed}: ${edge.walls.length} wall vertices, ${edge.deepEdges} edge vertices deeper than 0.3 m`);
      expect(edge.walls.filter(Boolean)).toEqual([]);
      // and the water a runner steps into off a low bank ≤ 0.3 m deep within 1 m of its line (outside the plunge pools):
      // the level does not lean on the motor's deep-entry allowance
      expect(shallowEdgeProblems(p.level, falls)).toEqual([]);
    }, 600_000);
});

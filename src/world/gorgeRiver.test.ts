// THE GORGE's WATER AND THE LOWER RIVER ARE ONE STREAM (`gorgeRiver.ts`); seed 1, or 1–12 with `JOURNEY_LONG=1`:
//  - one record from the waterfall's foot to the old fall's brink, level through the gorge and never rising downstream;
//  - NO DRY FLOOR: every point of the gorge's floor under the water's height has water over it, rim to rim;
//  - NO NEW WATER: anywhere else, water stands over the ground only where it did with the two records;
//  - it is down to the lower river's own width by `GORGE_RIVER.narrow`.
import { describe, expect, it } from 'vitest';
import type { River } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { GORGE_RIVER } from './gorgeRiver';
import { longForm } from './journey/mode';
import { gorgeEast, VALLEY_GORGE } from './valleyGorge';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];

describe("the gorge's water and the lower river", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 600_000 }, () => {
      const L = buildJourney(seed);
      const r = L.rivers.filter((q) => q.points.some((p) => p.y > 650 && p.y < 750 && p.x > 60 && p.x < 100) && q.points[0].y < 749);
      expect(r).toHaveLength(1);
      const one: River = r[0];
      const bad: string[] = [];
      const note = (m: string) => void (bad.length < 20 && bad.push(m));
      if (one.points[0].y < VALLEY_GORGE.z1 - 2 || one.points[one.points.length - 1].y > 545) note(`it runs z ${one.points[0].y} … ${one.points[one.points.length - 1].y}`);
      one.surfaceY.forEach((s, k) => k > 0 && s > one.surfaceY[k - 1] + 1e-6 && note(`it rises at z ${one.points[k].y}`));
      const phys = new PhysicsWorld(L);
      const s0 = one.surfaceY[0];
      let floor = 0;
      for (let z = 645; z <= VALLEY_GORGE.z1 - 1; z += 0.5)
        for (let x = 50; x <= 106; x += 0.5) {
          const h = phys.terrain.height(x, z);
          const wet = phys.waterAt(x, z);
          const inCut = z >= 657 && x > VALLEY_GORGE.west && x < gorgeEast(z);
          if (inCut && h < s0 - 0.05) {
            floor++;
            if (!wet) note(`dry floor at (${x}, ${z}), ${(s0 - h).toFixed(2)} m under the water's height`);
          } else if (!inCut && wet && wet.surfaceY > h + 0.05 && Math.abs(x - 77) > 8) note(`water over the bank at (${x}, ${z})`);
        }
      const narrow = one.widths[one.points.findIndex((p) => p.y <= GORGE_RIVER.narrow)];
      if (narrow > 14) note(`still ${narrow.toFixed(1)} m wide at z ${GORGE_RIVER.narrow}`);
      console.log(`GORGE WATER seed ${seed}: one record of ${one.points.length} points, z ${one.points[0].y.toFixed(1)} … ${one.points[one.points.length - 1].y.toFixed(1)}, ${one.widths.slice(0, 3).map((w) => w.toFixed(1)).join(' → ')} m wide; ${floor} points of floor under water; faults ${bad.length}`);
      expect(bad).toEqual([]);
    });
});

// THE ROCKY LIP ABOVE THE HOLLOW RONIN's CEMETERY COVE (`coveRim.ts`): off again after on matches main; raise-only inside
// x -20..10, z 524..550; cove floor untouched; north & east rims >= 66.5 m; 0 undeclared sheerFaces; 0 new blades; no decor/trunks lost.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { RELIEF_OF } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { COVE_RIM, COVE_RIM_FACES, COVE_RIM_LAST, COVE_RIM_ON } from './coveRim';
import { longForm } from './journey/mode';
import { reliefFeatures, sheerFaces, terrainRibs } from './relief';

const SHIPPED = COVE_RIM_ON.on;
afterEach(() => void (COVE_RIM_ON.on = SHIPPED));

const built = (seed: number, on: boolean): Level => {
  COVE_RIM_ON.on = on;
  return buildJourney(seed);
};

describe("the rocky lip above the Hollow Ronin's cemetery cove", () => {
  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: raise-only >= 66.5 m on both rims, cove floor untouched, 0 undeclared faces or blades`, () => {
      const off = built(seed, false), was = JSON.stringify(off);
      const on = built(seed, true);
      const { cells, maxUp } = COVE_RIM_LAST;
      expect(JSON.stringify(built(seed, false)) === was, 'off again after on').toBe(true);

      const t = on.terrain, h0 = off.terrain.heights, h1 = t.heights;
      const at = (x: number, z: number) => Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
      const bad: string[] = [];
      let moved = 0;
      for (let i = 0; i < h1.length; i++) {
        const d = h1[i] - h0[i];
        if (Math.abs(d) <= 1e-6) continue;
        moved++;
        const x = t.originX + (i % t.cols) * t.cellSize, z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
        if (d < 0) bad.push(`lowered (${x}, ${z}) by ${(-d).toFixed(2)}`);
        if (x < -20 || x > 10 || z < 524 || z > 550) bad.push(`outside footprint (${x}, ${z})`);
        if (h0[i] < COVE_RIM.minRim) bad.push(`cove floor touched at (${x}, ${z}) was ${h0[i].toFixed(2)}`);
      }
      for (let x = COVE_RIM.north.x0; x <= COVE_RIM.north.x1; x += 2)
        for (const z of COVE_RIM.north.crest)
          if (h0[at(x, z)] >= COVE_RIM.minRim && h1[at(x, z)] < COVE_RIM.top - 1e-6) bad.push(`north rim (${x}, ${z}) at ${h1[at(x, z)].toFixed(2)}`);
      for (let z = COVE_RIM.east.z0; z <= COVE_RIM.east.z1; z += 2)
        for (const x of COVE_RIM.east.crest)
          if (h0[at(x, z)] >= COVE_RIM.minRim && h1[at(x, z)] < COVE_RIM.top - 1e-6) bad.push(`east rim (${x}, ${z}) at ${h1[at(x, z)].toFixed(2)}`);

      const faces = (l: Level) => sheerFaces(l, reliefFeatures(RELIEF_OF.get(l)!).inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`);
      const oldBlades = new Set(terrainRibs(off, reliefFeatures(RELIEF_OF.get(off)!).ribExempt).map((q) => `${q.x},${q.z}`));
      const newBlades = terrainRibs(on, reliefFeatures(RELIEF_OF.get(on)!).ribExempt).filter((q) => !oldBlades.has(`${q.x},${q.z}`)).map((q) => `(${q.x}, ${q.z}) ${q.drop.toFixed(1)} m`);

      console.log(`COVE RIM seed ${seed}: ${moved} vertices (recorded ${cells}, max +${maxUp.toFixed(2)} m); undeclared faces ${faces(on).length}, new blades ${newBlades.length}; decor ${off.decor.length}->${on.decor.length}, solids ${off.solids.length}->${on.solids.length}`);
      expect(moved).toBeGreaterThan(40);
      expect((RELIEF_OF.get(on)!.declared ?? []).includes(COVE_RIM_FACES)).toBe(true);
      expect(bad).toEqual([]);
      expect(faces(on)).toEqual(faces(off));
      expect(newBlades).toEqual([]);
      expect(on.decor.length).toBe(off.decor.length);
      expect(on.solids.length).toBe(off.solids.length);
    }, 600_000);
});

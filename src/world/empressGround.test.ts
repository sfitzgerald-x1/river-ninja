// THE GROUND AT THE EMPRESS's BACK GATE AND HER WEST RIM (`applyEmpressGround`; the lead df785988 / a295ea8f), on the
// real journey build, seeds 1–3:
//  - the nose, the spike and her north-east corner's wedge at her floor; the hill's new cliff ONE face (no standable point
//    between the floor and the hill's top) and ≥ 3.5 m clear of her east fire wall's outer face (no chimney);
//  - the west rim only RISES: every rim point ≥ 50, nothing standable on it below 50, and every standable rim point stands
//    ≥ the lip + 1.5 m over every exposed standable top of the back gate's walls (the west wing, the east wing, the crown);
//  - the validator: no undeclared face.
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../core/terrain';
import { MAX_WALK_SLOPE_DEG } from '../core/contract';
import { buildJourney } from './ascent/journey';
import { RELIEF_OF } from './ascent/build';
import { EMPRESS_GROUND, EMPRESS_RIMS, lipReachMirror, reliefFeatures, sheerFaces, standableTop } from './relief';

describe("the ground at the Empress's back gate (journey)", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the corner at her floor, one cliff face, no chimney, the rim only higher and out of reach`, () => {
      const lv = buildJourney(seed);
      const info = RELIEF_OF.get(lv)!;
      const t = lv.terrain;
      const hf = new Heightfield(t);
      const G = EMPRESS_GROUND;
      // (1) the nose, the spike, the wedge at her floor
      for (let x: number = G.nose.x0; x <= G.nose.x1; x += 2)
        for (let z: number = G.nose.z0; z <= G.nose.z1; z += 2) {
          if (G.keep.some((q) => q.x === x && q.z === z)) continue;
          const lim = x === G.woken.x && z === G.woken.z ? G.woken.y : G.floor;
          expect(hf.height(x, z), `(${x}, ${z})`).toBeLessThanOrEqual(lim + 1e-3);
        }
      for (let x = -4; x <= -3; x += 0.5) for (let z = 245.5; z <= 247; z += 0.5) expect(hf.height(x, z), `the wedge at (${x}, ${z})`).toBeLessThanOrEqual(G.floor + 0.6);
      // (2) one face: no standable point between her floor and the hill's top at the corner
      let gentlest = 90;
      let gAt = '';
      for (let x = -6; x <= 6; x += 0.5)
        for (let z = 242; z <= 251; z += 0.5) {
          const h = hf.height(x, z);
          const sl = hf.slopeDeg(x, z);
          if (h > G.floor + 1 && h < 38.5) {
            expect(sl, `a standable point on the corner's cliff at (${x}, ${h.toFixed(1)}, ${z})`).toBeGreaterThan(MAX_WALK_SLOPE_DEG);
            if (x >= 2 && x <= 4 && z <= 248 && sl < gentlest) [gentlest, gAt] = [sl, `(${x}, ${h.toFixed(1)}, ${z})`];
          }
        }
      // (3) no chimney against her east fire wall's outer face (x −3, exposed z 243.7 … 247): nothing of the cliff above
      // her floor within 3.5 m of it
      // (a face turned toward the wall: ground rising to the EAST — away from the wall — more than it rises north or south;
      // the lane's end sloping north onto the floor faces no wall)
      for (let x = -3; x <= 0.5; x += 0.25)
        for (let z = 243.75; z <= 247; z += 0.25) {
          const h = hf.height(x, z);
          const gx = (hf.height(x + 0.1, z) - hf.height(x - 0.1, z)) / 0.2;
          const gz = (hf.height(x, z + 0.1) - hf.height(x, z - 0.1)) / 0.2;
          if (h > G.floor + 1 && gx > 0.5 && gx > Math.abs(gz)) expect.fail(`a face toward her east fire wall within 3.5 m at (${x}, ${h.toFixed(2)}, ${z})`);
        }
      // (4) the rim: only higher, nothing standable below 50, out of reach of the gate's exposed tops by lip + 1.5
      const inRim = (x: number, z: number) => EMPRESS_RIMS.rects.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
      const tops: { x: number; z: number; y: number; id: number }[] = [];
      for (const so of lv.solids) {
        const B = so.box;
        if (!standableTop(B) || B.max.y < 38 || B.max.x < -16 || B.min.x > 4 || B.max.z < 248 || B.min.z > 256) continue;
        for (let x = B.min.x; x <= B.max.x + 1e-6; x += 0.5) for (let z = B.min.z; z <= B.max.z + 1e-6; z += 0.5) if (hf.height(x, z) < B.max.y - 0.1) tops.push({ x, z, y: B.max.y, id: so.id });
      }
      let crestMin = Infinity;
      let worst = Infinity;
      let wAt = '';
      const perTop = new Map<number, number>();
      const ww = lv.solids.find((so) => Math.abs(so.box.min.x + 13.5) < 0.05 && Math.abs(so.box.max.x + 8.573) < 0.05 && Math.abs(so.box.max.y - 42) < 0.05)!;
      let nearD = Infinity;
      let near = '';
      let nearSlack = 0;
      for (let x = -62; x <= -10; x += 0.5)
        for (let z = 248; z <= 264; z += 0.5) {
          if (!inRim(x, z)) continue;
          const h = hf.height(x, z);
          if (Number.isInteger(x) && Number.isInteger(z) && x % 2 === 0 && z % 2 === 0) crestMin = Math.min(crestMin, h);
          if (hf.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) continue;
          expect(h, `a standable rim point below 50 at (${x}, ${z})`).toBeGreaterThanOrEqual(EMPRESS_RIMS.top - 0.05);
          for (const q of tops) {
            const d = Math.hypot(q.x - x, q.z - z);
            if (d > 38) continue;
            const k = h - q.y - lipReachMirror(d);
            perTop.set(q.id, Math.min(perTop.get(q.id) ?? Infinity, k));
            if (q.id === ww.id && d < nearD) [nearD, near, nearSlack] = [d, `(${x}, ${h.toFixed(2)}, ${z}) from (${q.x}, ${q.z})`, k];
            if (k < worst) [worst, wAt] = [k, `(${x}, ${h.toFixed(2)}, ${z}) over #${q.id}'s top ${q.y} at (${q.x}, ${q.z}), ${d.toFixed(1)} m`];
          }
        }
      const undeclared = sheerFaces(lv, reliefFeatures(info).inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`);
      console.log(`EMPRESS seed ${seed}: the corner's cliff gentlest ${gentlest.toFixed(1)}° at ${gAt}; rim vertices ≥ ${crestMin.toFixed(2)}; least slack of a standable rim point over the gate's exposed tops ${worst.toFixed(2)} m at ${wAt}; undeclared faces ${undeclared.length}; the west wing #${ww.id}'s nearest standable rim cell ${near}, ${nearD.toFixed(2)} m, slack ${nearSlack.toFixed(2)}; per top ${[...perTop].map(([id, k]) => `#${id} ${k.toFixed(2)}`).join(', ')}`);
      expect(crestMin, 'a rim vertex under 50').toBeGreaterThanOrEqual(EMPRESS_RIMS.top - 1e-6);
      expect(worst, `the rim within reach at ${wAt}`).toBeGreaterThanOrEqual(G.slack - 0.05);
      expect(nearSlack, `the west wing's nearest standable rim cell ${near}`).toBeGreaterThanOrEqual(G.slack - 0.05);
      expect(undeclared, 'undeclared faces').toEqual([]);
    }, 1200000);
});

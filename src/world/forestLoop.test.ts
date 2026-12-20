// THE FOREST LOOP's GROUND (`applyForestLoop`, the lead's ruling: a LATE line; the journey coder's study r2): on the real
// journey build — the loop's line ≤ 1:8 along it and level across its width, dry; the five fight clearings ≤ 10°; no
// structure on the edited ground; what the edit removed named (none within 20 m of the loop unless listed). Seed 1 by
// default; seeds 1–3 in the long form.
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { RELIEF_OF } from './ascent/build';
import { longForm } from './journey/mode';
import { LEG4_LOOP_CLEARINGS, LEG4_ROAD_LOOP } from './relief';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const CLEARINGS: Record<string, { x0: number; x1: number; z0: number; z1: number }> = {
  C1: { x0: -23, x1: -11, z0: 577, z1: 589 },
  C2: { x0: -2, x1: 10, z0: 594, z1: 606 },
  C3: LEG4_LOOP_CLEARINGS.C3,
  C4: LEG4_LOOP_CLEARINGS.C4,
  C5: LEG4_LOOP_CLEARINGS.C5,
};

describe('the forest loop', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: graded, level, dry; the clearings ≤ 10°`, () => {
      const lv = buildJourney(seed);
      const info = RELIEF_OF.get(lv)!;
      const hf = new Heightfield(lv.terrain);
      const W = new PhysicsWorld(lv);
      const P = LEG4_ROAD_LOOP.points;
      let worstGrade = 0;
      let gAt = '';
      let worstCross = 0;
      let cAt = '';
      const wet: string[] = [];
      for (let k = 1; k < P.length; k++) {
        const [ax, , az] = P[k - 1];
        const [bx, , bz] = P[k];
        const L = Math.hypot(bx - ax, bz - az);
        const ux = (bx - ax) / L;
        const uz = (bz - az) / L;
        for (let s = 0; s + 0.5 <= L; s += 0.5) {
          const x = ax + ux * s;
          const z = az + uz * s;
          const g = Math.abs(hf.height(x + ux * 0.5, z + uz * 0.5) - hf.height(x, z)) / 0.5;
          if (g > worstGrade) [worstGrade, gAt] = [g, `(${x.toFixed(1)}, ${z.toFixed(1)})`];
          for (const o of [-1.5, 1.5]) {
            const c = Math.abs(hf.height(x - uz * o, z + ux * o) - hf.height(x, z)) / 1.5;
            if (c > worstCross) [worstCross, cAt] = [c, `(${x.toFixed(1)}, ${z.toFixed(1)})`];
          }
          if (W.waterAt(x, z)) wet.push(`(${x.toFixed(1)}, ${z.toFixed(1)})`);
        }
      }
      const clear: Record<string, number> = {};
      for (const [k, R] of Object.entries(CLEARINGS)) {
        let m = 0;
        for (let x = R.x0; x <= R.x1; x += 0.5) for (let z = R.z0; z <= R.z1; z += 0.5) m = Math.max(m, hf.slopeDeg(x, z));
        clear[k] = m;
      }
      const FL = info.forestLoop!;
      const loopD = (x: number, z: number) => {
        let m = Infinity;
        for (let k = 1; k < P.length; k++) {
          const [ax, , az] = P[k - 1];
          const [bx, , bz] = P[k];
          const ex = bx - ax;
          const ez = bz - az;
          const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
          m = Math.min(m, Math.hypot(ax + ex * u - x, az + ez * u - z));
        }
        return m;
      };
      const removedNear = FL.removed.filter((r) => loopD(r.at[0], r.at[2]) < 20).map((r) => `#${r.id} ${r.tag} (${r.at.map((v) => v.toFixed(1)).join(', ')}) ${loopD(r.at[0], r.at[2]).toFixed(1)} m`);
      console.log(`FOREST LOOP seed ${seed}: ${FL.edited.length} vertices graded; grade ≤ 1:${(1 / worstGrade).toFixed(1)} at ${gAt}; across ≤ ${(Math.atan(worstCross) * 180 / Math.PI).toFixed(1)}° at ${cAt}; wet ${wet.length} ${wet.slice(0, 6).join(' ')}; clearings ${Object.entries(clear).map(([k, v]) => `${k} ${v.toFixed(1)}°`).join(', ')}; removed ${FL.removed.length} solids (within 20 m of the loop: ${removedNear.join('; ') || 'none'}), ${FL.decor} decor; structures on it ${FL.structures.length} [${FL.structures.map((id) => { const so = lv.solids.find((q) => q.id === id); return `#${id} ${so?.material}/${so?.tag} (${so ? ((so.box.min.x + so.box.max.x) / 2).toFixed(1) + ', ' + ((so.box.min.z + so.box.max.z) / 2).toFixed(1) : ''})`; }).join('; ')}]`);
      expect(worstGrade, `the loop's grade at ${gAt}`).toBeLessThanOrEqual(1 / 8 + 0.01);
      expect(Math.atan(worstCross) * 180 / Math.PI, `across the loop at ${cAt}`).toBeLessThanOrEqual(10);
      expect(wet, 'water on the loop').toEqual([]);
      // (C3 … C5 are this pass's; C1, C2 are the road's own ground as on main — the journey coder's fight-grade check judges
      // them — reported here)
      for (const k of ['C3', 'C4', 'C5']) expect(clear[k], `clearing ${k}`).toBeLessThanOrEqual(10);
      // (the only structures on the edited ground: the ditch's four run faces, their north ends at the loop's crossing — they
      // stay, grounded: \`lateEdits.test\`)
      const tags = FL.structures.map((id) => lv.solids.find((q) => q.id === id)?.tag);
      expect(tags.filter((t) => t !== 'runnable'), 'a structure on the loop\'s edited ground').toEqual([]);
    }, 1_800_000);
});

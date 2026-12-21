// THE PAGODA's CAP (the palace fortress, I-0; fortress v2 sheet (6)): above the archer's ring the pagoda is one sheer shaft —
// no setback or eave to stand on between the ring (72.77) and the shaft's own top. The audit's row A (its top roof reaching the
// west rim's plateau with Phase) goes with it. Ids, tags and the solids' count are unchanged; storey 0 and the ring are untouched.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { buildJourney } from '../../ascent/journey';
import { PAGODA_CAP } from '../leg4';
import { longForm } from '../mode';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };

const build = (seed: number, on: boolean): Level => {
  const was = PAGODA_CAP.on;
  PAGODA_CAP.on = on;
  try {
    return buildJourney(seed);
  } finally {
    PAGODA_CAP.on = was;
  }
};
const pagoda = (L: Level): Solid[] => L.solids.filter((s) => s.tag === 'pagoda').sort((a, b) => a.id - b.id);

describe("the pagoda's cap: one sheer shaft above the archer's ring", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L = build(seed, true);
      const O = build(seed, false);
      // the same records: ids, tags, materials, count — only the upper pagoda's boxes differ
      expect(L.solids.length).toBe(O.solids.length);
      const changed: number[] = [];
      for (let i = 0; i < L.solids.length; i++) {
        const a = L.solids[i], b = O.solids[i];
        expect([a.id, a.tag, a.material]).toEqual([b.id, b.tag, b.material]);
        if (JSON.stringify(a.box) !== JSON.stringify(b.box)) changed.push(a.id);
      }
      const P = pagoda(L);
      expect(P).toHaveLength(11); // 5 storeys + 5 eaves + the finial
      const [storey0, ring, ...upper] = P;
      expect(changed.sort((a, b) => a - b)).toEqual(upper.map((s) => s.id).filter((id) => changed.includes(id)));
      expect(changed.length).toBeGreaterThan(0);
      expect(storey0.box).toEqual(pagoda(O)[0].box);
      expect(ring.box).toEqual(pagoda(O)[1].box);
      // the shaft: one footprint, stacked without a gap from the ring's top to its own top
      const f = upper[0].box;
      for (const s of upper) expect([s.box.min.x, s.box.max.x, s.box.min.z, s.box.max.z]).toEqual([f.min.x, f.max.x, f.min.z, f.max.z]);
      const byY = [...upper].sort((a, b) => a.box.min.y - b.box.min.y);
      expect(byY[0].box.min.y).toBeLessThanOrEqual(ring.box.max.y + 1e-6);
      for (let i = 1; i < byY.length; i++) expect(byY[i].box.min.y).toBeLessThanOrEqual(byY[i - 1].box.max.y + 1e-6);
      // inside the ring's footprint, so the ring stays the only ledge at its height
      expect(f.min.x).toBeGreaterThanOrEqual(ring.box.min.x);
      expect(f.max.x).toBeLessThanOrEqual(ring.box.max.x);
      expect(f.min.z).toBeGreaterThanOrEqual(ring.box.min.z);
      expect(f.max.z).toBeLessThanOrEqual(ring.box.max.z);
      // no exposed top above the ring but the shaft's own roof, and that ≥ 7 m over the ring (never reached: the shared table)
      const top = Math.max(...upper.map((s) => s.box.max.y));
      const exposed = upper.filter((s) => s.box.max.y < top - 1e-6 && !upper.some((o) => o !== s && o.box.min.y <= s.box.max.y + 1e-6 && o.box.max.y > s.box.max.y));
      expect(exposed.map((s) => s.id)).toEqual([]);
      expect(top - ring.box.max.y).toBeGreaterThanOrEqual(7);
      console.log(`PAGODA CAP seed ${seed}: ring #${ring.id} top ${ring.box.max.y.toFixed(2)}; shaft #${upper[0].id}…#${upper[upper.length - 1].id} x ${f.min.x.toFixed(2)}…${f.max.x.toFixed(2)} z ${f.min.z.toFixed(2)}…${f.max.z.toFixed(2)} to ${top.toFixed(2)}; ${changed.length} boxes changed`);
    });
});

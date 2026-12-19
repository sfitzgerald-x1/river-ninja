// TODAY's LAYOUT UNCHANGED BY THE FALLS FIX (the lead's ruling (a): the lips on the grid are the journey's only): today's
// level as the assembly builds it — every terrain height, every solid's id, material, tag and box, every river record —
// hashed per seed and pinned to this branch's base build (421b3f2d's terrain + World Art's 77b7fa63), where the same
// level matched main d013047a cell for cell and id for id on seeds 1, 2, 3, 7, 42 (0 of 59,058 cells, 0 solids changed).
// SOLIDS re-pinned on the skeleton head (the terrain coder's word): there today's solids carry the ruled rock drops
// (their ids unused) and HEAD 1's arena-2 gatehouse — arena4.test's id pin checks those against main id by id; seed 42's
// TERRAIN re-pinned for the lead's two ruled A3 line cells, (46444) 54.00 → 54.20 and (47061) 45.75 → 45.95.
import { describe, expect, it } from 'vitest';
import { buildAscent } from './ascent/build';

const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16);
};
const PIN: Record<number, { terrain: string; solids: string; rivers: string }> = {
  1: { terrain: 'a689485c', solids: '7b243392', rivers: 'd4376313' },
  2: { terrain: 'e1d7d5', solids: '94eedae', rivers: 'd4376313' },
  3: { terrain: '144dc4df', solids: '615ca463', rivers: 'd4376313' },
  7: { terrain: 'df35f31d', solids: 'ce889de9', rivers: 'd4376313' },
  42: { terrain: '4f4954cc', solids: 'da248fff', rivers: 'd4376313' },
};

describe("today's layout, as on main", () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: terrain, solid ids and rivers unchanged`, () => {
      const lv = buildAscent(seed);
      const got = {
        terrain: fnv(Array.from(lv.terrain.heights, (v) => v.toFixed(4)).join(',')),
        solids: fnv(lv.solids.map((s) => `${s.id}|${s.material}|${s.tag}|${s.shape ?? ''}|${[s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z].map((v) => v.toFixed(3)).join(',')}`).join(';')),
        rivers: fnv(JSON.stringify(lv.rivers)),
      };
      expect(got).toEqual(PIN[seed]);
    }, 600000);
});

// TODAY's LAYOUT UNCHANGED BY THE FALLS FIX (the lead's ruling (a): the lips on the grid are the journey's only): today's
// level as the assembly builds it — every terrain height, every solid's id, material, tag and box, every river record —
// hashed per seed and PINNED ON MAIN 23ac4930 (HEAD 1 and the palace, #349): with this branch the level matched main's
// own build cell for cell and id for id (id, material, tag, box) on seeds 1, 2, 3, 7, 42 — 0 of 59,058 cells, 0 solids.
// (After the launch: compare against main's own build instead of a hash — a pin breaks at every landing on today's.)
import { describe, expect, it } from 'vitest';
import { buildAscent } from './ascent/build';

const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16);
};
const PIN: Record<number, { terrain: string; solids: string; rivers: string }> = {
  1: { terrain: 'a689485c', solids: 'd757b963', rivers: 'd4376313' },
  2: { terrain: 'e1d7d5', solids: '2d6b92bf', rivers: 'd4376313' },
  3: { terrain: '144dc4df', solids: '8d486da2', rivers: 'd4376313' },
  7: { terrain: 'df35f31d', solids: '9e2a2a7d', rivers: 'd4376313' },
  42: { terrain: '19931e18', solids: 'a8edf3b6', rivers: 'd4376313' },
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

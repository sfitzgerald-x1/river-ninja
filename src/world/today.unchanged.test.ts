// TODAY's GROUND AND WATER UNCHANGED BY THE FALLS FIX (the lead's ruling (a): the lips on the grid are the journey's only):
// today's level as the assembly builds it — every terrain height and every river record — hashed per seed, pinned on main
// 23ac4930 and unchanged through #351 and #352 (56a2da86).
// NO SOLIDS HASH HERE (the lead): today's solids are the structures coder's assembly, guarded id by id and box by box by
// `arena4.test` and `identity.test` — a hash of them here broke at every landing that moved one (HEAD 1, the hall's beams).
// RE-PINNED (rn/world-empress-floor, the user's instruction): the ONE change is the Dragon Empress's flow-0 reflecting
// channel removed — its river record gone and its 0.4 m slot in her floor filled flush (32 terrain cells, ≤ 0.447 m).
import { describe, expect, it } from 'vitest';
import { buildAscent } from './ascent/build';

const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16);
};
const PIN: Record<number, { terrain: string; rivers: string }> = {
  1: { terrain: 'b6250403', rivers: 'd65ed172' },
  2: { terrain: 'b13e7a6a', rivers: 'd65ed172' },
  3: { terrain: '3f0ca856', rivers: 'd65ed172' },
  7: { terrain: '239682b2', rivers: 'd65ed172' },
  // (seed 42 on `rn/terrain`: main's terrain + the lead's two ruled A3 line cells of 4b276393, (18, 144) and (28, 152), +0.2 m)
  42: { terrain: '33a02563', rivers: 'd65ed172' },
};

describe("today's layout, as on main", () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: terrain and rivers unchanged`, () => {
      const lv = buildAscent(seed);
      const got = {
        terrain: fnv(Array.from(lv.terrain.heights, (v) => v.toFixed(4)).join(',')),
        rivers: fnv(JSON.stringify(lv.rivers)),
      };
      expect(got).toEqual(PIN[seed]);
    }, 600000);
});

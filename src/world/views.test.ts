// THE VIEWS PROMISED ON TODAY'S LAYOUT, on the BUILT level (the structures coder's `buildAscent`), five seeds (the lead
// 515cb539): the spawn grove's north edge → the hall's front eave, terrain only, clear by > 0.5 m. (The pond's south
// shore → the temple was dropped: the pagoda stands behind the temple shelf's edge, hidden on every seed.)
import { describe, expect, it } from 'vitest';
import { ASCENT } from './ascent/layout';
import { buildAscent, RELIEF_OF } from './ascent/build';
import { sealGaps, sightClearance, sightTargets } from './relief';

// TODAY's TERRAIN, PINNED (the lead 6ed5a38d: a re-pin hid a 12 m notch for hours): an FNV-1a hash of every vertex to the
// millimetre, per seed. A commit that changes a height on today's layout changes this pin AND says so in its first line
// (the cell count, the largest change and where); a commit meant for the journey leaves it as it is.
const TODAY_TERRAIN: Record<number, string> = { 1: '0xaa6e8833', 2: '0xa821e6e2', 3: '0xf77298b4', 7: '0x643e40b0', 42: '0x1c4ab3c2' };
const terrainHash = (h: ArrayLike<number>) => {
  let x = 2166136261 >>> 0;
  for (let i = 0; i < h.length; i++) {
    x ^= Math.round(h[i] * 1000) & 0xffffffff;
    x = Math.imul(x, 16777619) >>> 0;
  }
  return `0x${x.toString(16).padStart(8, '0')}`;
};

describe("today's promised views", () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: the spawn grove's north edge sees the hall's eave; every seal and ward reaches its ground`, () => {
      const level = buildAscent(seed);
      expect(terrainHash(level.terrain.heights), `today's terrain on seed ${seed} (a change here says so in the commit's first line)`).toBe(TODAY_TERRAIN[seed]);
      const st = sightTargets(ASCENT).find((s) => s.name === 'spawn grove north edge')!;
      const c = sightClearance(level, st.from, st.to);
      console.log(`VIEW seed ${seed} spawn grove → hall eave: clear by ${c.min.toFixed(2)} m at (${c.at.map((v) => v.toFixed(1))})`);
      expect(c.min, `at (${c.at})`).toBeGreaterThan(0.5);
      // every seal and ward slab of the built level reaches its ground, and no shut seal is walked round (the lead af554602)
      const gaps = sealGaps(level, ASCENT, RELIEF_OF.get(level)!);
      console.log(`SEALS seed ${seed}: ${level.forts.reduce((n, f) => n + (f.seal?.length ?? 0), 0)} seal boxes, ${level.forts.reduce((n, f) => n + (f.wards?.length ?? 0), 0)} ward slabs — ${gaps.length} gap(s)`);
      expect(gaps).toEqual([]);
    }, 600_000);
});

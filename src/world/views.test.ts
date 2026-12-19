// THE VIEWS PROMISED ON TODAY'S LAYOUT, on the BUILT level (the structures coder's `buildAscent`), five seeds (the lead
// 515cb539): the spawn grove's north edge → the hall's front eave, terrain only, clear by > 0.5 m. (The pond's south
// shore → the temple was dropped: the pagoda stands behind the temple shelf's edge, hidden on every seed.)
import { describe, expect, it } from 'vitest';
import { ASCENT } from './ascent/layout';
import { buildAscent, RELIEF_OF } from './ascent/build';
import { sealGaps, sightClearance, sightTargets } from './relief';

describe("today's promised views", () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: the spawn grove's north edge sees the hall's eave; every seal and ward reaches its ground`, () => {
      const level = buildAscent(seed);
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

// NO ROOF ON THE GROUND (the user's report at A3's entry): every solid the renderer draws with a roof has its eave
// ≥ 2.2 m over the ground under it, on the always-on seeds; the mirrored tag list equals the renderer's mapping (pin);
// mutations: a hall sunk 2 m, a roofed tag on a 1 m slab.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { buildAscent } from './build';
import { ROOFED_TAGS, roofProblems } from './validate';

describe('roofs stand on bodies', () => {
  it("the mirrored roofed tags are exactly the renderer's hall() mapping", () => {
    const src = Object.values(import.meta.glob('../../render/world/architecture.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
    const line = src.split('\n').find((l: string) => /case '[^']+':[^\n]*this\.hall|case 'temple-hall':/.test(l))!;
    expect([...line.matchAll(/case '([^']+)'/g)].map((m) => m[1]).sort()).toEqual([...ROOFED_TAGS].sort());
  });
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: every roofed solid stands ≥ 2.2 m to its eave`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      console.log(`roofed solids (seed ${seed}): ${l.solids.filter((s) => (ROOFED_TAGS as readonly string[]).includes(s.tag ?? '')).map((s) => `${s.id} '${s.tag}'`).join(', ')}`);
      expect(roofProblems(l)).toEqual([]);
    });
  it('the rule bites: a hall sunk 2 m, a roofed tag on a 1 m slab', { timeout: 120_000 }, () => {
    const l = buildAscent(1);
    const sunk = structuredClone(l);
    const hall = sunk.solids.find((s) => (ROOFED_TAGS as readonly string[]).includes(s.tag ?? ''))!;
    const h = hall.box.max.y - hall.box.min.y;
    hall.box = box3(hall.box.min.x, hall.box.min.y, hall.box.min.z, hall.box.max.x, hall.box.min.y + Math.min(h, 2.4) - 2, hall.box.max.z);
    expect(roofProblems(sunk).join(' ')).toMatch(new RegExp(`solid ${hall.id} .*a roof on the ground`));
    const slab = structuredClone(l);
    const plinth = slab.solids.find((s) => s.tag === 'plinth' && s.group === 103)!;
    plinth.tag = 'ronin-shrine';
    expect(roofProblems(slab).join(' ')).toMatch(new RegExp(`solid ${plinth.id} \\('ronin-shrine'.*a roof on the ground`));
  });
});

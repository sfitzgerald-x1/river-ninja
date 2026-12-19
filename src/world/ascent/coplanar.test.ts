// NO COPLANAR FACES (the shimmering corners on the Empress's walls): no two box solids share a face plane with overlapping
// area, on the always-on seeds — except the terrain coder's cut-wall slabs (relief.ts, CUT_WALL_GROUP), reported to it and
// pinned here as a ratchet (may only go down). Mutation: an end post set flush with its wall again.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { buildAscent } from './build';
import { coplanarFaces, coplanarProblems, isTerrainCoplanar } from './validate';

const TERRAIN_PAIRS: Record<number, number> = { 1: 38, 2: 10, 3: 38, 7: 10, 42: 10 };

describe('no coplanar faces (z-fighting)', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: none in the structures; the terrain's cut-wall pairs ≤ ${TERRAIN_PAIRS[seed]}`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      expect(coplanarProblems(l)).toEqual([]);
      const t = coplanarFaces(l).filter((q) => isTerrainCoplanar(l, q)).length;
      console.log(`coplanar (seed ${seed}): structures 0, terrain cut walls ${t}`);
      expect(t).toBeLessThanOrEqual(TERRAIN_PAIRS[seed]);
    });
  it('the rule bites: an end post set flush with its wall', { timeout: 120_000 }, () => {
    const l = structuredClone(buildAscent(1));
    const post = l.solids.find((s) => s.tag === 'wall-post')!;
    const wall = l.solids.find((s) => s.id !== post.id && s.group === post.group && s.tag !== 'wall-post' && s.box.min.x <= post.box.max.x && post.box.min.x <= s.box.max.x && s.box.min.z <= post.box.max.z && post.box.min.z <= s.box.max.z)!;
    post.box = box3(post.box.min.x, wall.box.min.y, post.box.min.z, post.box.max.x, wall.box.max.y, post.box.max.z);
    expect(coplanarProblems(l).join(' ')).toMatch(new RegExp(`solids (${post.id} and ${wall.id}|${wall.id} and ${post.id}) .*coplanar y`));
  });
});

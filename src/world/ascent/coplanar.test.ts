// NO COPLANAR FACES (the shimmering corners on the Empress's walls): no two box solids share a face plane with overlapping
// area, on the always-on seeds (the terrain coder's cut-wall slabs abut exactly since 347607a). Mutation: an end post set
// flush with its wall again.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { buildAscent } from './build';
import { coplanarFaces, coplanarProblems } from './validate';

describe('no coplanar faces (z-fighting)', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: no two box solids z-fight`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      expect(coplanarFaces(l)).toEqual([]);
      expect(coplanarProblems(l)).toEqual([]);
    });
  it('the rule bites: an end post set flush with its wall', { timeout: 120_000 }, () => {
    const l = structuredClone(buildAscent(1));
    const post = l.solids.find((s) => s.tag === 'wall-post' && s.shape !== 'cylinder')!; // (a box post: round ones have no flat face)
    const wall = l.solids.find((s) => s.id !== post.id && s.group === post.group && s.tag !== 'wall-post' && s.box.min.x <= post.box.max.x && post.box.min.x <= s.box.max.x && s.box.min.z <= post.box.max.z && post.box.min.z <= s.box.max.z)!;
    post.box = box3(post.box.min.x, wall.box.min.y, post.box.min.z, post.box.max.x, wall.box.max.y, post.box.max.z);
    expect(coplanarProblems(l).join(' ')).toMatch(new RegExp(`solids (${post.id} and ${wall.id}|${wall.id} and ${post.id}) .*coplanar y`));
  });
});

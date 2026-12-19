// TREE TRUNKS ARE SCENERY YOU COLLIDE WITH AT THE BASE (the user: "Drop tree climbing: trees are scenery you collide with
// at the base"). One source for the trunk's collision column and its drawn variant, shared by the level (src/world) and
// the renderer (World Art imports these): World Art's spec, verbatim.
import type { DecorKind } from '../core/contract';

/** The drawn trunk variant of a tree decor from its seed: 0 straight, 1 twisted, 2 old (World Art's formula). */
export const trunkVariantIndex = (seed: number): 0 | 1 | 2 => ((Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 10) % 3) as 0 | 1 | 2;
/** Trunk base radii per variant (× decor scale), in [straight, twisted, old] order. */
export const TRUNK_BASE_RADII = [0.22, 0.18, 0.28] as const;
/** The collision column's height above the ground (m): a short stump, never climbable, its top no standing place. */
export const TRUNK_COLUMN_HEIGHT = 1.8;
/** A great-tree landmark's radius (× scale), whatever its variant. */
export const GREAT_TREE_RADIUS = 0.3;

/** A tree's collision-column radius (m) at its base (the same at 0.5 and 1.5 m): by variant for sakura, maple, summer,
 *  orchard, common, pine, cedar and giant pine; 0.30 × scale for the great-tree landmarks (decor tag 'great-tree');
 *  null for bamboo (unchanged: no column). */
export function trunkBaseRadius(kind: DecorKind, scale: number, seed: number, tag?: string): number | null {
  if (kind === 'bamboo') return null;
  const r = tag === 'great-tree' ? GREAT_TREE_RADIUS : TRUNK_BASE_RADII[trunkVariantIndex(seed)];
  return Math.round(r * scale * 1000) / 1000;
}

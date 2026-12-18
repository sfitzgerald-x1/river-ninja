// Forest & set-dressing helpers: trees (decor + trunk collider), jittered-grid scatter.
import type { DecorKind } from '../core/contract';
import { box3, type Rng } from '../core/math';
import type { LevelBuilder } from './builder';
import { TREE, treeHeight, trunkClimbable, trunkHalfWidth, trunkRise } from './metrics';
import type { RectXZ } from './terrain';

export type TreeKind = Extract<DecorKind, 'pine' | 'bamboo' | 'blossom' | 'maple'>;

/**
 * A tree: its decor entry plus its trunk collider (metrics.ts TREE: square, centred on the decor, sunk into the terrain,
 * top at the crown base / perch / clump top). Saplings (h < 3 m) get no collider. Returns false and adds NOTHING when
 * the trunk would come within TREE.minGap of another solid — the caller re-rolls another spot.
 */
export function tree(b: LevelBuilder, kind: TreeKind, x: number, z: number, scale: number, yaw: number): boolean {
  scale = Math.round(scale * 1000) / 1000; // the stored precision: decide sizes on the value the renderer sees
  x = Math.round(x * 1000) / 1000;
  z = Math.round(z * 1000) / 1000;
  const h = treeHeight(kind, scale);
  const y = b.th(x, z);
  if (h >= TREE.saplingH) {
    const hw = trunkHalfWidth(kind, scale);
    const rect = { x0: x - hw, z0: z - hw, x1: x + hw, z1: z + hw };
    const top = y + trunkRise(kind, scale);
    const probe = box3(rect.x0, b.terrainRange(rect).min - 1, rect.z0, rect.x1, top + 1, rect.z1);
    if (!b.clearOf(probe, TREE.minGap)) return false;
    b.grounded(rect, top, kind === 'bamboo' ? 'bamboo' : 'wood', { tag: 'trunk', climbable: trunkClimbable(kind, scale), shape: 'cylinder' });
  }
  b.decorAt(kind, x, z, { scale, yaw, y });
  return true;
}

/** Visit jittered grid points over `rect` with spacing `step` (one candidate per cell). */
export function jitterGrid(rect: RectXZ, step: number, rng: Rng, fn: (x: number, z: number) => void): void {
  for (let z = rect.z0; z < rect.z1; z += step)
    for (let x = rect.x0; x < rect.x1; x += step) {
      const px = x + rng.range(0.1, 0.9) * step;
      const pz = z + rng.range(0.1, 0.9) * step;
      if (px <= rect.x1 && pz <= rect.z1) fn(px, pz);
    }
}

/** True when any solid lies within `r` (x/z) of the point at any height. */
export function nearSolid(b: LevelBuilder, x: number, z: number, r: number): boolean {
  return b.query(box3(x - r, -1e5, z - r, x + r, 1e5, z + r)).length > 0;
}

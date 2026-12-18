// Forest & set-dressing helpers: trees (decor + optional trunk collider), jittered-grid scatter.
import type { DecorKind } from '../core/contract';
import { box3, type Rng } from '../core/math';
import type { LevelBuilder } from './builder';
import { DECOR_SIZE } from './metrics';
import type { RectXZ } from './terrain';

export type TreeKind = Extract<DecorKind, 'pine' | 'bamboo' | 'blossom'>;

/**
 * A tree: decor entry plus, when `trunk`, a square stem solid at the same x/z (tag 'trunk'; half-width 0.30 × scale,
 * bamboo 0.23 × scale).
 * Trees ≥ 6 m tall get a climbable trunk 85 % of their height; smaller ones a 2.5 m stump.
 * Returns false (and adds nothing) when a trunk was requested but would crowd another solid.
 */
export function tree(b: LevelBuilder, kind: TreeKind, x: number, z: number, scale: number, yaw: number, trunk: boolean): boolean {
  scale = Math.round(scale * 1000) / 1000; // the stored precision: decide climbability on the value the renderer sees
  const h = (DECOR_SIZE[kind]?.h ?? 8) * scale;
  if (trunk) {
    // stem half-width as drawn by world-art: 0.30 × scale (pine, blossom), 0.23 × scale (bamboo)
    const hw = Math.round((kind === 'bamboo' ? 0.23 : 0.3) * scale * 1000) / 1000;
    const rect = { x0: x - hw, z0: z - hw, x1: x + hw, z1: z + hw };
    const base = b.terrainRange(rect);
    const top = h >= 6 ? base.min + h * 0.85 : base.min + 2.5;
    const probe = box3(rect.x0, base.min - 1, rect.z0, rect.x1, top + 1, rect.z1);
    if (!b.clearOf(probe, 1.0)) return false;
    b.grounded(rect, top, kind === 'bamboo' ? 'bamboo' : 'wood', { tag: 'trunk', climbable: h >= 6 });
  }
  b.decorAt(kind, x, z, { scale, yaw, y: b.th(x, z) });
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

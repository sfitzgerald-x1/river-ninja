// A body's bounds as an IMMUTABLE SNAPSHOT, memoised: the same frozen Box3 is returned while the inputs it was built
// from (feet position, radius, height) are unchanged, else a new frozen one is built. Callers may keep a returned box
// across a step without aliasing (it never changes); a caller that tried to mutate it would throw.
import type { Box3, Vec3 } from '../../../core/math';
import { bodyBox } from '../../../core/physics';

export class BoundsMemo {
  private box: Box3 | null = null;
  private x = NaN;
  private y = NaN;
  private z = NaN;
  private r = NaN;
  private h = NaN;
  /** An immutable snapshot; the same object may be returned while the actor has not moved. */
  get(pos: Vec3, radius: number, height: number): Box3 {
    if (this.box && pos.x === this.x && pos.y === this.y && pos.z === this.z && radius === this.r && height === this.h) return this.box;
    const b = bodyBox({ pos, radius, height });
    Object.freeze(b.min);
    Object.freeze(b.max);
    this.box = Object.freeze(b);
    this.x = pos.x;
    this.y = pos.y;
    this.z = pos.z;
    this.r = radius;
    this.h = height;
    return this.box;
  }
}

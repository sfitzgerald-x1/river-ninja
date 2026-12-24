import type { CharacterView, Solid } from '../../core/contract';
import { cameraPasses } from '../../core/camera';
import { box3, type Vec3 } from '../../core/math';
import { isOpenRail, type PhysicsWorld } from '../../core/physics';

// Clip the segment from the attacker's middle to a point against a solid.
// A cylinder's box corners aren't cover (particularly on the Watch gallery).
function crosses(s: Solid, a: Vec3, y: number, b: Vec3, by: number) {
  const { min, max } = s.box;
  const dx = b.x-a.x, dy = by-y, dz = b.z-a.z;
  let lo = 0, hi = 1;
  if (dy) {
    lo = Math.max(lo, ((dy > 0 ? min : max).y-y)/dy);
    hi = Math.min(hi, ((dy > 0 ? max : min).y-y)/dy);
    if (lo > hi) return false;
  } else if (y < min.y || y > max.y) return false;
  // DrinkingWell draws a square pitched roof over its round collision body.
  // Its timber corners hide a whole windup even when the ray misses the drum.
  const roof = s.tag === 'heart-well-roof';
  if (s.shape === 'cylinder' && !roof) {
    const x = (min.x+max.x)/2-a.x, z = (min.z+max.z)/2-a.z;
    const t = Math.max(lo, Math.min(hi, (x*dx+z*dz)/(dx*dx+dz*dz || 1)));
    return (x-t*dx)**2 + (z-t*dz)**2 <= (.5*Math.min(max.x-min.x, max.z-min.z))**2;
  }
  if (dx) {
    lo = Math.max(lo, ((dx > 0 ? min : max).x-a.x)/dx);
    hi = Math.min(hi, ((dx > 0 ? max : min).x-a.x)/dx);
  } else if (a.x < min.x || a.x > max.x) return false;
  if (dz) {
    lo = Math.max(lo, ((dz > 0 ? min : max).z-a.z)/dz);
    hi = Math.min(hi, ((dz > 0 ? max : min).z-a.z)/dz);
  } else if (a.z < min.z || a.z > max.z) return false;
  if (roof && lo <= hi) {
    // Clip to both slopes from the ridge to the raised eaves.
    for (let side = -1; side <= 1; side += 2) {
      const gap = max.y - y - side * .6 * (a.x - (min.x + max.x) / 2);
      const rise = dy + side * .6 * dx;
      if (rise > 0) hi = Math.min(hi, gap / rise);
      else if (rise < 0) lo = Math.max(lo, gap / rise);
      else if (gap < 0) return false;
    }
  }
  return lo <= hi;
}

/** One local grid visit for both questions: what covers the middle of his
 * silhouette, and whether the blow itself is cut off. No terrain march,
 * foliage samples, or second physics query behind the camera obstruction. */
export class BladeCover {
  private readonly bounds = box3(0,0,0,0,0,0);
  private readonly nearby: Solid[] = [];
  covered(physics: PhysicsWorld, eye: Vec3, attacker: CharacterView, player: CharacterView) {
    const a = attacker.pos, y = a.y + attacker.height * .5;
    const p = player.pos, py = p.y + player.height * .5;
    const { min, max } = this.bounds;
    min.x = Math.min(a.x, eye.x, p.x); max.x = Math.max(a.x, eye.x, p.x);
    min.y = Math.min(y, eye.y, py); max.y = Math.max(y, eye.y, py);
    min.z = Math.min(a.z, eye.z, p.z); max.z = Math.max(a.z, eye.z, p.z);
    const n = physics.queryInto(this.bounds, this.nearby);
    let covered = false;
    for (let i = 0; i < n; i++) {
      const s = this.nearby[i];
      if (s.material === 'bamboo' || isOpenRail(s)) continue;
      if (crosses(s, a, y, p, py)) return false;
      if (covered || !crosses(s, a, y, eye, eye.y)) continue;
      // The chase opening melts foreground trunks and tagged props, not
      // walls or wells. The solid beyond the player stays opaque.
      if (cameraPasses(s) && crosses(s, p, py, eye, eye.y)) continue;
      covered = true;
    }
    return covered;
  }
}

import type { CharacterView, Solid } from '../../core/contract';
import { cameraPasses } from '../../core/camera';
import { box3, type Vec3 } from '../../core/math';
import { isOpenRail, type PhysicsWorld } from '../../core/physics';

// DrinkingWell.head: seven tile courses on either side of the ridge. In
// local coordinates each course is a tilted slab with two clipped ends.
const run = 1.18, end = 1.242;
const pitch = (u: number) => 3.48 - .96 * (1.32*u - .32*u*u);
const courses = Array.from({ length: 7 }, (_, i) => {
  const x = run*i/7, slope = (pitch((i+1)/7) - pitch(i/7)) * 7/run;
  return { x, slope, intercept: pitch(i/7) - slope*x };
});

class WellRoof {
  private lo = 0;
  private hi = 1;
  private readonly cos: number;
  private readonly sin: number;
  constructor(private x: number, private y: number, private z: number, yaw: number) {
    this.cos = Math.cos(yaw); this.sin = Math.sin(yaw);
  }
  // Keep the part of the segment for which value + t * delta <= limit.
  private clip(value: number, delta: number, limit: number) {
    if (delta > 0) this.hi = Math.min(this.hi, (limit-value)/delta);
    else if (delta < 0) this.lo = Math.max(this.lo, (limit-value)/delta);
    else return value <= limit;
    return this.lo <= this.hi;
  }
  // The ronin also checks the ends of his weapon against the untrimmed
  // cylinder. Only reconsider that hint where the drum overlaps his pose
  // (up to 1.1 m either side, narrowed by perspective toward the eye).
  nearSign(eye: Vec3, a: Vec3, height: number) {
    const dx = a.x-eye.x, dz = a.z-eye.z, x = this.x-eye.x, z = this.z-eye.z;
    const t = Math.max(0, Math.min(1, (x*dx+z*dz)/(dx*dx+dz*dz || 1)));
    const feet = eye.y + t*(a.y-eye.y);
    return feet <= this.y+3.6 && feet+t*height >= this.y+2.37 && (x-dx*t)**2+(z-dz*t)**2 <= (1.35+1.1*t)**2;
  }
  crosses(a: Vec3, ay: number, b: Vec3) {
    const c = this.cos, s = this.sin;
    const x = (a.x-this.x)*c - (a.z-this.z)*s, dx = (b.x-a.x)*c - (b.z-a.z)*s;
    const z = (a.x-this.x)*s + (a.z-this.z)*c, dz = (b.x-a.x)*s + (b.z-a.z)*c;
    const y = ay-this.y, dy = b.y-ay;
    this.lo = 0; this.hi = 1;
    if (this.clip(x,dx,.103) && this.clip(-x,-dx,.103) && this.clip(z,dz,1.315) && this.clip(-z,-dz,1.315)
      && this.clip(y,dy,3.6) && this.clip(-y,-dy,-3.442)) return true;
    for (let side = -1; side <= 1; side += 2) {
      const u = side*x, du = side*dx;
      // |z| <= end * (1 - .84 * max(0, |x| - .5)).
      const taper = end*.84, corner = end + taper*.5;
      this.lo = 0; this.hi = 1;
      if (!this.clip(z,dz,end) || !this.clip(-z,-dz,end) || !this.clip(z+taper*u,dz+taper*du,corner)
        || !this.clip(-z+taper*u,-dz+taper*du,corner)) continue;
      const lo = this.lo, hi = this.hi;
      for (const row of courses) {
        this.lo = lo; this.hi = hi;
        if (!this.clip(-u,-du,-row.x) || !this.clip(u,du,row.x+run/7)) continue;
        const h = y - row.slope*u - row.intercept, dh = dy - row.slope*du;
        // Opaque tile and fascia only, not the air under the gable.
        if (this.clip(h,dh,.041) && this.clip(-h,-dh,.1145)) return true;
      }
    }
    return false;
  }
}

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
  if (s.shape === 'cylinder') {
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
  return lo <= hi;
}

/** One local grid visit for both questions: what covers the middle of his
 * silhouette, and whether the blow itself is cut off. No terrain march,
 * foliage samples, or second physics query behind the camera obstruction. */
export class BladeCover {
  private readonly bounds = box3(0,0,0,0,0,0);
  private readonly nearby: Solid[] = [];
  private readonly roofs = new WeakMap<Solid, WellRoof>();
  private roof(physics: PhysicsWorld, solid: Solid) {
    let roof = this.roofs.get(solid);
    if (!roof) {
      const { min, max } = solid.box, x = (min.x+max.x)/2, z = (min.z+max.z)/2;
      const mark = physics.level.decor?.find(d => d.tag === 'heart-well' && Math.abs(d.pos.x-x) < .001 && Math.abs(d.pos.z-z) < .001);
      roof = new WellRoof(x, max.y-3.6, z, mark?.yaw ?? 0);
      this.roofs.set(solid, roof);
    }
    return roof;
  }
  private readonly left = { x: 0, y: 0, z: 0 };
  private readonly right = { x: 0, y: 0, z: 0 };
  covered(physics: PhysicsWorld, eye: Vec3, attacker: CharacterView, player: CharacterView, sign: boolean) {
    const a = attacker.pos, y = a.y + attacker.height * .5;
    const p = player.pos, py = p.y + player.height * .5;
    const { min, max } = this.bounds;
    // Centre and either side of his torso, perpendicular to the view.
    const dx = eye.x - a.x, dz = eye.z - a.z, scale = .25 / (Math.hypot(dx, dz) || 1);
    const l = this.left, r = this.right;
    l.x = a.x - dz * scale; r.x = a.x + dz * scale;
    l.z = a.z + dx * scale; r.z = a.z - dx * scale;
    min.x = Math.min(l.x, r.x, eye.x, p.x); max.x = Math.max(l.x, r.x, eye.x, p.x);
    min.y = Math.min(y, eye.y, py); max.y = Math.max(y, eye.y, py);
    min.z = Math.min(l.z, r.z, eye.z, p.z); max.z = Math.max(l.z, r.z, eye.z, p.z);
    const n = physics.queryInto(this.bounds, this.nearby);
    let covered = false, middle = false, left = false, right = false;
    for (let i = 0; i < n; i++) {
      const s = this.nearby[i];
      if (s.material === 'bamboo' || isOpenRail(s)) continue;
      if (crosses(s, a, y, p, py)) return false;
      if (covered) continue; // still check the path of the blow, even for signHidden
      // The chase opening melts foreground trunks and tagged props, not
      // walls or wells. The solid beyond the player stays opaque.
      if (cameraPasses(s) && crosses(s, p, py, eye, eye.y)) continue;
      // Keep the solid for strike reach; only sight follows the drawn roof.
      const roof = s.tag === 'heart-well-roof' ? this.roof(physics, s) : undefined;
      if (sign && roof?.nearSign(eye, a, attacker.height)) sign = false;
      middle ||= roof ? roof.crosses(a,y,eye) : crosses(s, a, y, eye, eye.y);
      left ||= roof ? roof.crosses(l,y,eye) : crosses(s, l, y, eye, eye.y);
      right ||= roof ? roof.crosses(r,y,eye) : crosses(s, r, y, eye, eye.y);
      covered = middle ? left || right : left && right;
    }
    return covered || sign;
  }
}

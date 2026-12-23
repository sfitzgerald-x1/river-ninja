import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp } from '../../core/math';

// Twelve seams sewn to the belt, then the two hanging bell sleeves. Four
// articulated links per seam; the lining and outer cloth share the same warp.
const panels = 12,
  links = 4,
  rows = links + 1;
const tau = 2 * Math.PI;
export const robePoints = (panels + 2) * rows;

/** Bake two neighbouring seam indices, crosswise mix and distance down the
 * seam once. Never stream the costume or update the two ink passes separately. */
export function bindRobe(g: T.BufferGeometry, hem: number, right: number, left: number) {
  const { position, swatch } = g.attributes;
  const weave = new T.BufferAttribute(new Float32Array(position.count * 4), 4);
  for (let i = 0; i < position.count; i++) {
    const joint = swatch.getX(i),
      y = position.getY(i);
    if (joint === hem && y < 0) {
      const u = (Math.atan2(position.getX(i), position.getZ(i) * 1.13) / tau + 1) * panels;
      const j = Math.floor(u);
      weave.setXYZW(i, (j % panels) * rows, ((j + 1) % panels) * rows, u - j, Math.min(1, -y / 0.74) * links);
    } else if ((joint === right || joint === left) && y < -0.065) {
      const base = (panels + +(joint === left)) * rows;
      weave.setXYZW(i, base, base, 0, Math.min(1, (-y - 0.065) / 0.18) * links);
    }
  }
  return g.setAttribute('weave', weave);
}

// Bend in socket space. The inverse transpose of the vertical shear keeps
// the silhouette stroke facing out even at the turned-up ends of the panels.
export const bendRobe = `
  if (weave.w > 0.) {
    int row = min(int(weave.w), ${links - 1});
    int a = int(weave.x) + row, b = int(weave.y) + row;
    vec3 lo = mix(pleat[a], pleat[b], weave.z);
    vec3 hi = mix(pleat[a+1], pleat[b+1], weave.z);
    point += mix(lo, hi, weave.w - float(row));
    float dy = weave.x < ${panels * rows}. ? .185 : .045;
    vec3 shear = (hi - lo) / dy;
    clothNormal.y = (normal.y + dot(normal.xz, shear.xz)) / max(.1, 1. - shear.y);
  }
`;

// Angular springs rather than stretching a strip between a pair of sockets.
// Propagate a change from shoulder to tip, retaining momentum when the caster
// stops. Reconstruct each link from its two angles, so it cannot stretch or
// invert. A lower bound on the radial angle keeps the folds outside the legs.
class Seam {
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly points = Array.from({ length: rows }, () => new T.Vector3());
  private joints = Array.from({ length: links }, () => ({ bend: 0, sweep: 0, db: 0, ds: 0 }));
  constructor(readonly index: number) {
    const sleeve = index >= panels;
    const angle = (index * tau) / panels;
    this.x = sleeve ? 0 : Math.sin(angle);
    this.z = sleeve ? 1 : Math.cos(angle);
    this.length = sleeve ? 0.37 : 0.89 - 0.105 * this.z;
    if (!sleeve) this.points[0].set(0.18 * this.x, 0, 0.155 * this.z);
  }

  update(offsets: T.Vector3[], dt: number, fresh: boolean, air: number, bend: number, sweep: number) {
    const sleeve = this.index >= panels;
    const step = (sleeve ? 0.18 : 0.74) / links;
    const length = this.length / links;
    // On foot the excess train tucks into the belt, without stretching a link.
    const exposed = sleeve ? 1 : air + (1 - air) * (0.756 / this.length);
    const n = Math.max(1, Math.ceil(dt * 60)),
      h = dt / n;
    // Limit the forward pleats on the staff side. The wrist is clear of
    // the bell's lip: every loose link runs back toward the elbow.
    const staff = !sleeve && this.x > 0.4 && this.z > -0.1;
    for (let j = 0; j < n; j++) {
      let b = bend,
        s = sweep;
      for (let i = 0; i < links; i++) {
        const q = this.joints[i];
        const k = 630 - i * 90,
          drag = 32 - i * 5;
        if (fresh) {
          q.bend = b;
          q.sweep = s;
          q.db = q.ds = 0;
        } else {
          q.db += ((b - q.bend) * k - q.db * drag) * h;
          q.ds += ((s - q.sweep) * k - q.ds * drag) * h;
          q.bend += q.db * h;
          q.sweep += q.ds * h;
        }
        b = q.bend;
        s = q.sweep;
      }
    }
    for (let i = 0; i < links; i++) {
      const q = this.joints[i],
        t = i / (links - 1);
      const b = sleeve
        ? clamp(q.bend, -0.9, -0.12)
        : clamp(q.bend * (0.78 + 0.5 * t), staff ? 0.33 : 0.34, staff ? 0.37 : 1.23);
      const s = clamp(q.sweep * (0.4 + t), staff ? -0.1 : -0.72, staff || (!sleeve && this.z > 0.9) ? 0.08 : 0.72);
      const along = Math.cos(s) * length,
        radial = Math.sin(b) * along,
        across = Math.sin(s) * length;
      const p = this.points[i + 1],
        prev = this.points[i];
      p.set(
        prev.x + radial * this.x + across * this.z,
        prev.y - Math.cos(b) * along,
        prev.z + radial * this.z - across * this.x,
      );
      const drop = (i + 1) * step;
      const flare = sleeve ? 0 : drop * 0.305;
      offsets[this.index * rows + i + 1].set(
        (p.x - this.points[0].x) * exposed - this.x * flare,
        p.y * exposed + drop,
        (p.z - this.points[0].z) * exposed - this.z * flare,
      );
    }
  }
}

export class Robe {
  readonly offsets = Array.from({ length: robePoints }, () => new T.Vector3());
  readonly seams = Array.from({ length: panels + 2 }, (_, i) => new Seam(i));
  readonly staffPlane = new T.Vector4(0, 0, 0, 0);
  private shaft = new T.Vector3();
  private inward = new T.Vector3();
  private grip = new T.Vector3();

  // Keep a continuous fold on the belt side of the entire shaft, rather
  // than pushing individual vertices to opposite sides of a thin pole.
  fitStaff(bow: T.Matrix4, hips: T.Matrix4) {
    const shaft = this.shaft.setFromMatrixColumn(bow, 1);
    if (!shaft.lengthSq()) {
      this.staffPlane.set(0, 0, 0, 0);
      return;
    }
    shaft.normalize();
    const grip = this.grip.setFromMatrixPosition(bow);
    const n = this.inward.setFromMatrixPosition(hips).sub(grip);
    n.addScaledVector(shaft, -n.dot(shaft)).normalize();
    this.staffPlane.set(n.x, n.y, n.z, -n.dot(grip) - 0.086);
  }
  private origin = new T.Vector3();
  private yaw = 0;
  private fresh = true;
  reset() {
    this.fresh = true;
  }
  advance(v: CharacterView, dt: number, clock: number, lift: number, power: number, pull = 0) {
    const fresh = this.fresh || dt > 0.12 || this.origin.distanceToSquared(v.pos) > 6.25;
    if (!fresh && !dt) return;
    const turn = fresh ? 0 : clamp(angleDiff(this.yaw, v.yaw) / dt, -7, 7);
    this.fresh = false;
    this.yaw = v.yaw;
    this.origin.copy(v.pos);
    const air = clamp(lift * 1.25, 0, 1);
    const sin = Math.sin(v.yaw),
      cos = Math.cos(v.yaw);
    const dx = v.vel.x * cos - v.vel.z * sin,
      dz = v.vel.z * cos + v.vel.x * sin;
    const drag = air / (6 + 0.76 * Math.sqrt(dx * dx + dz * dz));
    const sink = clamp(-v.vel.y / 6, -0.45, 1);
    const beat = clock * 4.8 + v.id;
    for (const seam of this.seams) {
      const { x, z, index } = seam;
      const ripple = Math.sin(beat + x * 3 + z * 2) + 0.48 * Math.sin(beat * 1.57 - index * 2);
      const sleeve = index >= panels;
      const wind = -(dx * x + dz * z) * drag;
      const bend = sleeve
        ? -0.35 + air * (0.14 * ripple - 0.33 * power - 0.23 * sink) - 0.32 * dz * drag
        : 0.3 + wind + air * (0.13 - 0.14 * z + 0.105 * ripple + 0.34 * power + 0.38 * sink + 0.037 * Math.abs(turn));
      const sweep = (dz * x - dx * z) * drag * 0.66 - turn * 0.093 + air * (0.11 * ripple + power * 0.19);
      // Wind toward the raised crook (+X): resolve it along each panel's
      // radius and tangent. The cuffs lift and curl in the same gust.
      const liftBend = sleeve ? 0.48 : 0.3 * x + 0.12;
      const liftSweep = sleeve ? (index === panels ? 0.42 : -0.42) : 0.42 * z;
      seam.update(this.offsets, fresh ? 0 : dt, fresh, air, bend + pull * liftBend, sweep + pull * liftSweep);
    }
  }
}

import type { Level } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';

const tau = Math.PI * 2;
/** Every box grows by `margin` (m) before it casts its shadow: 1 cm, plus the few centimetres a drawn stroke's
 * lift along a sloped normal (≤ 6 cm, the centre's 5 cm included, so ≤ 10 cm × the normal's horizontal part)
 * shifts it sideways in XZ. On flat ground that is 1 cm, so cover costs no open ground. */

/**
 * How far a ground blast can reach from its centre past cover, per angular sector, for drawing.
 *
 * Everything is measured in the blast's own ground-plane coordinates (u, v): a point at `centre + u·axis +
 * v·cross` (the basis the ink ribbons and decals are placed in). On a slope that plane is tilted, so a world
 * offset is mapped back to (u, v) with the INVERSE of the basis's XZ projection, exactly as the stroke was
 * placed; angle θ is `atan2(v, u)` and a stroke drawn at plane radius ρ along θ is at (ρ cosθ, ρ sinθ).
 *
 * Every box that stands in the body band (0.3–1.8 m above the centre), grown by `margin`, maps to a
 * parallelogram in (u, v); it caps each sector it spans at its own nearest (u, v) distance. That is
 * conservative: any point closer than its sector's reach has a clear straight line from the centre (the map is
 * linear, so straight lines stay straight), so ink drawn inside the reach never shows a blast through a wall or
 * a pillar. The boxes are the level's solids plus every fort gate and seal (treated as closed).
 * `compute` runs once per blast; nothing here allocates.
 */
export class CoverReach {
  readonly sectors: number;
  readonly reach: Float64Array;
  private ax = 1; private az = 0; private bx = 0; private bz = 1; private det = 1; private margin = 0.01;
  private cx = 0; private cy = 0; private cz = 0; private radius = 0; private lo = 0.3; private hi = 1.8;
  private us = new Float64Array(4); private vs = new Float64Array(4);
  /** Scratch for `map`. */
  readonly uv = { u: 0, v: 0 };

  constructor(sectors = 192) {
    this.sectors = sectors;
    this.reach = new Float64Array(sectors);
  }

  /** Width of one sector, radians. */
  get width() { return tau / this.sectors; }
  /** How much the inverse map can stretch a world distance in the plane (1 on flat ground). */
  get stretch() { return 1 / Math.max(1e-3, Math.abs(this.det)); }

  /** `lo` / `hi`: the height band (m, relative to the centre) in which a box counts as cover: the body band by
   * default (a ground blast); an air burst passes ±1.5 m. */
  compute(level: Partial<Pick<Level, 'solids' | 'forts'>> | undefined, centre: Vec3, radius: number, axis: Vec3, cross: Vec3, lo = 0.3, hi = 1.8) {
    this.cx = centre.x; this.cy = centre.y; this.cz = centre.z; this.radius = radius; this.lo = lo; this.hi = hi;
    this.ax = axis.x; this.az = axis.z; this.bx = cross.x; this.bz = cross.z;
    this.det = this.ax * this.bz - this.bx * this.az;
    // The plane's normal is axis × cross; its horizontal part is how far a lift along it moves a stroke in XZ.
    const nx = axis.y * cross.z - axis.z * cross.y, nz = axis.x * cross.y - axis.y * cross.x;
    this.margin = 0.01 + 0.1 * Math.hypot(nx, nz);
    this.reach.fill(radius);
    if (Math.abs(this.det) < 1e-3) return; // a vertical plane: no ground blast to clip
    const solids = level?.solids;
    if (solids) for (let i = 0; i < solids.length; i++) this.block(solids[i].box);
    const forts = level?.forts;
    if (forts) {
      for (let i = 0; i < forts.length; i++) {
        const fort = forts[i];
        if (fort.gate) this.block(fort.gate);
        if (fort.seal) for (let j = 0; j < fort.seal.length; j++) this.block(fort.seal[j]);
      }
    }
  }

  /** Set the plane (centre, basis) and fill every sector to `radius`, for a caller that fills `reach` itself
   * (e.g. from live line-of-sight rays). */
  plane(centre: Vec3, radius: number, axis: Vec3, cross: Vec3) {
    this.cx = centre.x; this.cy = centre.y; this.cz = centre.z; this.radius = radius;
    this.ax = axis.x; this.az = axis.z; this.bx = cross.x; this.bz = cross.z;
    this.det = this.ax * this.bz - this.bx * this.az;
    this.reach.fill(radius);
  }
  /** Every sector clear to `radius`: no cover at all. */
  clear(radius: number) { this.radius = radius; this.reach.fill(radius); }

  /** A world point's ground-plane coordinates (u, v) about the centre, into `this.uv`. */
  map(x: number, z: number) {
    const dx = x - this.cx, dz = z - this.cz;
    this.uv.u = (dx * this.bz - this.bx * dz) / this.det;
    this.uv.v = (this.ax * dz - dx * this.az) / this.det;
    return this.uv;
  }

  /** The sector holding plane angle `theta`. */
  sector(theta: number) {
    const k = Math.floor((((theta % tau) + tau) % tau) / this.width);
    return Math.min(this.sectors - 1, k);
  }

  /** The least reach over every sector that angles within `half` of `theta` touch. */
  minReach(theta: number, half: number) {
    if (half >= Math.PI) {
      let least = Infinity;
      for (let k = 0; k < this.sectors; k++) least = Math.min(least, this.reach[k]);
      return least;
    }
    const w = this.width, n = this.sectors;
    const k0 = Math.floor((theta - half) / w), k1 = Math.floor((theta + half) / w);
    let least = Infinity;
    for (let k = k0; k <= k1; k++) least = Math.min(least, this.reach[((k % n) + n) % n]);
    return least;
  }

  /** Room left (plane metres) for a footprint of radius `rho` centred at plane radius `rc` along `theta`:
   * how far its far edge may still grow. Negative = it already crosses a shadow or the outer radius. */
  room(theta: number, rc: number, rho: number) {
    const half = rho >= rc ? Math.PI : Math.asin(rho / rc);
    return this.minReach(theta, half) - rc - rho;
  }

  private block(b: Box3) {
    if (b.max.y <= this.cy + this.lo || b.min.y >= this.cy + this.hi) return;
    const us = this.us, vs = this.vs;
    for (let c = 0; c < 4; c++) {
      const m = this.margin, uv = this.map(c & 1 ? b.max.x + m : b.min.x - m, c & 2 ? b.max.z + m : b.min.z - m);
      // Corners in order round the parallelogram: (min,min) (max,min) (max,max) (min,max).
      const i = c === 2 ? 3 : c === 3 ? 2 : c;
      us[i] = uv.u; vs[i] = uv.v;
    }
    // The centre inside the parallelogram (standing on or under the box): no cover from it.
    let sign = 0, inside = true, near = Infinity;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, ex = us[j] - us[i], ey = vs[j] - vs[i];
      const side = Math.sign(ex * -vs[i] - ey * -us[i]);
      if (side !== 0) { if (sign === 0) sign = side; else if (side !== sign) inside = false; }
      near = Math.min(near, this.segment(i, 0, 0, Infinity));
    }
    if (inside || near >= this.radius) return;
    const base = Math.atan2((vs[0] + vs[2]) / 2, (us[0] + us[2]) / 2);
    let lo = 0, hi = 0;
    for (let c = 0; c < 4; c++) {
      let delta = Math.atan2(vs[c], us[c]) - base;
      delta -= tau * Math.round(delta / tau);
      if (delta < lo) lo = delta;
      if (delta > hi) hi = delta;
    }
    // Each sector it touches is capped at the nearest point of the box WITHIN THAT SECTOR'S WEDGE, not the box's
    // nearest point overall: a long palisade beside the blast only shades the directions that actually meet it
    // there. The parallelogram ∩ wedge is convex, so its nearest point is a corner inside the wedge, the foot of
    // an edge inside the wedge, or where one of the wedge's two edge rays first enters the parallelogram.
    const w = this.width, n = this.sectors;
    const k0 = Math.floor((base + lo) / w), k1 = Math.floor((base + hi) / w);
    for (let k = k0; k <= k1; k++) {
      const a0 = k * w, a1 = a0 + w;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      let d = Infinity;
      for (let i = 0; i < 4; i++) {
        if (this.within(us[i], vs[i], c0, s0, c1, s1)) d = Math.min(d, Math.hypot(us[i], vs[i]));
        d = Math.min(d, this.segment(i, c0, s0, 0, c1, s1));
      }
      d = Math.min(d, this.ray(c0, s0), this.ray(c1, s1));
      const i = ((k % n) + n) % n;
      if (d < this.reach[i]) this.reach[i] = d;
    }
  }

  /** Is (u, v) inside the wedge from direction (c0, s0) round to (c1, s1) (narrower than π)? */
  private within(u: number, v: number, c0: number, s0: number, c1: number, s1: number) {
    return c0 * v - s0 * u >= 0 && u * s1 - v * c1 >= 0;
  }

  /** Distance from the centre to the foot of the perpendicular on edge i, if that foot lies on the edge (and,
   * with a wedge given, inside it); Infinity otherwise. With `c0` = `s0` = 0 and `limit` Infinity: the edge's
   * nearest point, wherever it is. */
  private segment(i: number, c0: number, s0: number, limit: number, c1 = 0, s1 = 0) {
    const us = this.us, vs = this.vs, j = (i + 1) % 4;
    const ex = us[j] - us[i], ey = vs[j] - vs[i], len2 = ex * ex + ey * ey;
    let t = len2 > 0 ? -(us[i] * ex + vs[i] * ey) / len2 : 0;
    if (limit === Infinity && c0 === 0 && s0 === 0) {
      t = Math.min(1, Math.max(0, t));
      return Math.hypot(us[i] + t * ex, vs[i] + t * ey);
    }
    if (t < 0 || t > 1) return Infinity;
    const u = us[i] + t * ex, v = vs[i] + t * ey;
    return this.within(u, v, c0, s0, c1, s1) ? Math.hypot(u, v) : Infinity;
  }

  /** Where the ray from the centre along (c, s) first enters the parallelogram, as a distance; Infinity if it misses. */
  private ray(c: number, s: number) {
    const us = this.us, vs = this.vs;
    let best = Infinity;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, ex = us[j] - us[i], ey = vs[j] - vs[i];
      // Solve t·(c, s) = corner_i + q·edge for t ≥ 0, q ∈ [0, 1].
      const det = c * -ey + s * ex;
      if (Math.abs(det) < 1e-12) continue;
      const t = (us[i] * -ey + vs[i] * ex) / det;
      const q = (c * vs[i] - s * us[i]) / det;
      if (t >= 0 && q >= 0 && q <= 1) best = Math.min(best, t);
    }
    return best;
  }
}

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

/**
 * Where an Ink Fire burst can hurt, as a mask over (sector, radius): sector k spans plane angles [k·w, (k+1)·w]
 * (angle θ along X·cosθ − Z·sinθ, the ribbons' basis for a flat ring), and radial step i spans [i·dr, (i+1)·dr].
 * A cell is set only when a body standing anywhere in it would be hit, judged on the sector's two edge rays and
 * its centre ray at both radial ends; so ink drawn inside set cells is always backed by a hit, and a gap in
 * the middle (nothing near, then a terrace further out) stays a gap. Filled once per burst; no allocation.
 */
export class BurstMask {
  readonly sectors: number;
  readonly steps: number;
  /** Set per burst: a charged Fire bolt bursts wider (its `radius` from the impact event). */
  radius: number;
  readonly bits: Uint32Array;
  /** Per ray (sector edges and centres, alternating): bit j = a body at radius j·dr is hit. */
  readonly rays: Uint32Array;
  /** The next radial sample to judge (0..steps); cells below `next − 1` are final. */
  next = 0;
  cx = 0; cy = 0; cz = 0;
  /** Scratch for `map`. */
  readonly uv = { u: 0, v: 0 };
  constructor(sectors = 96, steps = 28, radius = 3.5) {
    this.sectors = sectors; this.steps = steps; this.radius = radius;
    this.bits = new Uint32Array(sectors);
    this.rays = new Uint32Array(2 * sectors);
  }
  /** Centre it with every cell unknown (closed); the owner fills it outward with `next`. */
  start(centre: Vec3, radius = 3.5) {
    this.cx = centre.x; this.cy = centre.y; this.cz = centre.z; this.radius = radius;
    this.bits.fill(0); this.rays.fill(0); this.next = 0;
  }
  /** Recompute `bits` from the judged samples: a cell is set when all three of its rays hit at both its ends. */
  settle() {
    const n = this.sectors, known = Math.max(0, this.next - 1);
    const cells = known >= this.steps ? (1 << this.steps) - 1 : (1 << known) - 1;
    for (let k = 0; k < n; k++) {
      const all = this.rays[2 * k] & this.rays[2 * k + 1] & this.rays[(2 * k + 2) % (2 * n)];
      this.bits[k] = all & (all >> 1) & cells;
    }
  }
  get width() { return tau / this.sectors; }
  get dr() { return this.radius / this.steps; }
  /**
   * Centre it on a burst of `radius` whose cover combat already resolved: `reach[i]` is the clear distance along ray i
   * (along (cos 2πi/N, 0, sin 2πi/N), +X turning toward +Z, as combat casts it), and a sector is drawn to the nearer of
   * the rays it spans, or to the farther where they differ by more than a metre (thin cover: combat judges each target
   * by line of sight, so the drawing errs toward the flame that can hit). Complete at once (no judging to fill).
   */
  fromReach(centre: Vec3, radius: number, reach: readonly number[]) {
    this.cx = centre.x; this.cy = centre.y; this.cz = centre.z; this.radius = radius;
    const n = reach.length, rays = tau / n, w = this.width, dr = this.dr;
    for (let k = 0; k < this.sectors; k++) {
      // Plane sector k spans plane angles [k·w, (k+1)·w] (v = −dz), so world angles from +X toward +Z [−(k+1)·w, −k·w].
      const a0 = -(k + 1) * w, a1 = -k * w;
      const i0 = Math.floor(a0 / rays + 1e-9), i1 = Math.ceil(a1 / rays - 1e-9);
      // Within a metre of each other: the nearer ray (conservative at a pillar's edge). Further apart (thin cover beside
      // open ground), the farther one: combat decides each target by line of sight, so the flame that can hit shows.
      let lo = Infinity, hi = 0;
      for (let i = i0; i <= i1; i++) { const r = reach[((i % n) + n) % n]; lo = Math.min(lo, r); hi = Math.max(hi, r); }
      const limit = Math.min(radius, hi - lo > 1 ? hi : lo);
      let row = 0;
      for (let j = 0; j < this.steps; j++) if ((j + 1) * dr <= limit + 1e-9) row |= 1 << j;
      this.bits[k] = row;
    }
    this.next = this.steps + 1;
  }
  /** Centre it and open every cell (no cover: a study page without physics). */
  open(centre: Vec3, radius = this.radius) {
    this.cx = centre.x; this.cy = centre.y; this.cz = centre.z; this.radius = radius;
    this.bits.fill((1 << this.steps) - 1); this.next = this.steps + 1;
  }
  /** A world point's plane coordinates about the centre (flat ring: u = dx, v = −dz). */
  map(x: number, z: number) { this.uv.u = x - this.cx; this.uv.v = -(z - this.cz); return this.uv; }
  /** Every cell of sector k between radii r0 and r1 set (and r1 within the radius)? */
  clear(k: number, r0: number, r1: number) {
    if (r1 > this.radius + 1e-9 || r0 < 0) return false;
    const n = this.sectors, row = this.bits[((k % n) + n) % n];
    const i0 = Math.floor(r0 / this.dr), i1 = Math.min(this.steps - 1, Math.floor(r1 / this.dr - 1e-9));
    for (let i = Math.max(0, i0); i <= i1; i++) if (!(row & (1 << i))) return false;
    return true;
  }
  /** Every cell set in every sector that angles within `half` of `theta` touch, between radii r0 and r1? */
  clearSpan(theta: number, half: number, r0: number, r1: number) {
    if (half >= Math.PI) { for (let k = 0; k < this.sectors; k++) if (!this.clear(k, r0, r1)) return false; return true; }
    const w = this.width, k0 = Math.floor((theta - half) / w), k1 = Math.floor((theta + half) / w);
    for (let k = k0; k <= k1; k++) if (!this.clear(k, r0, r1)) return false;
    return true;
  }
  /** The largest footprint radius ≤ `rho` (plane metres) a puff centred at plane radius `rc` along `theta` can
   * take with every point of it in set cells, or 0. */
  fit(theta: number, rc: number, rho: number) {
    for (let k = 0; k < 6; k++, rho *= 0.75) {
      const half = rho >= rc ? Math.PI : Math.asin(rho / rc);
      if (this.clearSpan(theta, half, Math.max(0, rc - rho), rc + rho)) return rho;
    }
    return 0;
  }
}

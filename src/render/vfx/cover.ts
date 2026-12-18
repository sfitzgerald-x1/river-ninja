import type { Level } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';

const tau = Math.PI * 2;

/**
 * How far a ground blast can reach from its centre past cover, per angular sector, for drawing.
 *
 * Every box that stands in the body band (0.3–1.8 m above the centre) caps each sector it spans at its own
 * nearest distance from the centre. That is conservative: any point closer than its sector's reach has a clear
 * straight line from the centre, so ink drawn inside the reach never shows a blast through a wall or a pillar.
 * The boxes are the level's solids plus every fort gate and seal (treated as closed).
 *
 * Angles are measured in the ring's own plane basis (`axis`, `cross`): angle θ is `axis·cosθ + cross·sinθ`,
 * the same parametrisation the ink ribbons use, so a run of live sectors maps straight onto a ribbon arc.
 * `compute` runs once per blast; nothing here allocates.
 */
export class CoverReach {
  readonly sectors: number;
  readonly reach: Float64Array;
  private ax = 1; private az = 0; private bx = 0; private bz = 1;
  private cx = 0; private cy = 0; private cz = 0; private radius = 0;

  constructor(sectors = 96) {
    this.sectors = sectors;
    this.reach = new Float64Array(sectors);
  }

  /** Width of one sector, radians. */
  get width() { return tau / this.sectors; }

  compute(level: Partial<Pick<Level, 'solids' | 'forts'>> | undefined, centre: Vec3, radius: number, axis: Vec3, cross: Vec3) {
    this.cx = centre.x; this.cy = centre.y; this.cz = centre.z; this.radius = radius;
    this.ax = axis.x; this.az = axis.z; this.bx = cross.x; this.bz = cross.z;
    this.reach.fill(radius);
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

  /** Every sector clear to `radius`: no cover at all. */
  clear(radius: number) { this.radius = radius; this.reach.fill(radius); }

  /** The sector holding plane angle `theta`. */
  sector(theta: number) {
    const k = Math.floor((((theta % tau) + tau) % tau) / this.width);
    return Math.min(this.sectors - 1, k);
  }

  /** The reach at plane angle `theta`, and its neighbours either side (for anything with width). */
  reachNear(theta: number) {
    const k = this.sector(theta), n = this.sectors;
    return Math.min(this.reach[k], this.reach[(k + 1) % n], this.reach[(k + n - 1) % n]);
  }

  private angle(x: number, z: number) {
    const dx = x - this.cx, dz = z - this.cz;
    return Math.atan2(dx * this.bx + dz * this.bz, dx * this.ax + dz * this.az);
  }

  private block(b: Box3) {
    if (b.max.y <= this.cy + 0.3 || b.min.y >= this.cy + 1.8) return;
    const dx = Math.max(b.min.x - this.cx, 0, this.cx - b.max.x);
    const dz = Math.max(b.min.z - this.cz, 0, this.cz - b.max.z);
    const d = Math.hypot(dx, dz);
    // Out of range, or the centre stands inside the box's footprint (on it or under it): no cover from it.
    if (d >= this.radius || d === 0) return;
    const base = this.angle((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2);
    let lo = 0, hi = 0;
    for (let c = 0; c < 4; c++) {
      const x = c & 1 ? b.max.x : b.min.x, z = c & 2 ? b.max.z : b.min.z;
      let delta = this.angle(x, z) - base;
      delta -= tau * Math.round(delta / tau);
      if (delta < lo) lo = delta;
      if (delta > hi) hi = delta;
    }
    const w = this.width, n = this.sectors;
    const k0 = Math.floor((base + lo) / w), k1 = Math.floor((base + hi) / w);
    for (let k = k0; k <= k1; k++) {
      const i = ((k % n) + n) % n;
      if (d < this.reach[i]) this.reach[i] = d;
    }
  }
}

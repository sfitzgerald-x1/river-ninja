// A scripted camera run along a level's route: arc-length parametrised polyline, a smoothed travel heading, and a
// deterministic look-around (the camera sweeps left / right and up / down around the heading like a player scanning).
// Pure (no DOM / three): unit-tested and used by the GPU benchmark.

export interface RailPoint {
  x: number;
  z: number;
  note?: string;
}

export interface RailSample {
  x: number;
  z: number;
  /** travel heading as a yaw (yaw 0 faces +Z, see contract.yawOf) */
  yaw: number;
  /** index of the route point last passed */
  seg: number;
}

export class Rail {
  readonly pts: RailPoint[];
  readonly cum: Float64Array;
  readonly length: number;

  constructor(points: readonly RailPoint[]) {
    // drop zero-length legs (a route's joins repeat points)
    const pts: RailPoint[] = [];
    for (const p of points) {
      const q = pts[pts.length - 1];
      if (q && Math.hypot(p.x - q.x, p.z - q.z) < 1e-6) continue;
      pts.push(p);
    }
    if (pts.length < 2) throw new Error('Rail: need at least two distinct points');
    this.pts = pts;
    this.cum = new Float64Array(pts.length);
    for (let i = 1; i < pts.length; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    this.length = this.cum[pts.length - 1];
  }

  /** Point at arc length `s` (clamped). */
  point(s: number, out: { x: number; z: number; seg: number } = { x: 0, z: 0, seg: 0 }): { x: number; z: number; seg: number } {
    const c = this.cum;
    const t = Math.min(this.length, Math.max(0, s));
    let lo = 0;
    let hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] <= t) lo = mid;
      else hi = mid;
    }
    const a = this.pts[lo];
    const b = this.pts[hi];
    const f = c[hi] > c[lo] ? (t - c[lo]) / (c[hi] - c[lo]) : 0;
    out.x = a.x + (b.x - a.x) * f;
    out.z = a.z + (b.z - a.z) * f;
    out.seg = lo;
    return out;
  }

  /** Position plus a heading smoothed by looking `ahead` metres down the route. */
  sample(s: number, ahead = 6): RailSample {
    const p = this.point(s);
    const back = this.point(Math.max(0, s - 1));
    const f = this.point(Math.min(this.length, s + ahead));
    let dx = f.x - back.x;
    let dz = f.z - back.z;
    if (Math.hypot(dx, dz) < 1e-6) {
      const a = this.pts[this.pts.length - 2];
      const b = this.pts[this.pts.length - 1];
      dx = b.x - a.x;
      dz = b.z - a.z;
    }
    return { x: p.x, z: p.z, yaw: Math.atan2(dx, dz), seg: p.seg };
  }
}

/** Look-around offsets at time t (s): yaw sweeps ±0.95 rad every 7 s, pitch breathes between −0.34 and −0.06 rad. */
export function lookAround(t: number, amount = 1): { yaw: number; pitch: number } {
  return {
    yaw: amount * 0.95 * Math.sin((2 * Math.PI * t) / 7),
    pitch: -0.2 + amount * 0.14 * Math.sin((2 * Math.PI * t) / 11 + 1),
  };
}

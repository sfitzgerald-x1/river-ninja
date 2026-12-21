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

  /** Horizontal distance (m) from x / z to the route polyline (its segments, never past its ends). */
  distance(x: number, z: number): number {
    let bd = Infinity;
    for (let i = 0; i + 1 < this.pts.length; i++) {
      const a = this.pts[i];
      const b = this.pts[i + 1];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const l2 = ex * ex + ez * ez;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2)) : 0;
      bd = Math.min(bd, Math.hypot(x - (a.x + ex * t), z - (a.z + ez * t)));
    }
    return bd;
  }

  /** Arc length of the route point nearest x / z (horizontal; the first such point on a tie). A point nearest an END of
   *  the route is measured on past it along the end segment's direction: beyond the last point the result exceeds
   *  `length` (and before the first it is negative), so two points both nearest the end keep their order (Sol, #458: the
   *  ascent's route ends at the Shogun's hall centre, and a stand past it projected to the same arc length). */
  project(x: number, z: number): number {
    let best = 0;
    let bd = Infinity;
    let atEnd: 0 | 1 | -1 = 0;
    for (let i = 0; i + 1 < this.pts.length; i++) {
      const a = this.pts[i];
      const b = this.pts[i + 1];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const l2 = ex * ex + ez * ez;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2)) : 0;
      const dx = x - (a.x + ex * t);
      const dz = z - (a.z + ez * t);
      const d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        best = this.cum[i] + (this.cum[i + 1] - this.cum[i]) * t;
        atEnd = i === this.pts.length - 2 && t === 1 ? 1 : i === 0 && t === 0 ? -1 : 0;
      }
    }
    if (atEnd !== 0) {
      const n = this.pts.length;
      const [a, b] = atEnd === 1 ? [this.pts[n - 2], this.pts[n - 1]] : [this.pts[0], this.pts[1]];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const l = Math.hypot(ex, ez);
      const o = atEnd === 1 ? b : a;
      const along = ((x - o.x) * ex + (z - o.z) * ez) / l;
      if (atEnd === 1 && along > 0) return this.length + along;
      if (atEnd === -1 && along < 0) return along;
    }
    return best;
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

/** A named stretch of the route: (from, to] in metres of arc length. */
export interface RouteSection {
  name: string;
  from: number;
  to: number;
}

/**
 * Sections of a rail from its notes, as src/world/ascent/route.ts labels them: the first path is noted at both ends and
 * every later path at its END (its start is the previous path's end). So a section runs from the previous noted point
 * to the next noted point and is named by the note that ENDS it; a note at the rail's start only marks where the first
 * section begins. Any stretch after the last note is '(route end)'.
 */
export function railSections(rail: Rail): RouteSection[] {
  const out: RouteSection[] = [];
  let prev = 0;
  rail.pts.forEach((p, i) => {
    if (!p.note) return;
    const at = rail.cum[i];
    if (at > prev) out.push({ name: p.note, from: prev, to: at });
    prev = Math.max(prev, at);
  });
  if (prev < rail.length || !out.length) out.push({ name: '(route end)', from: prev, to: rail.length });
  return out;
}

/** The section the arc length `s` lies in ((from, to]; s = 0 → the first section). */
export function sectionAt(sections: readonly RouteSection[], s: number): RouteSection {
  for (const sec of sections) if (s <= sec.to) return sec;
  return sections[sections.length - 1];
}

/**
 * Resolve `query` (case-insensitive substring of a section name) to the first matching section whose ENTRY lies ahead
 * of `start`, or explain why none does.
 */
export function resolveSection(sections: readonly RouteSection[], query: string, start = 0): { section: RouteSection } | { error: string } {
  const q = query.toLowerCase();
  const named = sections.filter((s) => s.name.toLowerCase().includes(q));
  if (!named.length) return { error: `no route section matches "${query}"; sections: ${sections.map((s) => s.name).join(' → ')}` };
  const ahead = named.find((s) => s.from > start); // (strictly ahead: a run must cover some ground)
  if (!ahead) return { error: `"${query}" (${named.map((s) => `${s.name} @ ${s.from.toFixed(0)} m`).join(', ')}) is not ahead of the run's start (${start.toFixed(0)} m)` };
  return { section: ahead };
}

/**
 * One scripted step along the rail: advance `s` by `ds` (clamped to the rail), and when the step reaches or crosses
 * `entry` (an until-section's entry) stop ON it — the caller applies that pose, then ends the run.
 */
export function stepAlong(s: number, ds: number, length: number, entry?: number): { s: number; arriving: boolean } {
  const next = Math.min(length, s + ds);
  if (entry !== undefined && next >= entry) return { s: Math.min(entry, length), arriving: true };
  return { s: next, arriving: false };
}

/**
 * The until-section arrival, in two halves: the SIM step that clamps onto the entry calls `arrive()` (and the driver
 * then holds the player there with zero velocity), and each RENDERED frame passes the interpolated feet to `observe()`;
 * the run counts as reached on the first frame whose drawn player stands at the entry (within `tol` m, x/z) — never on
 * a frame that still shows the approach.
 */
export class EntryArrival {
  pending = false;
  reached = false;
  constructor(
    readonly at: { x: number; z: number },
    readonly tol = 0.05,
  ) {}
  arrive(): void {
    this.pending = true;
  }
  /** A rendered frame: true once the drawn feet are at the entry (sticky). */
  observe(feet: { x: number; z: number }): boolean {
    if (this.pending && !this.reached && Math.hypot(feet.x - this.at.x, feet.z - this.at.z) <= this.tol) this.reached = true;
    return this.reached;
  }
}

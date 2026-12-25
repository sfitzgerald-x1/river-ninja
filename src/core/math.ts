// Small math helpers shared by every module. Owned by the captain (src/core/**).
// World convention (see contract.ts): meters, right-handed, +Y UP. Yaw 0 faces +Z; yaw grows counter-clockwise seen from above.

export interface Vec2 {
  x: number;
  y: number;
}
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
/** Axis-aligned box in world space. */
export interface Box3 {
  min: Vec3;
  max: Vec3;
}

// ---------------------------------------------------------------------------- scalars
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const sign = (v: number): -1 | 0 | 1 => (v > 0 ? 1 : v < 0 ? -1 : 0);
/** Frame-rate independent exponential approach of `a` toward `b` with rate `k` per second. */
export const damp = (a: number, b: number, k: number, dt: number): number => b + (a - b) * Math.exp(-k * dt);
/** Move `a` toward `b` by at most `step`. */
export const approach = (a: number, b: number, step: number): number => (a < b ? Math.min(a + step, b) : Math.max(a - step, b));
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Normalise an angle to (-PI, PI]. */
export const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
/** Shortest signed difference b - a between two angles. */
export const angleDiff = (a: number, b: number): number => wrapAngle(b - a);
/** Exponential approach for angles (takes the short way round). */
export const dampAngle = (a: number, b: number, k: number, dt: number): number => a + angleDiff(a, b) * (1 - Math.exp(-k * dt));

// ---------------------------------------------------------------------------- Vec2 (used for x/z ground-plane math too)
export const v2 = (x = 0, y = 0): Vec2 => ({ x, y });
export const len2 = (a: Vec2): number => Math.hypot(a.x, a.y);
export const norm2 = (a: Vec2): Vec2 => {
  const l = Math.hypot(a.x, a.y);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
};

// ---------------------------------------------------------------------------- Vec3
export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const copy3 = (a: Vec3): Vec3 => ({ x: a.x, y: a.y, z: a.z });
export const add3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale3 = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const addScaled3 = (a: Vec3, b: Vec3, s: number): Vec3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const len3 = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const dist3 = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Horizontal (x/z) distance. */
export const distXZ = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
export const lenXZ = (a: Vec3): number => Math.hypot(a.x, a.z);
export const norm3 = (a: Vec3): Vec3 => {
  const l = Math.hypot(a.x, a.y, a.z);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 0 };
};
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });

/** Unit forward vector for a yaw (0 = +Z, PI/2 = +X). */
export const forwardFromYaw = (yaw: number): Vec3 => ({ x: Math.sin(yaw), y: 0, z: Math.cos(yaw) });
/** Unit right vector for a yaw, as seen by someone facing forwardFromYaw(yaw) with +Y up (yaw 0 → right = -X). */
export const rightFromYaw = (yaw: number): Vec3 => ({ x: -Math.cos(yaw), y: 0, z: Math.sin(yaw) });
/** Yaw of a horizontal direction (inverse of forwardFromYaw). */
export const yawOf = (dir: Vec3): number => Math.atan2(dir.x, dir.z);
/** Direction from yaw + pitch (pitch > 0 looks up). */
export const dirFromYawPitch = (yaw: number, pitch: number): Vec3 => {
  const c = Math.cos(pitch);
  return { x: Math.sin(yaw) * c, y: Math.sin(pitch), z: Math.cos(yaw) * c };
};

// ---------------------------------------------------------------------------- Box3
export const box3 = (minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): Box3 => ({
  min: { x: minX, y: minY, z: minZ },
  max: { x: maxX, y: maxY, z: maxZ },
});
/** Box from a bottom-center point and size (handy for buildings / props). */
export const boxAt = (cx: number, bottomY: number, cz: number, sx: number, sy: number, sz: number): Box3 =>
  box3(cx - sx / 2, bottomY, cz - sz / 2, cx + sx / 2, bottomY + sy, cz + sz / 2);
export const boxesOverlap = (a: Box3, b: Box3): boolean =>
  a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
export const boxContains = (b: Box3, p: Vec3): boolean =>
  p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
export const boxContainsXZ = (b: Box3, x: number, z: number): boolean => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z;
export const boxCenter = (b: Box3): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
export const boxSize = (b: Box3): Vec3 => ({ x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z });
export const inflateBox = (b: Box3, d: number): Box3 => box3(b.min.x - d, b.min.y - d, b.min.z - d, b.max.x + d, b.max.y + d, b.max.z + d);
/** Closest point on/in a box to p. */
export const closestPointOnBox = (b: Box3, p: Vec3): Vec3 => ({
  x: clamp(p.x, b.min.x, b.max.x),
  y: clamp(p.y, b.min.y, b.max.y),
  z: clamp(p.z, b.min.z, b.max.z),
});
export const sphereOverlapsBox = (c: Vec3, r: number, b: Box3): boolean => {
  const q = closestPointOnBox(b, c);
  return (q.x - c.x) ** 2 + (q.y - c.y) ** 2 + (q.z - c.z) ** 2 <= r * r;
};

/** Segment (o → o+d, t in [0,1]) vs box slab test. Returns entry t and face normal, or null. t=0 + zero normal when o is inside. */
export function segmentBox(o: Vec3, d: Vec3, b: Box3): { t: number; normal: Vec3 } | null {
  let tmin = 0;
  let tmax = 1;
  const n: Vec3 = { x: 0, y: 0, z: 0 };
  const axes: ('x' | 'y' | 'z')[] = ['x', 'y', 'z'];
  for (const ax of axes) {
    const od = d[ax];
    const oo = o[ax];
    if (Math.abs(od) < 1e-12) {
      if (oo < b.min[ax] || oo > b.max[ax]) return null;
      continue;
    }
    let t1 = (b.min[ax] - oo) / od;
    let t2 = (b.max[ax] - oo) / od;
    let s = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      n.x = n.y = n.z = 0;
      n[ax] = s;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  return { t: tmin, normal: n };
}

/** Zero-alloc segment (o → o+d, t in [0,1]) vs box (optionally padded by `pad` on every side).
 *  Returns entry t in [0, 1] (0 when o is inside), or -1 on miss or an inverted box (b.min - pad > b.max + pad).
 *  Bit-identical to `segmentBox(o, d, pad ? inflateBox(b, pad) : b)?.t ?? -1` for every non-inverted box. */
export function segmentBoxT(o: Vec3, d: Vec3, b: Box3, pad = 0): number {
  let tmin = 0;
  let tmax = 1;
  for (let k = 0; k < 3; k++) {
    const od = k === 0 ? d.x : k === 1 ? d.y : d.z;
    const oo = k === 0 ? o.x : k === 1 ? o.y : o.z;
    const lo = (k === 0 ? b.min.x : k === 1 ? b.min.y : b.min.z) - pad;
    const hi = (k === 0 ? b.max.x : k === 1 ? b.max.y : b.max.z) + pad;
    if (lo > hi) return -1;
    if (Math.abs(od) < 1e-12) {
      if (oo < lo || oo > hi) return -1;
      continue;
    }
    let t1 = (lo - oo) / od;
    let t2 = (hi - oo) / od;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  return tmin;
}

// ---------------------------------------------------------------------------- RNG
/** Deterministic seeded RNG (mulberry32). Use for anything that must be reproducible (world gen, brush jitter). */
export class Rng {
  private s: number;
  constructor(seed = 0x9e3779b9) {
    this.s = seed >>> 0;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }
  int(lo: number, hiInclusive: number): number {
    return Math.floor(this.range(lo, hiInclusive + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}

/** Stable hash of an integer/string to [0,1) — per-entity visual jitter without storing state. */
export const hash01 = (n: number | string): number => {
  let h = 2166136261;
  const s = String(n);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
};

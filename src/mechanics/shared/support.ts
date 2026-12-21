// REST SUPPORT and the WORLD STAMP (the Mechanics Lead's rules; written by the enemies coder, agreed with the bandit
// coder; this directory is the Lead's and the Lead reads it at the gate).
//
// RULE 1, SUPPORT IS DECIDED EXACTLY FROM THE GEOMETRY (no sampling). A body's footprint is the square the physics uses:
// its x and z ± radius. Its support is one of:
//   'solids'  — the union of the TOP FACES of STATIC solids whose top lies within BAND (2 cm) of its feet COVERS THE WHOLE
//               SQUARE: each such top's rectangle is subtracted from the square and the remainder is empty (to TOL, 1 mm).
//               A flush seam between two slabs is covered; a gap, an edge 1 cm inside the square or a step is not. A
//               cylinder's top covers a remainder rectangle only when the whole rectangle lies inside its disc.
//   'terrain' — no solid's top within the band intersects the square: the heightfield carries it. Its feet stand on the
//               grounding's own rule (the highest terrain at the centre and the four corners at 0.9 R — PhysicsWorld's
//               groundUnder), and NOTHING ELSE is asked: terrain is continuous and static, so "grounded and still" is the
//               whole test (no slope arithmetic: a still body on a 49° slope is supported; one the game would slide is
//               not still).
//   'mixed'   — part on solid tops, the rest on terrain flush with its feet. NOT supported (the Lead's ruling; counted).
//   'none'    — anything else: over a gap or an edge, on a step, on or touching a DYNAMIC solid (a dynamic top within the
//               band that meets the square, or any dynamic solid within TOUCH of its body), or feet off their ground.
// `restSupport` is true for 'solids' and 'terrain'. The class adds its own "grounded and still for its settle time".
//
// RULE 2, WorldStamp: the world's collision state is (PhysicsWorld.dynamicVersion, the level's solid count). The stamp
// is GLOBAL: ANY collision change (a gate or seal set, a solid added) reaches every sleeping or held body. A body that
// is still SUPPORTED with its body box free of solids in the changed world re-marks its stamp without an update (the
// change did not touch it, so nothing of it is visible); one that is not takes ONE full update, at any distance, before
// it may sleep or hold again. Cost: one exact support check per sleeper per change (cached: see SupportCache), and a full
// update only for the bodies the change reached.
//
// Allocation: none per check — the solid query uses a scratch list and the rectangle subtraction a fixed pool. A verdict
// is cached on (position, radius, world stamp): a refused, stationary body does not query again until it moves or the
// world changes.
import type { SimContext, Solid } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';

/** m: a solid top within this of the feet carries them. */
export const BAND = 0.02;
/** m: remainder pieces thinner than this are empty. */
export const TOL = 0.001;
/** m: a dynamic solid this close to the body refuses it (it could push it). */
export const TOUCH = 0.05;

export type SupportKind = 'solids' | 'terrain' | 'mixed' | 'none';

// ---- scratch (module-level, reused: no allocation per check)
const scratch: Solid[] = [];
const qBox = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } } as Box3;
const POOL = 64;
let bufA = new Float64Array(POOL * 4);
let bufB = new Float64Array(POOL * 4);

type Counted = { queryInto?: (b: Box3, out: Solid[]) => number; querySolids(b: Box3): Solid[] };
/** All solids overlapping `b` into `scratch`; returns how many. (PhysicsWorld's counted query when it is reachable;
 *  the allocating public query otherwise.) */
function query(ctx: SimContext, b: Box3): number {
  const ph = ctx.physics as unknown as Counted;
  if (typeof ph.queryInto === 'function') return ph.queryInto.call(ph, b, scratch);
  const list = ph.querySolids(b);
  for (let i = 0; i < list.length; i++) scratch[i] = list[i];
  return list.length;
}

function isDynamic(ctx: SimContext, s: Solid): boolean {
  const d = ctx.physics.dynamicSolids();
  for (let i = 0; i < d.length; i++) if (d[i] === s) return true;
  return false;
}

/** The grounding's own terrain top under the footprint (centre and four corners at 0.9 R). */
function terrainTop(ctx: SimContext, x: number, z: number, r: number): number {
  const ph = ctx.physics;
  const r9 = r * 0.9;
  return Math.max(ph.terrainHeight(x, z), ph.terrainHeight(x - r9, z - r9), ph.terrainHeight(x + r9, z - r9), ph.terrainHeight(x - r9, z + r9), ph.terrainHeight(x + r9, z + r9));
}

/**
 * Subtract rectangle [c0, c1] × [d0, d1] from the `n` rectangles in `src` (x0, x1, z0, z1 each) into `dst`; returns the
 * new count, or -1 if the pool would overflow (the caller refuses: conservative).
 */
let outBuf: Float64Array = bufB;
let outN = 0;
/** Append a remainder piece (dropped when thinner than TOL); false if the pool is full. */
function put(a0: number, a1: number, b0: number, b1: number): boolean {
  if (a1 - a0 <= TOL || b1 - b0 <= TOL) return true;
  if (outN >= POOL) return false;
  const k = outN * 4;
  outBuf[k] = a0;
  outBuf[k + 1] = a1;
  outBuf[k + 2] = b0;
  outBuf[k + 3] = b1;
  outN++;
  return true;
}
function subtractRect(src: Float64Array, n: number, dst: Float64Array, c0: number, c1: number, d0: number, d1: number): number {
  outBuf = dst;
  outN = 0;
  for (let i = 0; i < n; i++) {
    const a0 = src[i * 4], a1 = src[i * 4 + 1], b0 = src[i * 4 + 2], b1 = src[i * 4 + 3];
    if (c1 <= a0 || c0 >= a1 || d1 <= b0 || d0 >= b1) {
      if (!put(a0, a1, b0, b1)) return -1;
      continue;
    }
    const x0 = Math.max(a0, c0), x1 = Math.min(a1, c1);
    if (!put(a0, x0, b0, b1)) return -1; // left strip
    if (!put(x1, a1, b0, b1)) return -1; // right strip
    if (!put(x0, x1, b0, Math.max(b0, d0))) return -1; // near strip
    if (!put(x0, x1, Math.min(b1, d1), b1)) return -1; // far strip
  }
  return outN;
}

/** Drop every rectangle that lies wholly inside the disc (cx, cz, rad); returns the new count. */
function subtractDisc(src: Float64Array, n: number, dst: Float64Array, cx: number, cz: number, rad: number): number {
  let m = 0;
  const r2 = rad * rad;
  for (let i = 0; i < n; i++) {
    const a0 = src[i * 4], a1 = src[i * 4 + 1], b0 = src[i * 4 + 2], b1 = src[i * 4 + 3];
    const fx = Math.max(Math.abs(a0 - cx), Math.abs(a1 - cx));
    const fz = Math.max(Math.abs(b0 - cz), Math.abs(b1 - cz));
    if (fx * fx + fz * fz <= r2 + 1e-9) continue; // its farthest corner is inside: covered
    dst[m * 4] = a0;
    dst[m * 4 + 1] = a1;
    dst[m * 4 + 2] = b0;
    dst[m * 4 + 3] = b1;
    m++;
  }
  return m;
}

/** RULE 1: what carries a body with its feet at `feet`, of this radius, body box `body` (its world bounds)? */
export function supportKind(ctx: SimContext, feet: Vec3, radius: number, body: Box3): SupportKind {
  const sx0 = feet.x - radius, sx1 = feet.x + radius, sz0 = feet.z - radius, sz1 = feet.z + radius;
  // every solid in the band's slab of space over the square, plus TOUCH round the body for dynamics
  qBox.min.x = Math.min(sx0, body.min.x) - TOUCH;
  qBox.max.x = Math.max(sx1, body.max.x) + TOUCH;
  qBox.min.z = Math.min(sz0, body.min.z) - TOUCH;
  qBox.max.z = Math.max(sz1, body.max.z) + TOUCH;
  qBox.min.y = Math.min(feet.y - BAND, body.min.y) - TOUCH;
  qBox.max.y = Math.max(feet.y + BAND, body.max.y) + TOUCH;
  const n = query(ctx, qBox);
  let src = bufA, dst = bufB;
  src[0] = sx0;
  src[1] = sx1;
  src[2] = sz0;
  src[3] = sz1;
  let rem = 1;
  let tops = 0;
  for (let i = 0; i < n; i++) {
    const s = scratch[i];
    const q = s.box;
    if (isDynamic(ctx, s)) {
      // any dynamic solid within TOUCH of the body refuses it; a dynamic top in the band meeting the square refuses it
      if (q.min.x < body.max.x + TOUCH && q.max.x > body.min.x - TOUCH && q.min.y < body.max.y + TOUCH && q.max.y > body.min.y - TOUCH && q.min.z < body.max.z + TOUCH && q.max.z > body.min.z - TOUCH) return 'none';
      if (Math.abs(q.max.y - feet.y) <= BAND && q.min.x <= sx1 && q.max.x >= sx0 && q.min.z <= sz1 && q.max.z >= sz0) return 'none';
      continue;
    }
    if (Math.abs(q.max.y - feet.y) > BAND) continue; // not a top at its feet
    if (q.max.x - TOL <= sx0 || q.min.x + TOL >= sx1 || q.max.z - TOL <= sz0 || q.min.z + TOL >= sz1) continue; // does not meet the square
    tops++;
    if (rem === 0) continue;
    const m =
      s.shape === 'cylinder'
        ? subtractDisc(src, rem, dst, (q.min.x + q.max.x) / 2, (q.min.z + q.max.z) / 2, (q.max.x - q.min.x) / 2)
        : subtractRect(src, rem, dst, q.min.x, q.max.x, q.min.z, q.max.z);
    if (m < 0) return 'none';
    rem = m;
    const t = src;
    src = dst;
    dst = t;
  }
  bufA = src;
  bufB = dst;
  if (tops === 0) return Math.abs(terrainTop(ctx, feet.x, feet.z, radius) - feet.y) <= BAND ? 'terrain' : 'none';
  if (rem === 0) return 'solids';
  // the uncovered part: flush terrain under it (mixed) or nothing (an edge, a gap, a step)
  const cx = (src[0] + src[1]) / 2, cz = (src[2] + src[3]) / 2;
  return Math.abs(ctx.physics.terrainHeight(cx, cz) - feet.y) <= BAND ? 'mixed' : 'none';
}

/** RULE 1 as a yes / no. */
export function restSupport(ctx: SimContext, feet: Vec3, radius: number, body: Box3): boolean {
  const k = supportKind(ctx, feet, radius, body);
  return k === 'solids' || k === 'terrain';
}

/** Is the body's box (lifted 1 cm off its feet) free of every solid? */
export function bodyFree(ctx: SimContext, body: Box3): boolean {
  qBox.min.x = body.min.x;
  qBox.max.x = body.max.x;
  qBox.min.y = body.min.y + 0.01;
  qBox.max.y = body.max.y;
  qBox.min.z = body.min.z;
  qBox.max.z = body.max.z;
  return query(ctx, qBox) === 0;
}

/** RULE 2: the world (dynamic-solid version, level solid count) a body last fully updated in, grounded. */
export class WorldStamp {
  private version = NaN;
  private count = -1;
  /** At the end of a full update in which the body is grounded (or when a changed world is checked not to touch it). */
  mark(ctx: SimContext): void {
    this.version = ctx.physics.dynamicVersion();
    this.count = ctx.level.solids.length;
  }
  /** Has the world changed since the mark (or was it never marked)? */
  changed(ctx: SimContext): boolean {
    return ctx.physics.dynamicVersion() !== this.version || ctx.level.solids.length !== this.count;
  }
}

/** A cached support verdict: re-checked only when the body moved (or its radius changed) or the world changed. */
export class SupportCache {
  private x = NaN;
  private y = NaN;
  private z = NaN;
  private r = NaN;
  private version = NaN;
  private count = -1;
  private kind: SupportKind = 'none';
  /** Checks run (tests, meters). */
  checks = 0;
  check(ctx: SimContext, feet: Vec3, radius: number, body: Box3): SupportKind {
    const v = ctx.physics.dynamicVersion();
    const c = ctx.level.solids.length;
    if (feet.x === this.x && feet.y === this.y && feet.z === this.z && radius === this.r && v === this.version && c === this.count) return this.kind;
    this.checks++;
    this.kind = supportKind(ctx, feet, radius, body);
    this.x = feet.x;
    this.y = feet.y;
    this.z = feet.z;
    this.r = radius;
    this.version = v;
    this.count = c;
    return this.kind;
  }
  /** The last verdict (tests, meters). */
  last(): SupportKind {
    return this.kind;
  }
  ok(ctx: SimContext, feet: Vec3, radius: number, body: Box3): boolean {
    const k = this.check(ctx, feet, radius, body);
    return k === 'solids' || k === 'terrain';
  }
}

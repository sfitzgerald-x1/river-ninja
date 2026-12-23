// CANE SIGHT (test-only helper; the Mechanics Lead's db5dc50e point 3): can he SEE a hunt mark through World Art's
// dense canes? The canes are render-only (not physics solids), so `physics.lineOfSight` never sees them; this helper
// models each cane as a stem and tests a sight line against them, so a mark's visibility can be counted and re-counted
// against whatever VFX / World Art build. Pure: no three, no render import — the caller supplies the roots.
//
// THE ROOTS: World Art's stand, `plantFloor(level, hunt, new Heightfield(level.terrain), new WalkingPaths(level.paths,
// level.solids, hunt)).roots` (src/render/world/forestFloor.ts; hunt = huntFloor(level)): a Float32Array of
// [x, y, z, r] per cane, about one per square metre of free cane ground inside the hunt's bounds (off the trails, the
// clearings, the glades, solids, water and slopes over 35°). r ∈ [0, 1) is the cane's own random.
// THE STEM (forestCanes' vertex shader): base radius mix(0.054, 0.115, r) m, narrowing linearly by 42 % to its top;
// height 6.6 + 5.8·fract(17.3 r) m (6.6–12.4 m). LEAF SPRAYS ARE NOT MODELLED (they can only hide more): every count
// made with this helper is an upper bound on what he sees.
import type { Vec3 } from '../../core/math';

export const CANE_STEM = { baseMin: 0.054, baseMax: 0.115, taper: 0.42, hMin: 6.6, hSpan: 5.8, hFreq: 17.3 } as const;

export interface CaneGrid {
  roots: Float32Array;
  /** 2 m cells → indices into roots (multiples of 4) */
  cells: Map<string, number[]>;
  count: number;
}

const CELL = 2;
const key = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

export function caneGrid(roots: Float32Array): CaneGrid {
  const cells = new Map<string, number[]>();
  for (let i = 0; i < roots.length; i += 4) {
    const k = key(roots[i], roots[i + 2]);
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(i);
  }
  return { roots, cells, count: roots.length / 4 };
}

/** The stem's radius at height `y` above its root, or null above its top / below its root. */
export function stemRadius(r: number, above: number): number | null {
  const h = CANE_STEM.hMin + CANE_STEM.hSpan * ((r * CANE_STEM.hFreq) % 1);
  const t = above / h;
  if (t < 0 || t > 1) return null;
  return (CANE_STEM.baseMin + (CANE_STEM.baseMax - CANE_STEM.baseMin) * r) * (1 - t * CANE_STEM.taper);
}

/** Does the segment a → b pass through a cane stem (XZ distance below the stem's radius at the segment's height there)?
 *  A stem exactly at either end point (t ≤ 1e-6 or ≥ 1 − 1e-6) is that point's own and does not block. */
export function caneBlocks(g: CaneGrid, a: Vec3, b: Vec3): boolean {
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1e-9, len = Math.sqrt(L2);
  const seen = new Set<number>();
  for (let s = 0; s <= len + CELL; s += 1) {
    const t0 = Math.min(1, s / len), cx = a.x + dx * t0, cz = a.z + dz * t0;
    const gx0 = Math.floor(cx / CELL), gz0 = Math.floor(cz / CELL);
    for (let gx = gx0 - 1; gx <= gx0 + 1; gx++)
      for (let gz = gz0 - 1; gz <= gz0 + 1; gz++)
        for (const i of g.cells.get(`${gx},${gz}`) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const rx = g.roots[i], ry = g.roots[i + 1], rz = g.roots[i + 2], r = g.roots[i + 3];
          const t = Math.max(0, Math.min(1, ((rx - a.x) * dx + (rz - a.z) * dz) / L2));
          if (t <= 1e-6 || t >= 1 - 1e-6) continue;
          const rad = stemRadius(r, a.y + (b.y - a.y) * t - ry);
          if (rad !== null && Math.hypot(a.x + dx * t - rx, a.z + dz * t - rz) < rad) return true;
        }
  }
  return false;
}

/** In his ±60° facing cone (yaw 0 faces +Z), seen from `from`. */
export function inFacingCone(from: Vec3, to: Vec3, yaw: number, halfDeg = 60): boolean {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
  return (dx * fx + dz * fz) / d >= Math.cos((halfDeg * Math.PI) / 180);
}

/**
 * THE COUNT used for the 40 + 10 + 10 marks (seed 1; the sprinter, the walker on the lit trail, the off-trail wanderer):
 * sampled on each hunt member's `teleport` 'appear' event (its marked arrival; `to` = the arrival point, the hunter's
 * feet), at that event's step:
 *   · THE LINE: from the arrival point `to` to HIS COMMITTED POINT C = his feet + his horizontal velocity × 0.8 s when
 *     he moves at ≥ 8.5 m/s (the led cut's own commit), else his feet; sampled every 0.5 m (both ends included), each
 *     sample at the ground height there + 0.05 m. NOT A PUBLISHED SHAPE: the hunt publishes no line for an ordinary
 *     cut; this is the stretch of ground between the arrival and where the cut will land.
 *   · THE CHEST: the arrival point + 1.0 m up.
 *   · FROM: his HEAD (the centre of his body box, its top − 0.15 m) and the game's CAMERA (ThirdPersonCamera's position
 *     on that step).
 *   · SEEN: a point is seen from an origin if it is inside his ±60° facing cone (his yaw, from that origin), the
 *     physics raycast origin → point hits nothing (terrain, solids), and `caneBlocks` is false. "Ground seen" = AT
 *     LEAST ONE line sample seen; "chest seen" = the chest point seen.
 * `clear` is the caller's physics test (e.g. (a, b) => !physics.raycast(a, b)).
 */
export function markSight(
  g: CaneGrid,
  clear: (a: Vec3, b: Vec3) => boolean,
  from: Vec3,
  yaw: number,
  line: readonly Vec3[],
  chest: Vec3,
): { ground: boolean; chest: boolean } {
  const ok = (q: Vec3) => inFacingCone(from, q, yaw) && clear(from, q) && !caneBlocks(g, from, q);
  return { ground: line.some(ok), chest: ok(chest) };
}

/** The line's samples for `markSight` (every 0.5 m from the arrival `m` to his committed point `c`, ground + 0.05). */
export function markLine(m: Vec3, c: { x: number; z: number }, groundY: (x: number, z: number) => number): Vec3[] {
  const L = Math.hypot(c.x - m.x, c.z - m.z), steps = Math.max(1, Math.round(L / 0.5));
  const out: Vec3[] = [];
  for (let k = 0; k <= steps; k++) {
    const x = m.x + ((c.x - m.x) * k) / steps, z = m.z + ((c.z - m.z) * k) / steps;
    out.push({ x, y: groundY(x, z) + 0.05, z });
  }
  return out;
}

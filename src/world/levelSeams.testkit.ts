// TEST HELPER: LEVEL SEAMS. Where does ground he can walk on, or a top he can stand on, end level (within a step) with a top that sheds him
// (`Solid.slideTop`)? A player who only holds forward is let on to it and shed again, and shakes on the spot (found in the palace's gorge:
// its fill, level with the run-rocks). It judges the shape only, not whether he ever comes there.
//
// Every edge of every shedding top is tried each half metre: what he would stand on 0.4 m outside it (or 0.7 m, across a gap his body does not
// fall through) is no more than a step higher or lower,
// does not shed him itself, and there is room for him over both. Half a metre of such an edge, in all, is a seam.
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { isUnstandableTop } from '../mechanics/shared/kinematics';

/** the `tag` of a seam's `b` where it is the terrain (its `id` is null) */
export const GROUND = 'the ground';
/** m: what he walks up or down without a jump */
const STEP = 0.4;
/** m along an edge: how far apart the places tried are, and the shortest seam reported */
const EVERY = 0.5;
/** m from the edge: the places tried outside it, the nearest that is level counts, and the one on the shedding top */
const OUTS = [0.4, 0.7] as const;
const OUT = OUTS[1];
const IN = 0.3;
/** degrees: steeper ground is not walked on */
const STEEPEST = 45;

export interface SeamPiece {
  /** null: the terrain */
  id: number | null;
  /** its tag, or its material if it has none */
  tag: string;
}
export interface LevelSeam {
  /** "<a's tag> beside <b's tag>" */
  kind: string;
  /** the top that sheds him */
  a: SeamPiece;
  /** what he stands on, at `at` (one edge may run along several pieces with the same tag: they make one seam, and this is the first) */
  b: SeamPiece;
  /** where he stands: the first place found along the edge, 0.4 or 0.7 m outside it */
  at: { x: number; y: number; z: number };
  /** m: the height of the shedding top, and of what he stands on at `at` */
  aY: number;
  bY: number;
  /** m along this one edge of `a` */
  length: number;
}
/** a box in x and z (a `Box3` will do) */
export interface SeamRegion {
  min: { x: number; z: number };
  max: { x: number; z: number };
}
/** a pair that may stay: `a` the shedding top's tag, `b` that of what he stands on (`GROUND` for the terrain); exact names */
export interface AcceptedSeam {
  a: string;
  b: string;
  why: string;
}

/**
 * One entry for each edge of a shedding top and each kind of piece along it. `region` keeps the seams with at least one place in it; their
 * length is still the whole seam's. With `accepted`, those pairs are dropped, and `unused` holds the entries that matched no seam of this
 * call (so with a `region`, also those whose seams all lie outside it).
 */
export function levelSeams(level: Level, region?: SeamRegion): LevelSeam[];
export function levelSeams(level: Level, region: SeamRegion | undefined, accepted: readonly AcceptedSeam[]): { seams: LevelSeam[]; unused: AcceptedSeam[] };
export function levelSeams(level: Level, region?: SeamRegion, accepted?: readonly AcceptedSeam[]): LevelSeam[] | { seams: LevelSeam[]; unused: AcceptedSeam[] } {
  const found = findSeams(level, region);
  if (!accepted) return found;
  const fits = (e: AcceptedSeam, s: LevelSeam) => e.a === s.a.tag && e.b === s.b.tag;
  return {
    seams: found.filter((s) => !accepted.some((e) => fits(e, s))),
    unused: accepted.filter((e) => !found.some((s) => fits(e, s))),
  };
}

const nameOf = (s: Solid): string => s.tag ?? s.material;

function findSeams(level: Level, region: SeamRegion | undefined): LevelSeam[] {
  const ph = new PhysicsWorld(level);
  const seams: LevelSeam[] = [];
  /** room for him with his feet at y */
  const free = (x: number, y: number, z: number) => ph.isFree(box3(x - 0.3, y + 0.05, z - 0.3, x + 0.3, y + 1.7, z + 0.3));
  const inRegion = (x: number, z: number) => !region || (x >= region.min.x && x <= region.max.x && z >= region.min.z && z <= region.max.z);
  for (const s of level.solids) {
    if (!s.slideTop) continue;
    const b = s.box;
    const top = b.max.y;
    // (no place tried is further than OUT from its box)
    if (region && (b.max.x + OUT < region.min.x || b.min.x - OUT > region.max.x || b.max.z + OUT < region.min.z || b.min.z - OUT > region.max.z)) continue;
    const near = level.solids.filter(
      (q) =>
        q !== s && q.box.max.x > b.min.x - OUT && q.box.min.x < b.max.x + OUT && q.box.max.z > b.min.z - OUT && q.box.min.z < b.max.z + OUT &&
        q.box.max.y > top - STEP - 0.01 && q.box.max.y < top + STEP + 0.01,
    );
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const from = nx ? b.min.z : b.min.x;
      const len = nx ? b.max.z - b.min.z : b.max.x - b.min.x;
      const n = Math.max(1, Math.round(len / EVERY));
      /** by kind: how many places, and the first of them in the region */
      const hits = new Map<string, { places: number; first: Omit<LevelSeam, 'length'> | null }>();
      for (let i = 0; i < n; i++) {
        const t = from + ((i + 0.5) / n) * len;
        const x = nx ? (nx > 0 ? b.max.x : b.min.x) : t;
        const z = nx ? t : nz > 0 ? b.max.z : b.min.z;
        const ix = x - nx * IN, iz = z - nz * IN;
        for (const out of OUTS) {
        const ox = x + nx * out, oz = z + nz * out;
        // what he stands on outside: the highest near top there, unless the terrain is over it
        let on: Solid | null = null;
        for (const q of near) if (ox > q.box.min.x && ox < q.box.max.x && oz > q.box.min.z && oz < q.box.max.z && (!on || q.box.max.y > on.box.max.y)) on = q;
        const ground = ph.terrainHeight(ox, oz);
        if (on && on.box.max.y < ground) on = null;
        const y = on ? on.box.max.y : ground;
        if (Math.abs(y - top) > STEP) continue;
        if (on ? isUnstandableTop(on) : ph.terrain.slopeDeg(ox, oz) > STEEPEST) continue;
        if (!free(ox, y, oz) || !free(ix, Math.max(top, y), iz)) continue;
        const piece: SeamPiece = on ? { id: on.id, tag: nameOf(on) } : { id: null, tag: GROUND };
        const kind = `${nameOf(s)} beside ${piece.tag}`;
        const h = hits.get(kind) ?? { places: 0, first: null };
        h.places++;
        if (!h.first && inRegion(ox, oz)) h.first = { kind, a: { id: s.id, tag: nameOf(s) }, b: piece, at: { x: ox, y, z: oz }, aY: top, bY: y };
        hits.set(kind, h);
        break; // (this place along the edge is counted once)
        }
      }
      for (const h of hits.values()) {
        const length = (h.places * len) / n;
        if (h.first && length >= EVERY) seams.push({ ...h.first, length });
      }
    }
  }
  return seams;
}

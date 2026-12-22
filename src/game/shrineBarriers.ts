// Shrines and barriers: which standing places near a resume shrine lie on the FAR SIDE of a wall, a gate, a floor or a
// cliff from it. Owned by the captain. Pure (a level in, records out); the game never runs it: the level tests do.
//
// WHY: a shrine is a resume point. Taken from the wrong side of a barrier, a death puts the player past that barrier. The
// reach rule (`shrineInReach`) refuses such a place while the barrier stands; the level rule here (`shrineBarrierProblems`)
// keeps shrines away from barriers in the first place, so nothing hangs on one sight line.
//
// THE FAR SIDE is judged by walking, not by sight: a flood of the places a body can stand, run backwards from the shrine
// over LOCAL ground (within FLOOD_R of it). Each link is a step, an easy hop up (HOP) or any drop; a body fits all along it.
// A place near the shrine that the flood does not hold has no local way to it. Every gate counts as SHUT: the forts' gates,
// their seals and the barred gates' bars.
import type { Checkpoint, Level, Solid } from '../core/contract';
import { MAX_WALK_SLOPE_DEG } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { SHRINE_CHEST, shrineInReach, shrinesOf } from './resume';

/** No standing place on the far side of a barrier within this of a shrine (m, horizontal). */
export const BARRIER_CLEAR = 5;
/** The flood's ground around the shrine (m), its grid (m), an easy hop up and across (m). */
const FLOOD_R = 14, CELL = 0.25, HOP = 1.25, STRIDE = 4;
/** The body (the player's), lifted by one step so a stair's next tread doesn't block it. */
const BODY = { r: 0.35, h: 1.7, step: 0.45 };
/** A far patch smaller than this (m²) is a post's or a boulder's top, not the other side of anything. */
const MIN_PATCH = 1.5;
/** How far above and below the shrine surfaces are looked for (m). */
const BAND = 12;

export type BarrierKind = 'gate' | 'wall' | 'floor' | 'cliff';
export interface FarPatch {
  shrineId: number;
  shrine: string;
  kind: BarrierKind;
  /** the solid in the way (its tag), or 'terrain' */
  by: string;
  /** the patch's nearest place to the shrine: feet, its horizontal distance and its height over the shrine */
  at: Vec3;
  dist: number;
  dy: number;
  /** the patch's area within the radius (m²) */
  area: number;
  /** by the reach rule with every gate shut: does the shrine still count from any place of the patch? (its first such place) */
  counts: Vec3 | null;
}

/** The barred gates of a level that has them (`Level.barredGates` is not on every branch yet). */
type Barred = { barredGates?: { bar: Box3[] }[] };

/** Every gate of the level as a solid, shut. */
export function shutGates(level: Level): Solid[] {
  const boxes = [...(level.forts ?? []).flatMap((f) => [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]), ...((level as Barred).barredGates ?? []).flatMap((g) => g.bar)];
  return boxes.map((box, i): Solid => ({ id: 980_000 + i, box, material: 'wood', tag: 'gate', slideTop: true }));
}

interface Place { x: number; y: number; z: number; ix: number; iz: number }

/** Every place a body can stand on the grid within `radius` of `c`, by cell. */
function places(ph: PhysicsWorld, c: Vec3, radius: number): Map<string, Place[]> {
  const out = new Map<string, Place[]>();
  const n = Math.ceil(radius / CELL), minNormal = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
  for (let ix = -n; ix <= n; ix++)
    for (let iz = -n; iz <= n; iz++) {
      const x = c.x + ix * CELL, z = c.z + iz * CELL;
      if (Math.hypot(x - c.x, z - c.z) > radius) continue;
      const here: Place[] = [];
      let from = c.y + BAND;
      for (let k = 0; k < 12; k++) {
        const g = ph.groundHeight(x, z, from);
        if (!Number.isFinite(g.y) || g.y < c.y - BAND) break;
        const steep = !g.solid && ph.terrain.normal(x, z).y < minNormal;
        const box = { min: { x: x - BODY.r, y: g.y + BODY.step, z: z - BODY.r }, max: { x: x + BODY.r, y: g.y + BODY.h, z: z + BODY.r } };
        if (!steep && !g.solid?.slideTop && ph.isFree(box)) here.push({ x, y: g.y, z, ix, iz });
        if (!g.solid) break; // the terrain: nothing under it
        from = Math.min(g.y, g.solid.box.min.y) - 0.01;
      }
      if (here.length) out.set(`${ix},${iz}`, here);
    }
  return out;
}

const chest = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + SHRINE_CHEST, z: p.z });

/** May a body go from `a` to `b` (a step, an easy hop up, or a drop), with nothing between them? */
function links(ph: PhysicsWorld, a: Place, b: Place): boolean {
  const up = b.y - a.y;
  if (up > HOP) return false;
  // the hop's line runs at the higher end's height, so a drop's edge or a hop's lip is cleared and a wall is not
  const y = Math.max(a.y, b.y) + SHRINE_CHEST;
  return ph.lineOfSight({ x: a.x, y, z: a.z }, { x: b.x, y, z: b.z }) && ph.lineOfSight({ x: b.x, y, z: b.z }, { x: b.x, y: b.y + 0.6, z: b.z });
}

/** What stands between a far place and the shrine. */
function barrier(ph: PhysicsWorld, p: Place, c: Vec3): { kind: BarrierKind; by: string } {
  const hit = ph.raycast(chest(p), chest(c));
  if (!hit) return { kind: 'cliff', by: 'terrain' }; // in plain sight, but no way up or across
  if (!hit.solid) return { kind: 'cliff', by: 'terrain' };
  const s = hit.solid, by = s.tag ?? `solid ${s.id}`;
  if (s.tag === 'gate') return { kind: 'gate', by };
  // (a slab one of them stands on, with the other under it)
  const over = Math.max(p.y, c.y), under = Math.min(p.y, c.y);
  if (over - under >= 1.5 && s.box.max.y <= over + 0.1 && s.box.min.y >= under + 1) return { kind: 'floor', by };
  return { kind: 'wall', by };
}

/** The far-side patches within `radius` (m, horizontal) of each resume shrine, gates shut. */
export function farPatches(level: Level, radius = BARRIER_CLEAR): FarPatch[] {
  const ph = new PhysicsWorld(level);
  ph.setDynamicSolids(shutGates(level));
  return shrinesOf(level).flatMap((s) => shrinePatches(ph, s, radius));
}

function shrinePatches(ph: PhysicsWorld, s: Checkpoint, radius: number): FarPatch[] {
  const c = s.pos, cells = places(ph, c, FLOOD_R);
  const near = (p: Place, reach: number): Place[] => {
    const out: Place[] = [];
    for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) if ((dx || dz) && dx * dx + dz * dz <= reach * reach) out.push(...(cells.get(`${p.ix + dx},${p.iz + dz}`) ?? []));
    return out;
  };
  // the flood, backwards from the shrine: who can come here?
  const start: Place[] = [];
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (const p of cells.get(`${dx},${dz}`) ?? []) if (Math.abs(p.y - c.y) < 0.6) start.push(p);
  const home = new Set<Place>(start);
  for (const queue = [...start]; queue.length; ) {
    const b = queue.pop()!;
    for (const a of near(b, STRIDE)) if (!home.has(a) && links(ph, a, b)) { home.add(a); queue.push(a); }
  }
  // the rest near the shrine, in connected patches (two neighbours at about one height)
  const far = [...cells.values()].flat().filter((p) => !home.has(p) && Math.hypot(p.x - c.x, p.z - c.z) <= radius);
  const farSet = new Set(far), out: FarPatch[] = [];
  for (const p0 of far) {
    if (!farSet.delete(p0)) continue;
    const patch = [p0];
    for (let i = 0; i < patch.length; i++) for (const q of near(patch[i], 1)) if (farSet.has(q) && Math.abs(q.y - patch[i].y) < 0.6) { farSet.delete(q); patch.push(q); }
    const area = patch.length * CELL * CELL;
    if (area < MIN_PATCH) continue;
    const d = (p: Place) => Math.hypot(p.x - c.x, p.z - c.z);
    const best = patch.reduce((a, b) => (d(b) < d(a) ? b : a));
    const pt = (p: Place): Vec3 => ({ x: p.x, y: p.y, z: p.z });
    const counts = patch.find((p) => shrineInReach(p, s, ph));
    out.push({ shrineId: s.id, shrine: s.name ?? `shrine ${s.id}`, ...barrier(ph, best, c), at: pt(best), dist: d(best), dy: best.y - c.y, area, counts: counts ? pt(counts) : null });
  }
  return out.sort((a, b) => a.dist - b.dist);
}

/** THE LEVEL RULE: no resume shrine within BARRIER_CLEAR m of the far side of a barrier (every gate shut). */
export function shrineBarrierProblems(level: Level): string[] {
  return farPatches(level).map(
    (p) =>
      `shrine ${p.shrineId} '${p.shrine}': the far side of a ${p.kind} (${p.by}) is ${p.dist.toFixed(1)} m away at (${p.at.x.toFixed(1)}, ${p.at.y.toFixed(1)}, ${p.at.z.toFixed(1)}), ${p.dy >= 0 ? '+' : ''}${p.dy.toFixed(1)} m (≥ ${BARRIER_CLEAR})`,
  );
}

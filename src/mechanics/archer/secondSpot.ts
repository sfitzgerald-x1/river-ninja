// AN ARCHER's SECOND SPOT (EnemySpawn.secondSpot): the two pure helpers her walk there uses (the way's ground), and the level's check
// of an authored spot. The rule itself is in archer.ts ("THE SECOND SPOT").
import type { Level } from '../../core/contract';
import { BODY_SIZE, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { groundTop, hazardAt } from '../enemies';
import { innerSupport } from '../enemies/steer';
import { isUnstandableTop, onCapAt } from '../shared/kinematics';
import { MOVE } from '../shared/tuning';
import { ARCHER_AI } from './archer'; // (archer.ts imports this file too: read inside functions only, never while the module loads)

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

// ---------------------------------------------------------------- the way (archer.ts)
/** The straight line from her post to the spot, and the height of the ground every `ds` m of it. */
export interface Way {
  x0: number;
  z0: number;
  ux: number;
  uz: number;
  len: number;
  ds: number;
  ys: number[];
}
/** The ground along the line, followed from `from` (each height looked for from a step above the last: a roof over it is not on it). */
export function wayOf(phys: PhysicsWorld, from: Vec3, to: Vec3): Way {
  const len = distXZ(from, to);
  const n = Math.max(1, Math.ceil(len / 0.15));
  const ux = len > 0 ? (to.x - from.x) / len : 0;
  const uz = len > 0 ? (to.z - from.z) / len : 0;
  const ys: number[] = [];
  let y = from.y;
  for (let i = 0; i <= n; i++) {
    const s = (len * i) / n;
    y = innerSupport(phys, from.x + ux * s, from.z + uz * s, y + MOVE.stepHeight + 0.05);
    ys.push(y);
  }
  return { x0: from.x, z0: from.z, ux, uz, len, ds: len / n, ys };
}
/**
 * Is `p` (support height) on the way's ground: within `radius` m of the line in plan and within `dy` of the line's height beside it? The
 * height may be the line's up to WAY_REACH m along it: a body's footprint reaches the next tread before its centre does. The ground
 * beside a stair's lowest treads is a step or two below them, and so is not on it.
 */
export function onWay(w: Way, p: Vec3, radius: number, dy: number): boolean {
  const rx = p.x - w.x0;
  const rz = p.z - w.z0;
  const s = Math.max(0, Math.min(w.len, rx * w.ux + rz * w.uz));
  if (Math.hypot(rx - w.ux * s, rz - w.uz * s) > radius) return false;
  const last = w.ys.length - 1;
  const step = w.ds > 0 ? w.ds : 1;
  const hi = Math.min(last, Math.floor((s + WAY_REACH) / step));
  for (let i = Math.max(0, Math.ceil((s - WAY_REACH) / step)); i <= hi; i++) if (Math.abs(w.ys[i] - p.y) <= dy) return true;
  return false;
}
const WAY_REACH = 0.35;

// ---------------------------------------------------------------- the level's check
/** m: the search's cell, and how far round the box of both places it looks. */
const CELL = 0.25;
const MARGIN = 2;

/** One step of hers onto x / z from feet at `y`: the height she then stands at, or null (too high, too deep, no room, no place to stand). */
function stepOnto(phys: PhysicsWorld, y: number, x: number, z: number, radius: number): number | null {
  const from = y + MOVE.stepHeight + 0.05;
  const g = groundTop(phys, x, z, from);
  if (g.trunk || g.y - y > MOVE.stepHeight || y - g.y > ARCHER_AI.stepDown) return null;
  if (!g.solid && g.y > y + 0.05 && phys.terrain.normal(x, z).y < WALK_NORMAL_Y) return null;
  if (y - innerSupport(phys, x, z, from) > ARCHER_AI.stepDown) return null; // (never hanging over an edge)
  if (hazardAt(phys, { x, y: g.y, z }) || waterOver(phys, x, g.y, z) > MAX_WATER || onCapAt(phys, x, g.y, z, R, H)) return null;
  if (!phys.isFree(bodyBox({ pos: { x, y: g.y + 0.06, z }, radius, height: H - 0.1 }))) return null;
  return g.y;
}
const MAX_WATER = 0.05;
const waterOver = (phys: PhysicsWorld, x: number, y: number, z: number): number => {
  const w = phys.waterAt(x, z);
  return w ? w.surfaceY - y : 0;
};

/** Is there any way on foot from `a` to `b`: a search over CELL m cells in the box round both, her whole width clear? */
function reaches(phys: PhysicsWorld, a: Vec3, b: Vec3): boolean {
  const x0 = Math.min(a.x, b.x) - MARGIN, x1 = Math.max(a.x, b.x) + MARGIN;
  const z0 = Math.min(a.z, b.z) - MARGIN, z1 = Math.max(a.z, b.z) + MARGIN;
  const seen = new Set<string>();
  const open: { i: number; j: number; y: number }[] = [{ i: 0, j: 0, y: a.y }];
  for (let k = 0; k < open.length; k++) {
    const c = open[k];
    if (Math.hypot(a.x + c.i * CELL - b.x, a.z + c.j * CELL - b.z) <= CELL * 0.75 && Math.abs(c.y - b.y) <= MOVE.stepHeight) return true;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const i = c.i + di, j = c.j + dj;
        const x = a.x + i * CELL, z = a.z + j * CELL;
        if ((!di && !dj) || x < x0 || x > x1 || z < z0 || z > z1) continue;
        const y = stepOnto(phys, c.y, x, z, R - 0.01);
        if (y === null) continue;
        const key = `${i},${j},${Math.round(y * 5)}`; // (one place may have two floors: under a bridge and on it)
        if (seen.has(key)) continue;
        seen.add(key);
        open.push({ i, j, y });
      }
  }
  return false;
}
/** Can she walk the straight line from `a` to `b`, as her own walk does (its width there: 0.9 of her radius, a corner is slid past)?
 *  Returns null, or the first place she cannot step onto. */
function straightStop(phys: PhysicsWorld, a: Vec3, b: Vec3): Vec3 | null {
  const n = Math.max(1, Math.ceil(distXZ(a, b) / 0.1));
  let y = a.y;
  for (let i = 1; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const z = a.z + ((b.z - a.z) * i) / n;
    const g = stepOnto(phys, y, x, z, R * 0.9);
    if (g === null) return { x, y, z };
    y = g;
  }
  return Math.abs(y - b.y) <= MOVE.stepHeight ? null : { x: b.x, y, z: b.z };
}

const f2 = (n: number): string => n.toFixed(2);
const at = (p: Vec3): string => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;

/** What is wrong with the level's second spots, one sentence each (empty: nothing). */
export function secondSpotProblems(level: Level): string[] {
  const out: string[] = [];
  let phys: PhysicsWorld | null = null;
  for (const e of level.spawns.enemies) {
    const s = e.secondSpot;
    if (!s) continue;
    const who = `spawn ${e.id}: its second spot ${at(s)}`;
    if (e.kind !== 'ninja' || e.class !== 'archer') {
      out.push(`${who} is on a '${e.kind === 'ninja' ? (e.class ?? 'blade') : e.kind}': only an archer uses one.`);
      continue;
    }
    if (!e.watch?.length) out.push(`${who} is never used: the archer has 0 watch points (it needs at least 1).`);
    if ((e.patrol?.length ?? 0) > 1) out.push(`${who} is never used: the archer patrols ${e.patrol!.length} points and has no post.`);
    phys ??= new PhysicsWorld(level);
    // the ground under its centre, and where her body comes to rest there (on a stair: the higher tread under her footprint)
    const from = s.y + MOVE.stepHeight + 0.05;
    const under = phys.groundHeight(s.x, s.z, from);
    const top = groundTop(phys, s.x, s.z, from);
    const feet: Vec3 = { x: s.x, y: top.y, z: s.z };
    const off = Math.min(Math.abs(s.y - under.y), Math.abs(s.y - top.y));
    if (off > 0.1) {
      out.push(`${who} is ${f2(off)} m off the ground there (y ${f2(under.y)}; at most 0.10).`);
      continue; // (nothing else can be said of a place that is not there)
    }
    const before = out.length;
    if (top.trunk || isUnstandableTop(under.solid) || onCapAt(phys, s.x, top.y, s.z, R, H)) out.push(`${who} is on a top that is never a place to stand (y ${f2(top.y)}).`);
    if (!phys.isFree(bodyBox({ pos: { ...feet, y: feet.y + 0.02 }, radius: R - 0.01, height: H }))) out.push(`${who} has no room for her body (${f2(2 * R)} m wide, ${f2(H)} m high).`);
    const edge = nearestEdge(phys, feet);
    if (edge) out.push(`${who} is ${f2(edge.dist)} m from an edge ${f2(edge.drop)} m deep (at least ${f2(R)} m from any deeper than ${f2(ARCHER_AI.stepDown)}).`);
    if (hazardAt(phys, feet)) out.push(`${who} is in a hazard (deep water or a kill volume at y ${f2(feet.y)}).`);
    const water = waterOver(phys, s.x, feet.y, s.z);
    if (water > MAX_WATER) out.push(`${who} is under ${f2(water)} m of water (at most ${f2(MAX_WATER)}).`);
    if (out.length > before) continue; // (no way leads to a place she cannot stand at)

    const anchor = e.patrol?.length === 1 ? e.patrol[0] : e.pos; // (an explicit anchor wins, as in the archer)
    const post: Vec3 = { x: anchor.x, y: groundTop(phys, anchor.x, anchor.z, anchor.y + MOVE.stepHeight + 0.05).y, z: anchor.z };
    const limits = `steps up to ${f2(MOVE.stepHeight)} m, down to ${f2(ARCHER_AI.stepDown)} m`;
    const go = reaches(phys, post, feet);
    const back = reaches(phys, feet, post);
    if (!go) out.push(`${who} cannot be walked to from her post ${at(post)} (${limits}).`);
    if (!back) out.push(`${who} has no way back on foot to her post ${at(post)} (${limits}).`);
    if (!go || !back) continue;
    // she walks straight: a way round a corner only is none to her
    const stop = straightStop(phys, post, feet) ?? straightStop(phys, feet, post);
    if (stop) out.push(`${who} can be walked to only by a bend: the straight line from her post ${at(post)}, the one she takes, ends at ${at(stop)}.`);
  }
  return out;
}

/** The nearest edge within her radius that is deeper than she steps down, or null. */
function nearestEdge(phys: PhysicsWorld, feet: Vec3): { dist: number; drop: number } | null {
  for (let dist = 0.05; dist < R - 1e-6; dist += 0.05)
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const drop = feet.y - phys.groundHeight(feet.x + Math.sin(a) * dist, feet.z + Math.cos(a) * dist, feet.y + MOVE.stepHeight + 0.05).y;
      if (drop > ARCHER_AI.stepDown) return { dist, drop };
    }
  return null;
}

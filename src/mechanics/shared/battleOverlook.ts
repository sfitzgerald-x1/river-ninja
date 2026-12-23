// WHO COULD ATTACK INTO A BATTLE FROM OUTSIDE (the Mechanics Lead 859f8e5e, 727ea890): an enemy whose class does not keep to a battle's edge is an ordinary enemy to a
// player who stands on its ground, so he would strike, shoot or cast into it outside its one shared turn. Asked of a finished level by battle.ts
// (battleProblems, battleWarnings), never while playing: it looks along every line, which no step could pay for.
import type { EnemySpawn, Level } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { NINJA } from './tuning';

/** The classes that may have no part yet. `reach`: m, the farther of what he sees once alert (the first throw makes him so) and his farthest attack. `leash`: m
 *  over the ground from his post that he goes by himself; absent: nothing holds him. `up`: m his feet hang over the ground there. No class is imported in this
 *  folder: battleOverlook.test.ts holds these numbers against the classes' own. (An archer of a fort with `shortBows` sees less, 34 m: the safe side.) */
export const OUTSIDERS: Readonly<Record<string, { readonly reach: number; readonly leash?: number; readonly up?: number }>> = {
  heavy: { reach: 22, leash: 14 },
  phantom: { reach: 24, leash: 30 },
  sorcerer: { reach: 24, leash: 22, up: 3 },
  archer: { reach: 44 },
  berserker: { reach: 26 },
  bandit: { reach: 24 },
  lieutenant: { reach: 24 },
};
/** m round the post of an archer with `watch` points: she stays there, on that level. */
export const WATCH_POST = 2.5;
/** m from a battle's ground within which one whom nothing holds is named: he can follow the player onto it. */
export const FOLLOWS = 40;
/** m between the places tried: where he may stand, where on the ground the player may stand, along a route. */
const STEP = { his: 3, player: 2, route: 2 } as const;

/** One who could: from `from` he sees a player standing at (x, z) on the ground, `far` m off. `from` null: he is not held and posted `far` m from the ground. */
export interface Overlook { spawn: EnemySpawn; from: Vec3 | null; x: number; z: number; far: number }

/** min, min + step … and max itself. */
function* along(a: number, b: number, step: number): Generator<number> {
  for (let v = a; v < b - 1e-6; v += step) yield v;
  yield b;
}
const toBox = (b: Box3, p: Vec3): number => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));

/** Where he may stand (feet), his post first, and whether anything holds him to it. */
function stands(phys: PhysicsWorld, e: EnemySpawn, cls: string): { at: Vec3[]; held: boolean } {
  const kind = OUTSIDERS[cls] ?? { reach: NINJA.visionRangeAlert }, at: Vec3[] = [{ ...e.pos }];
  /** on the floor there, near the height of `y`, if his body has room */
  const add = (x: number, z: number, y: number, up = 0, level = Infinity): void => {
    const floor = phys.groundHeight(x, z, y + 3).y, feet = { x, y: floor + up, z };
    if (Math.abs(floor - y) <= level && phys.isFree(box3(x - 0.3, feet.y + 0.45, z - 0.3, x + 0.3, feet.y + 1.7, z + 0.3))) at.push(feet);
  };
  const route = (a: Vec3, b: Vec3, up = 0): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP.route));
    for (let i = 0; i <= n; i++) add(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, a.y + ((b.y - a.y) * i) / n, up);
  };
  const p = e.patrol ?? [];
  if (p.length > 1) p.forEach((q, i) => route(q, p[(i + 1) % p.length]));
  const own = e.guardBox ? [e.guardBox] : (e.ground ?? (e.ambush?.leash && [e.ambush.leash]));
  if (own?.length) {
    for (const b of own) for (const x of along(b.min.x, b.max.x, STEP.his)) for (const z of along(b.min.z, b.max.z, STEP.his)) add(x, z, e.pos.y);
    return { at, held: true };
  }
  if (cls === 'archer' && e.watch?.length) {
    const post = p.length === 1 ? p[0] : e.pos;
    for (let k = 0; k < 8; k++) add(post.x + WATCH_POST * Math.sin((k * Math.PI) / 4), post.z + WATCH_POST * Math.cos((k * Math.PI) / 4), post.y, 0, 0.2);
    if (p.length === 1) at.push({ ...post });
    return { at, held: true };
  }
  // (one that pursues out of its ambush has no leash while it does)
  if (kind.leash === undefined || e.ambush?.pursue) return { at, held: false };
  const mid = e.fightAt ?? e.pos, r = kind.leash;
  if (e.fightAt) route(e.pos, mid, kind.up);
  for (const x of along(mid.x - r, mid.x + r, STEP.his)) for (const z of along(mid.z - r, mid.z + r, STEP.his)) if (Math.hypot(x - mid.x, z - mid.z) <= r) add(x, z, mid.y, kind.up);
  // (and its rim: the place nearest to the battle lies between those)
  for (let k = 0; k < 32; k++) add(mid.x + r * Math.sin((k * Math.PI) / 16), mid.z + r * Math.cos((k * Math.PI) / 16), mid.y, kind.up);
  return { at, held: true };
}

/** Everyone who could attack into the battle of `groupId` on this ground from outside. `keeps`: does this one keep to its edge? Bosses are left out: while one fights, the battles sleep. */
export function overlooking(level: Level, groupId: number, ground: readonly Box3[], classOf: (e: EnemySpawn) => string, keeps: (cls: string) => boolean): Overlook[] {
  const others = level.spawns.enemies.filter((e) => e.kind === 'ninja' && !e.boss && e.groupId !== groupId && !keeps(classOf(e)) && e.ambush?.hunt === undefined); // (hunters: huntsOver)
  const farthest = (e: EnemySpawn) => { const k = OUTSIDERS[classOf(e)]; return (k?.reach ?? NINJA.visionRangeAlert) + (k?.leash ?? 0); };
  const spread = (e: EnemySpawn) => Math.max(0, ...[...(e.patrol ?? []), ...(e.fightAt ? [e.fightAt] : []), ...[...(e.ground ?? []), ...(e.guardBox ? [e.guardBox] : []), ...(e.ambush?.leash ? [e.ambush.leash] : [])].flatMap((b) => [b.min, b.max])].map((q) => Math.hypot(q.x - e.pos.x, q.z - e.pos.z)));
  const near = others.filter((e) => ground.some((b) => toBox(b, e.pos) <= Math.max(FOLLOWS, farthest(e) + spread(e))));
  if (!near.length) return [];
  const phys = new PhysicsWorld(level), chests: Vec3[] = [];
  for (const b of ground) for (const x of along(b.min.x, b.max.x, STEP.player)) for (const z of along(b.min.z, b.max.z, STEP.player)) chests.push({ x, y: phys.groundHeight(x, z, phys.terrainHeight(x, z) + 2).y + 1, z });
  const out: Overlook[] = [];
  for (const e of near) {
    const cls = classOf(e), reach = OUTSIDERS[cls]?.reach ?? NINJA.visionRangeAlert, { at, held } = stands(phys, e, cls);
    let seen: Overlook | null = null;
    for (const from of at) {
      const eye = { x: from.x, y: from.y + NINJA.eyeHeight, z: from.z };
      const c = chests.find((q) => Math.hypot(q.x - eye.x, q.y - eye.y, q.z - eye.z) <= reach && phys.lineOfSight(eye, q));
      if (c && (seen = { spawn: e, from, x: c.x, z: c.z, far: Math.hypot(c.x - from.x, c.z - from.z) })) break;
    }
    const off = Math.min(...ground.map((b) => toBox(b, e.pos)));
    if (seen) out.push(seen);
    else if (!held && off <= FOLLOWS) out.push({ spawn: e, from: null, x: e.pos.x, z: e.pos.z, far: off });
  }
  return out;
}

/** A HUNTER roams his hunt's ground, so his post says nothing; what keeps him out of a battle is a quiet place (`Hunt.quiet`: no member stands in one, no strike of theirs begins at
 *  a player inside). A spot of this ground that lies on a hunt and in none of its quiet places, one for each hunt; not where all its hunters keep to the edge themselves. */
export function huntsOver(level: Level, ground: readonly Box3[], classOf: (e: EnemySpawn) => string, keeps: (cls: string) => boolean): { hunt: number; x: number; z: number }[] {
  const out: { hunt: number; x: number; z: number }[] = [];
  for (const h of level.hunts ?? []) {
    const hunters = level.spawns.enemies.filter((e) => e.ambush?.hunt === h.id);
    if (hunters.length && hunters.every((e) => keeps(classOf(e)))) continue; // (one without hunters yet counts: they may come after the battle is placed, as at the first well)
    const on = (x: number, z: number): boolean => {
      let inside = false;
      for (let i = 0, j = h.bounds.length - 1; i < h.bounds.length; j = i++) {
        const a = h.bounds[i], b = h.bounds[j];
        if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
      }
      return inside;
    };
    const quiet = (x: number, z: number): boolean => (h.quiet ?? []).some((q) => Math.hypot(x - q.pos.x, z - q.pos.z) <= q.radius);
    let bare: { hunt: number; x: number; z: number } | null = null;
    for (const b of ground) for (const x of along(b.min.x, b.max.x, 1)) for (const z of along(b.min.z, b.max.z, 1)) if (!bare && on(x, z) && !quiet(x, z)) bare = { hunt: h.id, x, z };
    if (bare) out.push(bare);
  }
  return out;
}

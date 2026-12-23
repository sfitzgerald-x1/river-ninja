// WHO COULD ATTACK INTO A BATTLE FROM OUTSIDE (the Mechanics Lead 859f8e5e, 727ea890): an enemy whose class does not keep to a battle's edge is an ordinary enemy to a
// player who stands on its ground, so he would strike, shoot or cast into it outside its one shared turn. Asked of a finished level by battle.ts
// (battleProblems, battleWarnings), never while playing: it looks along every line, which no step could pay for.
// A PASS IS NO PROOF: it tries places 2 to 3 m apart, so a line through a gap narrower than that can be missed. What proves a battle is its own row in its well's tests: 20 fights on
// its real ground with every outsider alive, in which nothing outside begins an attack on a player who stands on it.
import { BODY_SIZE, type EnemySpawn, type Level } from '../../core/contract';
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
/** m from a battle's ground within which one whom nothing holds is named: he can follow the player onto it. At least this, and always SHIFTS more than he reaches. */
export const FOLLOWS = 40;
const SHIFTS = 5;
/** Does any hunter's code on main read `Hunt.quiet`? NOT YET (the captain 26216210): until it does, a battle on a hunt's ground is refused whatever the level declares. The change that
 *  brings the quiet places turns this on, with a row that a hunter really keeps out of a battle inside one. */
export const QUIET_PLACES = { read: false };
/** m between the places tried: where he may stand, where on the ground the player may stand, along a route. */
const STEP = { his: 3, player: 2, route: 2 } as const;

/** `sees`: from `from` he sees a player standing at (x, z) on the ground, `far` m off. `free`: nothing holds him, and he is posted `far` m from it. `boss`: one
 *  whose post has such a line within ordinary sight; his fight would put the battle to sleep. */
export interface Overlook { how: 'sees' | 'free' | 'boss'; spawn: EnemySpawn; from: Vec3; x: number; z: number; far: number }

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

/** The player as canSee looks at him (perception.ts sightPoints): head, middle, shins, m over the floor. */
const HIM = [BODY_SIZE.player.height - 0.15, BODY_SIZE.player.height / 2, 0.35] as const;
/** Everywhere he may stand on this ground (feet). Its boxes say nothing about height, so the floors are those its members stand on: probed from every post's height, not from the
 *  terrain, which lies under a court, a deck or a bridge. */
function floors(phys: PhysicsWorld, ground: readonly Box3[], members: readonly EnemySpawn[]): Vec3[] {
  const out: Vec3[] = [], from = [...new Set(members.map((e) => Math.round(e.pos.y * 2) / 2))];
  for (const b of ground) for (const x of along(b.min.x, b.max.x, STEP.player)) for (const z of along(b.min.z, b.max.z, STEP.player)) {
    const ys = new Set((from.length ? from : [phys.terrainHeight(x, z)]).map((y) => Math.round(phys.groundHeight(x, z, y + 2).y * 100) / 100));
    for (const y of ys) out.push({ x, y, z });
  }
  return out;
}

/** Everyone who could attack into the battle of `groupId` on this ground from outside, and the bosses whose fight could put it to sleep. `keeps`: does this class keep to its edge? */
export function overlooking(level: Level, groupId: number, ground: readonly Box3[], classOf: (e: EnemySpawn) => string, keeps: (cls: string) => boolean): Overlook[] {
  const isBoss = (e: EnemySpawn) => e.kind !== 'ninja' || !!e.boss; // (a spawn is a ninja or a shogun, and every shogun is a boss)
  const others = level.spawns.enemies.filter((e) => e.groupId !== groupId && (isBoss(e) || (!keeps(classOf(e)) && e.ambush?.hunt === undefined))); // (hunters: huntsOver)
  const reachOf = (e: EnemySpawn) => (isBoss(e) ? NINJA.visionRangeAlert : (OUTSIDERS[classOf(e)]?.reach ?? NINJA.visionRangeAlert));
  const named = (e: EnemySpawn) => Math.max(FOLLOWS, reachOf(e) + SHIFTS);
  const spread = (e: EnemySpawn) => Math.max(0, ...[...(e.patrol ?? []), ...(e.fightAt ? [e.fightAt] : []), ...[...(e.ground ?? []), ...(e.guardBox ? [e.guardBox] : []), ...(e.ambush?.leash ? [e.ambush.leash] : [])].flatMap((b) => [b.min, b.max])].map((q) => Math.hypot(q.x - e.pos.x, q.z - e.pos.z)));
  const near = others.filter((e) => ground.some((b) => toBox(b, e.pos) <= Math.max(named(e), reachOf(e) + (OUTSIDERS[classOf(e)]?.leash ?? 0) + spread(e))));
  if (!near.length) return [];
  const phys = new PhysicsWorld(level), spots = floors(phys, ground, level.spawns.enemies.filter((e) => e.groupId === groupId)), out: Overlook[] = [];
  for (const e of near) {
    const boss = isBoss(e), reach = reachOf(e), { at, held } = boss ? { at: [{ ...e.pos }], held: true } : stands(phys, e, classOf(e));
    const eyeUp = boss ? BODY_SIZE[e.kind].height - 0.3 : NINJA.eyeHeight;
    let seen: Overlook | null = null;
    for (const from of at) {
      const eye = { x: from.x, y: from.y + eyeUp, z: from.z };
      const c = spots.find((q) => Math.hypot(q.x - eye.x, q.y + HIM[1] - eye.y, q.z - eye.z) <= reach && HIM.some((up) => phys.lineOfSight(eye, { x: q.x, y: q.y + up, z: q.z })));
      if (c && (seen = { how: boss ? 'boss' : 'sees', spawn: e, from, x: c.x, z: c.z, far: Math.hypot(c.x - from.x, c.z - from.z) })) break;
    }
    const off = Math.min(...ground.map((b) => toBox(b, e.pos)));
    if (seen) out.push(seen);
    else if (!held && off <= named(e)) out.push({ how: 'free', spawn: e, from: { ...e.pos }, x: e.pos.x, z: e.pos.z, far: off });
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
    const quiet = (x: number, z: number): boolean => QUIET_PLACES.read && (h.quiet ?? []).some((q) => Math.hypot(x - q.pos.x, z - q.pos.z) <= q.radius);
    let bare: { hunt: number; x: number; z: number } | null = null;
    for (const b of ground) for (const x of along(b.min.x, b.max.x, 1)) for (const z of along(b.min.z, b.max.z, 1)) if (!bare && on(x, z) && !quiet(x, z)) bare = { hunt: h.id, x, z };
    if (bare) out.push(bare);
  }
  return out;
}

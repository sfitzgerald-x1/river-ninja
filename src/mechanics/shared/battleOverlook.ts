// WHO COULD ATTACK INTO A BATTLE FROM OUTSIDE (the Mechanics Lead 859f8e5e, 727ea890): an enemy whose class does not keep to a battle's edge is an ordinary enemy to a
// player who stands on its ground, so he would strike, shoot or cast into it outside its one shared turn. Asked of a finished level by battle.ts
// (battleProblems, battleWarnings), never while playing: it looks along every line, which no step could pay for.
// A PASS IS NO PROOF: it tries places 2 to 3 m apart, so a line through a gap narrower than that can be missed. What proves a battle is its own row in its well's tests: 20 fights on
// its real ground with every outsider alive, in which nothing outside begins an attack on a player who stands on it.
// A TOP THAT SHEDS (Solid.slideTop) IS NO PLACE (the Mechanics Lead 484df082, for the temple's garden between its high walls): nobody stands on it, not he and not the player. The floor
// under it still counts, an enemy's own post always does, whatever it is on, and so does the air a sorcerer hovers in over it.
// KNOWN, AND LEFT (the captain 2fc05ab2): of the places HE may stand on, one narrower than STEP can be missed. And it refuses too much: a diagonal gap between two pieces of a ground
// is measured per axis (battle.ts seamIn).
import { BODY_SIZE, CROUCH_HEIGHT, type EnemySpawn, type Level, type Solid } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { HEAVY, NINJA } from './tuning';

/** The classes that may have no part yet. `reach`: m, the farther of what he sees once alert (the first throw makes him so) and his farthest attack. `leash`: m
 *  over the ground from his post that he goes by himself; absent: nothing holds him. `up`: m his feet hang over the ground there. `eye`: m from his feet to his eyes; absent: a red's. No class is imported in this
 *  folder: battleOverlook.test.ts holds these numbers against the classes' own. (An archer of a fort with `shortBows` sees less, 34 m: the safe side.) */
export const OUTSIDERS: Readonly<Record<string, { readonly reach: number; readonly leash?: number; readonly up?: number; readonly eye?: number }>> = {
  heavy: { reach: 22, leash: 14, eye: HEAVY.height - 0.15 },
  phantom: { reach: 24, leash: 30 },
  sorcerer: { reach: 24, leash: 22, up: 3 },
  archer: { reach: 44 },
  berserker: { reach: 26, eye: 1.7 },
  bandit: { reach: 24 },
  lieutenant: { reach: 24 },
};
/** m round the post of an archer with `watch` points: she stays there, on that level. */
export const WATCH_POST = 2.5;
/** m from a battle's ground within which one whom nothing holds is named: he can follow the player onto it. At least this, and always SHIFTS more than he reaches. */
export const FOLLOWS = 40;
const SHIFTS = 5;
/** Does any hunter's code on main read `Hunt.quiet`? YES (phantom/huntController.ts, huntquiet.test.ts): a battle on a hunt's ground is allowed
 *  where the hunt's quiet places together cover the battle's ground. */
export const QUIET_PLACES = { read: true };
/** m between the places tried: where he may stand, where on the ground the player may stand, along a route. */
const STEP = { his: 3, player: 2, route: 2 } as const;
/** m added to his reach: the nearest pair of places may lie between two tries, at most this much nearer than those tried. So it errs toward refusing. */
const BETWEEN = 0.25;

/** `sees`: from `from` he sees a player standing at (x, z) on the ground, `far` m off. `free`: nothing holds him, and he is posted `far` m from it. `boss`: one
 *  whose post has such a line within ordinary sight; his fight would put the battle to sleep. */
export interface Overlook { how: 'sees' | 'free' | 'boss'; spawn: EnemySpawn; from: Vec3; x: number; z: number; far: number }

/** min, min + step … and max itself. */
function* along(a: number, b: number, step: number): Generator<number> {
  for (let v = a; v < b - 1e-6; v += step) yield v;
  yield b;
}
/** The same with the middle: a box's corners, its edges at the step, and its middle, however narrow it is. */
const across = (a: number, b: number, step: number): number[] => [...new Set([...along(a, b, step), (a + b) / 2])];
interface Flat { x: number; z: number }
const corners = (b: Box3): Flat[] => [{ x: b.min.x, z: b.min.z }, { x: b.max.x, z: b.min.z }, { x: b.max.x, z: b.max.z }, { x: b.min.x, z: b.max.z }];
const toBox = (b: Box3, p: Vec3): number => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));

/** Where he may stand (feet), his post first, and whether anything holds him to it. */
function stands(phys: PhysicsWorld, e: EnemySpawn, cls: string): { at: Vec3[]; held: boolean } {
  const kind = OUTSIDERS[cls] ?? { reach: NINJA.visionRangeAlert }, at: Vec3[] = [{ ...e.pos }];
  /** on every floor there on which his body has room, as in the ground's column (floors): also under a canopy (Sol on d3c301a1). `level`: only one that near to the height `y` */
  const add = (x: number, z: number, y: number, up = 0, level = Infinity): void => {
    const earth = phys.terrainHeight(x, z);
    // (`lid`: the underside of the last top that sheds, above. A wall's own top right under its coping is no floor, though his body has room over both: the room asked for begins 0.45 m up)
    for (let g = phys.groundHeight(x, z), lid = Infinity; ; g = phys.groundHeight(x, z, g.y - 0.05)) {
      const floor = g.y, feet = { x, y: floor + up, z }, sheds = !!g.solid?.slideTop;
      if (sheds) lid = g.solid!.box.min.y;
      if ((up > 0 || (!sheds && lid >= floor + 0.45)) && Math.abs(floor - y) <= level && phys.isFree(box3(x - 0.3, feet.y + 0.45, z - 0.3, x + 0.3, feet.y + 1.7, z + 0.3))) at.push(feet);
      if (floor <= earth + 0.05) break;
    }
  };
  const route = (a: Vec3, b: Vec3, up = 0): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP.route));
    for (let i = 0; i <= n; i++) add(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, a.y + ((b.y - a.y) * i) / n, up);
  };
  const p = e.patrol ?? [];
  if (p.length > 1) p.forEach((q, i) => route(q, p[(i + 1) % p.length]));
  const own = e.guardBox ? [e.guardBox] : (e.ground ?? (e.ambush?.leash && [e.ambush.leash]));
  if (own?.length) {
    for (const b of own) for (const x of across(b.min.x, b.max.x, STEP.his)) for (const z of across(b.min.z, b.max.z, STEP.his)) add(x, z, e.pos.y);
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
  const n = Math.ceil((2 * Math.PI * r) / STEP.his);
  for (let k = 0; k < n; k++) add(mid.x + r * Math.sin((2 * k * Math.PI) / n), mid.z + r * Math.cos((2 * k * Math.PI) / n), mid.y, kind.up);
  return { at, held: true };
}

/** The player as canSee looks at him (perception.ts sightPoints): head, middle, shins, m over the floor. */
const HIM = [BODY_SIZE.player.height - 0.15, BODY_SIZE.player.height / 2, 0.35] as const;
/** Everywhere he may stand on this ground (feet). The ground is its boxes SEEN FROM ABOVE, height ignored (contract: Battle.ground), so EVERY surface in the column counts on which he
 *  has room crouched, from the highest solid down to the earth: the landing over the court his enemies stand on, and the bed under their bridge (the Mechanics Lead 460ea053). Room is
 *  asked over the spot itself, not over his whole width: it errs toward refusing. A floor nobody is meant to reach is taken out by the shape of the ground's boxes. */
function floors(phys: PhysicsWorld, ground: readonly Box3[], solids: readonly Solid[]): Vec3[] {
  const out: Vec3[] = [], tries: Flat[] = [];
  for (const b of ground) {
    for (const x of across(b.min.x, b.max.x, STEP.player)) for (const z of across(b.min.z, b.max.z, STEP.player)) tries.push({ x, z });
    // (and the middle of every solid's top, as far as it lies on the ground: no perch is too small to be tried)
    for (const { box: q } of solids) if (q.min.x < b.max.x && q.max.x > b.min.x && q.min.z < b.max.z && q.max.z > b.min.z)
      tries.push({ x: (Math.max(q.min.x, b.min.x) + Math.min(q.max.x, b.max.x)) / 2, z: (Math.max(q.min.z, b.min.z) + Math.min(q.max.z, b.max.z)) / 2 });
  }
  for (const { x, z } of tries) {
    const earth = phys.terrainHeight(x, z);
    for (let g = phys.groundHeight(x, z); ; g = phys.groundHeight(x, z, g.y - 0.05)) {
      const { y } = g;
      if (!g.solid?.slideTop && phys.isFree(box3(x - 0.05, y + 0.1, z - 0.05, x + 0.05, y + CROUCH_HEIGHT, z + 0.05))) out.push({ x, y, z });
      if (y <= earth + 0.05) break;
    }
  }
  return out;
}

/** Everyone who could attack into the battle of `groupId` on this ground from outside, and the bosses whose fight could put it to sleep. `keeps`: does this class keep to its edge? */
export function overlooking(level: Level, groupId: number, ground: readonly Box3[], classOf: (e: EnemySpawn) => string, keeps: (cls: string) => boolean): Overlook[] {
  const isBoss = (e: EnemySpawn) => e.kind !== 'ninja' || !!e.boss; // (a spawn is a ninja or a shogun, and every shogun is a boss)
  const others = level.spawns.enemies.filter((e) => e.groupId !== groupId && (isBoss(e) || (!keeps(classOf(e)) && e.ambush?.hunt === undefined))); // (hunters: huntsOver)
  const reachOf = (e: EnemySpawn) => (isBoss(e) ? NINJA.visionRangeAlert : (OUTSIDERS[classOf(e)]?.reach ?? NINJA.visionRangeAlert));
  const named = (e: EnemySpawn) => Math.max(FOLLOWS, reachOf(e) + SHIFTS);
  /** m from his post to the farthest place his patrol, his boxes or his fight's middle take him to: ALL FOUR corners (Sol on a971bea5: two opposite ones left one out) */
  const spread = (e: EnemySpawn) => Math.max(0, ...[...(e.patrol ?? []), ...(e.fightAt ? [e.fightAt] : []), ...[...(e.ground ?? []), ...(e.guardBox ? [e.guardBox] : []), ...(e.ambush?.leash ? [e.ambush.leash] : [])].flatMap(corners)]
    .map((q) => Math.hypot(q.x - e.pos.x, q.z - e.pos.z))) + (e.watch?.length ? WATCH_POST : 0);
  const near = others.filter((e) => ground.some((b) => toBox(b, e.pos) <= Math.max(named(e), reachOf(e) + (OUTSIDERS[classOf(e)]?.leash ?? 0) + spread(e) + BETWEEN)));
  if (!near.length) return [];
  const phys = new PhysicsWorld(level), spots = floors(phys, ground, level.solids), out: Overlook[] = [];
  for (const e of near) {
    const boss = isBoss(e), reach = reachOf(e), { at, held } = boss ? { at: [{ ...e.pos }], held: true } : stands(phys, e, classOf(e));
    const eyeUp = boss ? BODY_SIZE[e.kind].height - 0.3 : (OUTSIDERS[classOf(e)]?.eye ?? NINJA.eyeHeight);
    let seen: Overlook | null = null;
    for (const from of at) {
      const eye = { x: from.x, y: from.y + eyeUp, z: from.z };
      const c = spots.find((q) => Math.hypot(q.x - eye.x, q.y + HIM[1] - eye.y, q.z - eye.z) <= reach + BETWEEN && HIM.some((up) => phys.lineOfSight(eye, { x: q.x, y: q.y + up, z: q.z })));
      if (c && (seen = { how: boss ? 'boss' : 'sees', spawn: e, from, x: c.x, z: c.z, far: Math.hypot(c.x - from.x, c.z - from.z) })) break;
    }
    const off = Math.min(...ground.map((b) => toBox(b, e.pos)));
    if (seen) out.push(seen);
    else if (!held && off <= named(e)) out.push({ how: 'free', spawn: e, from: { ...e.pos }, x: e.pos.x, z: e.pos.z, far: off });
  }
  return out;
}

/** m beside an edge at which it is looked whether anything is left there. */
const BESIDE = 1e-4;
/** A spot of this box inside the polygon and in none of the disks, or null. EXACT but for a hole narrower than BESIDE, no grid it could slip through: whatever is left uncovered is bounded
 *  by pieces of the box's sides, the polygon's sides and the disks' rims. So all of them are cut wherever two of them meet; along one piece everything beside it is then the same, and the
 *  middle of each is asked: a side's on both hands, a rim's outside it. (Not its corners: between disks that only touch they are pointed like needles, Sol on d3c301a1.) */
function bareSpot(poly: readonly Flat[], box: Box3, disks: readonly { pos: Vec3; radius: number }[]): Flat | null {
  const inside = (x: number, z: number): boolean => {
    let yes = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) yes = !yes;
    }
    return yes;
  };
  const bare = (x: number, z: number): boolean => x > box.min.x && x < box.max.x && z > box.min.z && z < box.max.z && inside(x, z) && !disks.some((q) => Math.hypot(x - q.pos.x, z - q.pos.z) <= q.radius);
  /** `cuts`: where another one meets it, 0 … 1 along a side, an angle on a rim */
  const sides = [poly, corners(box)].flatMap((q) => q.map((a, i) => ({ a, b: q[(i + 1) % q.length], cuts: [0, 1] })));
  const rims = disks.map((q) => ({ x: q.pos.x, z: q.pos.z, r: q.radius, cuts: [0, 1, 2, 3].map((k) => (k * Math.PI) / 2 - Math.PI) }));
  sides.forEach((s, i) => {
    const ux = s.b.x - s.a.x, uz = s.b.z - s.a.z;
    for (const o of sides.slice(i + 1)) {
      const vx = o.b.x - o.a.x, vz = o.b.z - o.a.z, wx = o.a.x - s.a.x, wz = o.a.z - s.a.z, n = ux * vz - uz * vx;
      if (Math.abs(n) < 1e-12) continue;
      s.cuts.push((wx * vz - wz * vx) / n);
      o.cuts.push((wx * uz - wz * ux) / n);
    }
    for (const q of rims) {
      const wx = s.a.x - q.x, wz = s.a.z - q.z, A = ux * ux + uz * uz, B = wx * ux + wz * uz, D = B * B - A * (wx * wx + wz * wz - q.r * q.r);
      if (A > 0 && D >= 0) for (const t of [(-B - Math.sqrt(D)) / A, (-B + Math.sqrt(D)) / A]) {
        s.cuts.push(t);
        q.cuts.push(Math.atan2(wx + ux * t, wz + uz * t));
      }
    }
  });
  rims.forEach((q, i) => {
    for (const o of rims.slice(i + 1)) {
      const dx = o.x - q.x, dz = o.z - q.z, d = Math.hypot(dx, dz);
      if (d < 1e-9 || d > q.r + o.r + 1e-9 || d < Math.abs(q.r - o.r) - 1e-9) continue;
      const m = (d * d + q.r * q.r - o.r * o.r) / (2 * d), h = Math.sqrt(Math.max(0, q.r * q.r - m * m));
      for (const k of [-1, 1]) {
        const x = (dx * m - k * dz * h) / d, z = (dz * m + k * dx * h) / d;
        q.cuts.push(Math.atan2(x, z));
        o.cuts.push(Math.atan2(x - dx, z - dz));
      }
    }
  });
  for (const { a, b, cuts } of sides) {
    const ux = b.x - a.x, uz = b.z - a.z, long = Math.hypot(ux, uz), at = cuts.filter((t) => t >= 0 && t <= 1).sort((p, q) => p - q);
    for (let n = 1; n < at.length; n++) for (const k of [-BESIDE, BESIDE]) {
      const t = (at[n - 1] + at[n]) / 2, x = a.x + ux * t - (uz / long) * k, z = a.z + uz * t + (ux / long) * k;
      if (bare(x, z)) return { x, z };
    }
  }
  for (const { x: cx, z: cz, r, cuts } of rims) {
    const at = [...cuts].sort((p, q) => p - q);
    for (let n = 0; n < at.length; n++) {
      const t = (at[n] + (at[n + 1] ?? at[0] + 2 * Math.PI)) / 2, x = cx + (r + BESIDE) * Math.sin(t), z = cz + (r + BESIDE) * Math.cos(t);
      if (bare(x, z)) return { x, z };
    }
  }
  return null;
}

/** A HUNTER roams his hunt's ground, so his post says nothing; what keeps him out of a battle is a quiet place (`Hunt.quiet`: no member stands in one, no strike of theirs begins at
 *  a player inside). A spot of this ground that lies on a hunt and in none of its quiet places, one for each hunt — whatever class its hunters are (no hunter keeps to a battle's edge). */
export function huntsOver(level: Level, ground: readonly Box3[], _classOf?: (e: EnemySpawn) => string, _keeps?: (cls: string) => boolean): { hunt: number; x: number; z: number }[] {
  const out: { hunt: number; x: number; z: number }[] = [];
  for (const h of level.hunts ?? []) {
    for (const b of ground) {
      const bare = bareSpot(h.bounds, b, QUIET_PLACES.read ? (h.quiet ?? []) : []);
      if (!bare) continue;
      out.push({ hunt: h.id, ...bare });
      break;
    }
  }
  return out;
}

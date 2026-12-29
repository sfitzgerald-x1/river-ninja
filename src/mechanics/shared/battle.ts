// A HEART BATTLE IS ONE FIGHT ON ONE GROUND (the Mechanics Lead's rulings, 2026-12-22). `Level.battles` names a group whose members
// share one turn (turn.ts) and, with a `ground`, fight on it alone. NOTHING CROSSES THE EDGE OF AN UNWON BATTLE'S GROUND, in either
// direction, for its members and for every outsider whose class keeps to it: no sight, no hearing, no pursuit, no hit of the player's. (What was in the
// air or already warned of still lands.) FOR ANY OTHER ENEMY THERE IS NO EDGE, NEITHER FOR HIS SENSES NOR FOR THE PLAYER'S HITS: WHOEVER CAN HURT HIM, HE
// CAN HURT (the Lead, 2101ab78); the one exception is that attack already warned of before he crossed it. Won, it is ordinary ground again. 10 s outside in one attempt: enemies/battle.ts.
// Everything here is about the PLAYER and one enemy; in a level without battles the first check returns.
import type { Actor, Battle, EnemySpawn, Level, SimContext } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT } from '../../core/contract';
import { box3, clamp, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld, riverSample } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { huntsOver, overlooking, QUIET_PLACES } from './battleOverlook';
import type { ShrineQuiet } from './shrineQuiet';

/** One company of a battle: its members, and the ground it fights on (boxes, as Battle.ground). */
export interface BattleCompany { readonly ids: readonly number[]; readonly ground: readonly Box3[] }
/** Its companies; undefined: it is one body on one ground, as most are. */
export function companiesOf(b: Battle): readonly BattleCompany[] | undefined {
  return b.companies?.length ? b.companies : undefined;
}
const WHOLE = new WeakMap<Battle, Battle>();
/** A battle of companies as everybody else reads one: its `ground` is all of theirs together. Any other is handed back as it is. */
function wholeOf(b: Battle): Battle {
  const cs = companiesOf(b);
  if (!cs) return b;
  let w = WHOLE.get(b);
  if (!w) WHOLE.set(b, (w = { ...b, ground: cs.flatMap((c) => [...(c.ground ?? [])]) }));
  return w;
}
/** The battle of this group, if the level has one. (One of companies: `ground` is all their grounds together; a member's own: ownGround.) */
export function battleOf(level: Level, groupId: number | undefined): Battle | undefined {
  const b = level.battles && groupId !== undefined ? level.battles.find((q) => q.groupId === groupId) : undefined;
  return b && wholeOf(b);
}
const COMPANY = new WeakMap<readonly BattleCompany[], Map<number, BattleCompany>>();
/** The company of this member; undefined: he has none (a wisp: it belongs to the whole battle). */
function companyOf(cs: readonly BattleCompany[], id: number | undefined): BattleCompany | undefined {
  let of = COMPANY.get(cs);
  if (!of) {
    of = new Map<number, BattleCompany>();
    for (const c of cs) for (const k of c.ids) of.set(k, c);
    COMPANY.set(cs, of);
  }
  return id === undefined ? undefined : of.get(id);
}
/** THE GROUND A MEMBER KEEPS TO: his company's, or his whole battle's where it has no companies. Undefined: he has none. */
export function ownGround(level: Level, enemy: object): readonly Box3[] | undefined {
  const b = battleOf(level, groupOf(enemy));
  if (!b) return undefined;
  const cs = companiesOf(b);
  return (cs && companyOf(cs, idOf(enemy))?.ground) ?? (actGrounds(b).length ? memberGround(b) : b.ground);
}
/** On this ground, seen from above (height ignored: a tower on it is on it), edges inside. `grow`: m each box is wider on every side. */
export function onGround(ground: readonly Box3[], x: number, z: number, grow = 0): boolean {
  for (const b of ground) if (x >= b.min.x - grow && x <= b.max.x + grow && z >= b.min.z - grow && z <= b.max.z + grow) return true;
  return false;
}

/** Boxes that are battle ground only WHILE ONE OF `ids` LIVES (the garden's tower and its three archers; the Lead, 3ff04285, 07b4d713). With `above`, only feet at or above it are on the part. */
export interface GroundWhileAlive { readonly boxes: readonly Box3[]; readonly ids: readonly number[]; readonly above?: number }
/** (until the field is in the contract) */
export type BattleWithParts = Battle & { groundWhileAlive?: readonly GroundWhileAlive[] };
/** Its parts of that kind; undefined: none, as most. (They add to a `ground`: companies have none of their own.) */
export function groundParts(b: Battle): readonly GroundWhileAlive[] | undefined {
  const parts = (b as BattleWithParts).groundWhileAlive;
  return parts?.length && b.ground && !b.companies?.length ? parts : undefined;
}
/** THE GARDEN BY QUARTERS (until the fields are in the contract; each absent = as it was). `ground`: this act's own, in the place of Battle.ground while it is the open one. `second`: who stands
 *  by while the keeper fights, and changes places with him. `ends`: 'all' = the act is over when everybody of it is down, not its keeper alone. `press`: Battle.pressing.max while it is open.
 *  `laneSep`: s between any two hits of DIFFERENT enemies while it is the open act (the runner sets it with SharedTurn.setLaneSep each step; absent: the battle's own `lanes.sep`, as every act had it). */
export type GardenActV2 = NonNullable<Battle['acts']>[number] & { ground?: Box3[]; second?: number; ends?: 'all'; press?: number; laneSep?: number; /** s the far lane pauses after an attack that was let go while this is the open act (SharedTurn.setLaneGap; absent: the battle's own `lanes.gap`) */ laneGap?: number };
/** `starts`: it begins as he steps in here, and until then the rest of its ground is ordinary ground. `strip`: m beyond the open act's ground in which he is still in the fight, and is warned. */
export type GardenBattleV2 = Omit<Battle, 'acts'> & { starts?: Box3; strip?: number; acts?: GardenActV2[] };
const actGrounds = (b: Battle): Box3[] => (b as GardenBattleV2).acts?.flatMap((a) => a.ground ?? []) ?? [];

/** One of Battle.passage (until `above` and `refill` are in the contract; each absent = as it was). `above`: only feet at or above it are in the passage, and they are outside even where `ground` lies
 *  under it at the same x/z (the roofs over the stage). `refill`: s on the ground without a break before a visit has its free stretch again (enemies/battle.ts). */
export interface BattlePassageV2 { readonly boxes: readonly Box3[]; readonly below?: number; readonly above?: number; readonly grace?: number; readonly refill?: number }
/** Are feet at x/z and height `y` in this passage? (No height given: in one with `above` nobody is.) */
export function inPassage(p: BattlePassageV2, x: number, z: number, y?: number): boolean {
  return onGround(p.boxes, x, z) && (p.below === undefined || y === undefined || y < p.below) && (p.above === undefined || (y !== undefined && y >= p.above));
}
/** One of Battle.standBy (until `on` and `also` are in the contract, and `fallen` may be left out). He joins by whichever comes first: `fallen` of the others are down; the player's feet stand in one of
 *  `on` (hanging from it does not count); one of `also`, members' ids, is struck or falls; or he is struck himself. */
export interface StandByV2 { readonly id: number; readonly fallen?: number; readonly on?: readonly Box3[]; readonly also?: readonly number[] }
const passagesOf = (b: Battle): readonly BattlePassageV2[] | undefined => b.passage;

const EVER = new WeakMap<Battle, readonly Box3[]>();
/** Its ground with all those parts, whoever lives: where its MEMBERS may stand (the Sorceress on the tower stays in the fight when the archers are dead). */
function everGround(b: Battle): readonly Box3[] | undefined {
  const parts = groundParts(b);
  if (!parts) return b.ground;
  let all = EVER.get(b);
  if (!all) EVER.set(b, (all = [...b.ground!, ...parts.flatMap((p) => p.boxes)]));
  return all;
}
/** ... and with every act's own ground, whichever is open. */
function allGround(b: Battle): readonly Box3[] | undefined {
  const more = actGrounds(b);
  return more.length ? [...(everGround(b) ?? []), ...more] : everGround(b);
}
/** Every ground this battle can ever have: its own, its parts that count while somebody lives, every act's, and for a battle of
 *  companies all of theirs. For whoever must keep OUT of a battle (a guard on a stretched leash): not where its members may stand. */
export const possibleGround = (b: Battle): readonly Box3[] | undefined => allGround(wholeOf(b));
/** Its ground and every act's, each box `strip` m wider on every side; empty: it has no strip. */
function stripOf(b: Battle): Box3[] {
  const { strip: s = 0 } = b as GardenBattleV2;
  return b.ground && s > 0 ? [...b.ground, ...actGrounds(b)].map((q): Box3 => ({ min: { x: q.min.x - s, y: q.min.y, z: q.min.z - s }, max: { x: q.max.x + s, y: q.max.y, z: q.max.z + s } })) : [];
}
const MEMBERS = new WeakMap<Battle, readonly Box3[]>();
/** Where its members may stand: all of that and the strip round it (else he would be out of every blade's reach there). Not the open act's alone: whoever waits in another quarter for his act is not astray. */
function memberGround(b: Battle): readonly Box3[] | undefined {
  const { strip: s = 0, acts } = b as GardenBattleV2;
  if (!b.ground || !(s > 0 || acts?.some((a) => a.ground))) return everGround(b);
  let all = MEMBERS.get(b);
  if (!all) MEMBERS.set(b, (all = [...allGround(b)!, ...stripOf(b)]));
  return all;
}
const ACT_GROUND = new WeakMap<PhysicsWorld, Map<number, readonly Box3[]>>();
/** (the runner's) The ground of the act that is open, while the battle is fought (between two acts: of all of them); null: none is. With it goes the strip (Battle.strip). */
export function setActiveActGround(world: PhysicsWorld, groupId: number, boxes: readonly Box3[] | null): void {
  let all = ACT_GROUND.get(world);
  if (!all) ACT_GROUND.set(world, (all = new Map()));
  if (boxes) all.set(groupId, boxes);
  else all.delete(groupId);
}
const PARTS_OFF = new WeakMap<PhysicsWorld, Map<number, Set<number>>>();
/** (the runner's) All of this part's `ids` are down, by its place in the battle's list: it is no ground any more. */
export function setGroundPartOff(world: PhysicsWorld, groupId: number, index: number, off: boolean): void {
  let all = PARTS_OFF.get(world);
  if (!all) PARTS_OFF.set(world, (all = new Map()));
  let s = all.get(groupId);
  if (!s) all.set(groupId, (s = new Set()));
  if (off) s.add(index);
  else s.delete(index);
}
/** On this battle's ground as it is now, for the PLAYER (and an outsider): its `ground`, and every part one of whose `ids` lives. With `part.above`, only feet at or above it are on the part (so standing/jumping beneath a balcony stays on `ground`).
 *  While an act is open: that act's ground, and the strip round it (`strip` false: without it), but for a passage and a part that is closed: those stay outside, however near. Before one that has a mark begins: the mark.
 *  In a passage with `above` he is outside whatever lies under it; below that height it is not there. */
export function onActiveGround(world: PhysicsWorld, b: Battle, x: number, z: number, y?: number, strip = true, reach = 0): boolean {
  if (!b.ground) return false;
  if (passagesOf(b)?.some((q) => q.above !== undefined && inPassage(q, x, z, y))) return false;
  const act = ACT_GROUND.get(world)?.get(b.groupId), v2 = b as GardenBattleV2;
  if (!act && v2.starts) return onGround([v2.starts], x, z);
  const parts = groundParts(b);
  let shut = false;
  if (parts) {
    const off = PARTS_OFF.get(world)?.get(b.groupId);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!onGround(p.boxes, x, z)) continue;
      if (p.above !== undefined) {
        if (y !== undefined && y >= p.above) return !off?.has(i);
        continue;
      }
      if (!off?.has(i)) return true;
      shut = true;
    }
  }
  if (onGround(act ?? b.ground, x, z)) return true;
  if (!act || !strip || !v2.strip || shut || !onGround(act, x, z, v2.strip + reach)) return false; // (`reach`: edgeBetween's, m beyond the strip; 0 for everybody else)
  return !passagesOf(b)?.some((q) => inPassage(q, x, z, y));
}
/** One that begins on a mark (`starts`) and has not: its mark is there for the player alone. */
const unbegun = (world: PhysicsWorld, b: Battle): boolean => !!(b as GardenBattleV2).starts && !ACT_GROUND.get(world)?.has(b.groupId);

const WON = new WeakMap<PhysicsWorld, Set<number>>();
/** (the runner's: enemies/battle.ts) */
export function setBattleWon(world: PhysicsWorld, groupId: number, won: boolean): void {
  let s = WON.get(world);
  if (!s) WON.set(world, (s = new Set()));
  if (won) s.add(groupId);
  else s.delete(groupId);
}
const ASLEEP = new WeakMap<PhysicsWorld, Set<number>>();
/** A BOSS'S FIGHT OUTRANKS IT (the runner's: enemies/battle.ts): asleep, its ground is ordinary ground, and nothing of the player's
 *  reaches a member nor does a member notice him. */
export function setBattleAsleep(world: PhysicsWorld, groupId: number, asleep: boolean): void {
  let s = ASLEEP.get(world);
  if (!s) ASLEEP.set(world, (s = new Set()));
  if (asleep) s.add(groupId);
  else s.delete(groupId);
}
/** WHO STANDS BY (Battle.standBy; the runner's: enemies/battle.ts): actor id → null while he does, then the step (sim time) in which a blow
 *  of the player's first reached him. That step is kept until the attempt starts over: whatever else reaches him in it is turned too. */
const STANDING = new WeakMap<PhysicsWorld, Map<number, number | null>>();
export function setStandsBy(world: PhysicsWorld, id: number, stands: boolean): void {
  let s = STANDING.get(world);
  if (!s) STANDING.set(world, (s = new Map()));
  if (stands) s.set(id, null);
  else s.delete(id);
}
/** WHOSE COMPANY WAITS (Battle.companies; the runner's: enemies/battle.ts): the player is, or was last, on another company's ground.
 *  Kept apart from STANDING: no blow marks these, so none makes them join. */
const WAITING = new WeakMap<PhysicsWorld, Set<number>>();
export function setCompanyWaits(world: PhysicsWorld, id: number, waits: boolean): void {
  let s = WAITING.get(world);
  if (!s) WAITING.set(world, (s = new Set()));
  if (waits) s.add(id);
  else s.delete(id);
}
/** Companies all of whose members are down (the runner's), by their place in the battle's list: their ground is ordinary ground. */
const FALLEN = new WeakMap<PhysicsWorld, Map<number, Set<number>>>();
export function setCompanyFallen(world: PhysicsWorld, groupId: number, index: number, fallen: boolean): void {
  let all = FALLEN.get(world);
  if (!all) FALLEN.set(world, (all = new Map()));
  let s = all.get(groupId);
  if (!s) all.set(groupId, (s = new Set()));
  if (fallen) s.add(index);
  else s.delete(index);
}
/** On the ground of a company of this battle that has not fallen? */
function onCompanies(world: PhysicsWorld, groupId: number, cs: readonly BattleCompany[], x: number, z: number): boolean {
  const down = FALLEN.get(world)?.get(groupId);
  return cs.some((c, i) => !down?.has(i) && onGround(c.ground, x, z));
}
/** Waiting for his way in the drill yard: he faces the player at his post like one who stands by, but turns NO blow (turnsStandingBy). */
const GATHERING = new WeakMap<PhysicsWorld, Set<number>>();
export function setGathering(world: PhysicsWorld, id: number, on: boolean): void {
  let ids = GATHERING.get(world);
  if (!on) { ids?.delete(id); return; }
  if (!ids) GATHERING.set(world, (ids = new Set()));
  ids.add(id);
}
/** Does he stand by now: waiting for the others, his company or his way? */
export function standsBy(world: PhysicsWorld, actor: { readonly id: number }): boolean {
  return !!world.level.battles && (STANDING.get(world)?.get(actor.id) === null || !!WAITING.get(world)?.has(actor.id) || !!GATHERING.get(world)?.has(actor.id));
}
/** When the player's blow reached him as he stood by (null: none has). */
export const struckStandingBy = (world: PhysicsWorld, id: number): number | null => STANDING.get(world)?.get(id) ?? null;
/** (deliverHit's, for every weapon) Is this a blow of the player's on one who stands by? He turns it, and it is marked: he joins.
 *  One whose company waits turns it too, and it is NOT marked: nothing makes him join but the player's coming onto his own ground. */
export function turnsStandingBy(ctx: SimContext, target: Actor, attackerId: number): boolean {
  const he = ctx.player;
  if (!ctx.level.battles || !he || attackerId !== he.id) return false;
  if (WAITING.get(ctx.physics)?.has(target.id)) return true;
  const all = STANDING.get(ctx.physics), at = all?.get(target.id);
  if (!all || at === undefined) return false;
  if (at === null) all.set(target.id, ctx.time);
  return at === null || at === ctx.time;
}

/** A player who runs onto the bridge to meet a tide may fight those members there,
 * not their neighbours. Never expand the open act's arena, even for one frame. */
const BRIDGE_FIGHTS = new WeakMap<PhysicsWorld, Map<number, Box3>>();
export function setBridgeFight(world: PhysicsWorld, id: number, box?: Box3): void {
  const current = BRIDGE_FIGHTS.get(world);
  if (!box) current?.delete(id);
  else if (current) current.set(id, box);
  else BRIDGE_FIGHTS.set(world, new Map([[id, box]]));
}
export function onBridgeTogether(world: PhysicsWorld, enemy: object, him: Vec3): boolean {
  const e = enemy as { id?: number; pos?: Vec3 };
  const box = e.id !== undefined && BRIDGE_FIGHTS.get(world)?.get(e.id);
  if (!box || !e.pos) return false;
  const inside = (p: Vec3) => p.x >= box.min.x && p.x <= box.max.x && p.z >= box.min.z && p.z <= box.max.z
    && p.y >= box.min.y && p.y <= box.max.y;
  return inside(e.pos) && inside(him);
}
const groupOf = (enemy: object): number | undefined => (enemy as { groupId?: number }).groupId;
const idOf = (enemy: object): number | undefined => (enemy as { id?: number }).id;

const IN_ACT = new WeakMap<PhysicsWorld, Map<number, ReadonlySet<number>>>();
/** (the runner's) Who of this battle HAS ARRIVED in the open act and fights in it (its `activeInAct`): the set itself, read as it stands at each question, so
 *  the runner may keep one and change it. null: nobody is told of (no act is open, or the battle is over). Only these are held to the arena (inArena). */
export function setArrivedInAct(world: PhysicsWorld, groupId: number, ids: ReadonlySet<number> | null): void {
  let all = IN_ACT.get(world);
  if (!all) IN_ACT.set(world, (all = new Map()));
  if (ids) all.set(groupId, ids);
  else all.delete(groupId);
}
/** Has the runner said that this member has arrived in his battle's open act? (For a class that must do something only then, beside asking inArena.) */
export function arrivedInAct(world: PhysicsWorld, member: object): boolean {
  const g = groupOf(member), id = idOf(member);
  return g !== undefined && id !== undefined && !!IN_ACT.get(world)?.get(g)?.has(id);
}
/** THE ARENA (the Lead, 25 Dec): may this enemy CHOOSE x/z as a place of his own (a goal, a place round the player, a step back, a landing, a portal's
 *  exit)? For a member who HAS ARRIVED in the open act of a battle of acts (setArrivedInAct), exactly what holds for the PLAYER there: the open act's ground
 *  and the strip round it (onActiveGround), so that no member can stand where the player is outside. Yes always for everybody else: whoever has no battle of
 *  acts, one who is still on his way in or waits for his own act (his way and his post lie on memberGround), while the battle is won or asleep, and while
 *  no act is open (between two acts onActiveGround answers for all of them). So a class asks it with no condition of its own, and nothing moves until the
 *  runner names somebody. Asked of his own feet it says whether he may open a warning: beyond the strip, no. */
export function inArena(world: PhysicsWorld, member: object, x: number, z: number, y?: number): boolean {
  if (!arrivedInAct(world, member)) return true;
  const b = battleOf(world.level, groupOf(member));
  if (!b?.ground || !(b as GardenBattleV2).acts?.length) return true;
  if (WON.get(world)?.has(b.groupId) || ASLEEP.get(world)?.has(b.groupId) || !ACT_GROUND.get(world)?.has(b.groupId)) return true;
  return onActiveGround(world, b, x, z, y);
}
/** Where one who is held to the arena and finds himself beyond its strip walks back to: the place nearest to `from` on the open act's ground itself
 *  (a quarter metre inside its edge, where a box is wide enough; a closed part or a passage is no such place). y is `from`'s: he walks, the floor is his own
 *  class's to find. null: he is held to no arena (inArena is yes everywhere for him), or the open act has no ground that is open. One answer for every
 *  class, so that two of them never choose different ways back. */
export function nearestInArena(world: PhysicsWorld, member: object, from: Vec3): Vec3 | null {
  if (!arrivedInAct(world, member)) return null;
  const b = battleOf(world.level, groupOf(member));
  const act = b && !WON.get(world)?.has(b.groupId) && !ASLEEP.get(world)?.has(b.groupId) ? ACT_GROUND.get(world)?.get(b.groupId) : undefined;
  if (!b || !act) return null;
  let best: Vec3 | null = null, least = Infinity;
  for (const q of act) {
    const mx = Math.min(0.25, (q.max.x - q.min.x) / 2), mz = Math.min(0.25, (q.max.z - q.min.z) / 2);
    const x = clamp(from.x, q.min.x + mx, q.max.x - mx), z = clamp(from.z, q.min.z + mz, q.max.z - mz);
    const d = (x - from.x) ** 2 + (z - from.z) ** 2;
    if (d < least && onActiveGround(world, b, x, z, from.y, false)) {
      least = d;
      best = { x, y: from.y, z };
    }
  }
  return best;
}
const OUTLINE = new WeakMap<Battle, { ground: Battle['ground']; starts: Box3 | undefined; x0: number; x1: number; z0: number; z1: number }>();
/** The rectangle round every ground this battle can ever have, its strip and its mark: beyond it nobody is on its ground, whichever act or part is open.
 *  Worked out once, and again when its `ground` or its mark is another object than it was (the garden's mark is replaced before its Sim is made). Boxes changed
 *  in place it does not see, no more than EVER, MEMBERS and WHOLE do: after the first question a battle's boxes must not change, and setActiveActGround may
 *  only be given boxes of that battle (the runner gives it Battle.ground and its acts' grounds). */
function outlineOf(b: Battle) {
  const { starts } = b as GardenBattleV2;
  let o = OUTLINE.get(b);
  if (!o || o.ground !== b.ground || o.starts !== starts) {
    o = { ground: b.ground, starts, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const { min, max } of [...(possibleGround(b) ?? []), ...(allGround(b) ?? []), ...stripOf(b), ...(starts ? [starts] : [])]) {
      o.x0 = Math.min(o.x0, min.x);
      o.x1 = Math.max(o.x1, max.x);
      o.z0 = Math.min(o.z0, min.z);
      o.z1 = Math.max(o.z1, max.z);
    }
    OUTLINE.set(b, o);
  }
  return o;
}
/** Is x/z on the wrong side of an unwon battle's edge for this enemy: a member off his ground, anyone else on it? With companies a member's
 *  ground is his own company's alone, and a fallen company's is closed to nobody. (A wisp has no company: all their grounds are its own, to the end.)
 *  `his`: x/z is where the player stands or threw from, no place of the enemy's own; only then is a part whose `ids` are down (GroundWhileAlive) outside for a member. */
export function wrongSide(world: PhysicsWorld, enemy: object, x: number, z: number, his = false, y?: number, strike = false): boolean {
  const all = world.level.battles;
  if (!all) return false;
  const g = groupOf(enemy), won = WON.get(world), asleep = ASLEEP.get(world);
  for (const b of all) {
    // (somebody else's battle, and nowhere near it: a route search asks this for thousands of places)
    if (b.groupId !== g) {
      const o = outlineOf(b);
      if (x < o.x0 || x > o.x1 || z < o.z0 || z > o.z1) continue;
    }
    if (won?.has(b.groupId) || asleep?.has(b.groupId)) continue;
    const cs = companiesOf(b);
    if (!cs) {
      const mine = b.groupId === g;
      // (a closed room, `room`, as the drill yard: until its alarm his blow from outside its floor counts; after it, it is turned)
      if (mine && his && (b.yard || b.room) && (strike ? !ALARM.get(world)?.has(b.groupId) : SHOUT.has(enemy))) continue;
      if (!mine && !his && unbegun(world, b)) continue; // (an outsider walks over the mark as over any floor)
      if (b.ground && (mine && !his ? onGround(memberGround(b)!, x, z) : onActiveGround(world, b, x, z, y)) !== mine) return true;
    } else if (b.groupId !== g) {
      if (onCompanies(world, b.groupId, cs, x, z)) return true;
    } else {
      const own = companyOf(cs, idOf(enemy));
      if (own ? !onGround(own.ground, x, z) : !cs.some((c) => onGround(c.ground, x, z))) return true;
    }
  }
  return false;
}
/** One whose company waits sees the player on another company's ground, as whoever stands by does: guard up, his eyes on him. (He begins nothing for it, and
 *  turns what reaches him: standsBy, turnsStandingBy.) On no company's ground, or on a fallen one's, the player is outside for him too. */
function looksOn(world: PhysicsWorld, enemy: object, x: number, z: number): boolean {
  const id = idOf(enemy);
  if (id === undefined || !WAITING.get(world)?.has(id)) return false;
  const b = battleOf(world.level, groupOf(enemy));
  if (!b) return false;
  const cs = companiesOf(b);
  return !!cs && onCompanies(world, b.groupId, cs, x, z);
}
/** m: how near a fighting member the player may stand BEYOND the strip and still be in the fight with that member; and how far above or below him. */
export const EDGE_REACH = 3.5, EDGE_REACH_UP = 1.5;
/** (for a bench: how often the one ray of the rule below was cast) */
export const EDGE_STATS = { reachRays: 0 };
/** AT ARM'S LENGTH THERE IS NO EDGE (the captain, 25 Dec; summer's arm K, ordinary 5: seven stood a metre from him on the strip, looked round and did
 *  nothing, because he stood half a metre beyond it). In a battle of ACTS with a strip, while an act is open: between the player and a member who HAS
 *  ARRIVED in that act, does not stand by, and stands on the open act's ground or its strip himself, no edge lies while the player is within EDGE_REACH of
 *  him (and EDGE_REACH_UP in height), no farther beyond the strip than that, in no passage and on no closed part, with nothing solid between the two.
 *  ONLY HIS OWN BATTLE'S EDGE is waived: a player who stands on another unwon battle's ground is across THAT battle's edge, however near (the Enemies
 *  coder's review). It is the one question, so it holds for his seeing, his hearing and the player's hits alike. Nobody steps beyond the strip for it (inArena is not
 *  asked here). One ray, cast only when everything else holds: for a player who is on the ground, or nobody's neighbour, it costs nothing. */
export function atArmsLength(ctx: SimContext, enemy: object, him: { pos: Vec3 }): boolean {
  const b = battleOf(ctx.level, groupOf(enemy)), v2 = b as GardenBattleV2 | undefined, e = enemy as { id?: number; pos?: Vec3 };
  if (!b?.ground || !v2?.acts?.length || !((v2.strip ?? 0) > 0) || !e.pos || e.id === undefined) return false;
  const w = ctx.physics;
  if (!ACT_GROUND.get(w)?.has(b.groupId) || !arrivedInAct(w, enemy) || standsBy(w, e as { id: number })) return false;
  const dx = him.pos.x - e.pos.x, dz = him.pos.z - e.pos.z;
  if (dx * dx + dz * dz > EDGE_REACH * EDGE_REACH || Math.abs(him.pos.y - e.pos.y) > EDGE_REACH_UP) return false;
  if (!onActiveGround(w, b, e.pos.x, e.pos.z, e.pos.y) || !onActiveGround(w, b, him.pos.x, him.pos.z, him.pos.y, true, EDGE_REACH)) return false;
  const won = WON.get(w), asleep = ASLEEP.get(w);
  for (const o of ctx.level.battles!) {
    if (o === b || won?.has(o.groupId) || asleep?.has(o.groupId)) continue;
    const cs = companiesOf(o);
    if (cs ? onCompanies(w, o.groupId, cs, him.pos.x, him.pos.z) : !!o.ground && onActiveGround(w, o, him.pos.x, him.pos.z, him.pos.y)) return false;
  }
  EDGE_STATS.reachRays++;
  return w.lineOfSight({ x: e.pos.x, y: e.pos.y + 1, z: e.pos.z }, { x: him.pos.x, y: him.pos.y + 1, z: him.pos.z });
}
/** Does such an edge lie between this enemy and the player, or does its battle sleep? The one question for SEEING, HEARING, springing on him AND for the
 *  player's hits, so that they cannot drift apart. SLEEP holds for every member of the sleeping battle, with a ground or without, whatever his class. The
 *  EDGE is there only for an enemy who keeps to it himself: any other is an ordinary enemy to the player in both directions, wherever the two stand (the
 *  Lead 859f8e5e, fba43511: she could not see him, and his throws struck her all the same). */
export function edgeBetween(ctx: SimContext, enemy: object, him: { id: number; pos: Vec3 } | null, strike = false): boolean {
  return !!ctx.level.battles && !!him && him.id === ctx.player?.id
    && (!!ASLEEP.get(ctx.physics)?.has(groupOf(enemy)!) || (!onBridgeTogether(ctx.physics, enemy, him.pos) && wrongSide(ctx.physics, enemy, him.pos.x, him.pos.z, true, him.pos.y, strike) && keepsToEdge(ctx.physics, enemy as Actor) && !looksOn(ctx.physics, enemy, him.pos.x, him.pos.z) && !atArmsLength(ctx, enemy, him)));
}
const classOf = (e: EnemySpawn): string => e.boss ?? (e.kind === 'ninja' ? e.class ?? 'blade' : e.kind);
const KEEPS = new WeakMap<Actor, boolean>();
/** Does this enemy himself keep to the edges? A member of a battle does (one it raises itself, a wisp, carries its group and is one), and an outsider
 *  whose class has its part (BATTLE_READY). Of one with no spawn in the level nobody knows it: he does not, the doubt is the player's. So a class that
 *  joins the list has to ask the sight rule with its own actor: a bare place and yaw (king.ts) is nobody here, and he would see where a hit on him is turned. */
export function keepsToEdge(world: PhysicsWorld, enemy: Actor): boolean {
  if (battleOf(world.level, groupOf(enemy))?.ground) return true;
  let keeps = KEEPS.get(enemy); // (asked at every hit: his spawn is looked up once)
  if (keeps === undefined) {
    const spawn = world.level.spawns.enemies.find((e) => e.id === enemy.id);
    KEEPS.set(enemy, (keeps = !!spawn && BATTLE_READY.has(classOf(spawn))));
  }
  return keeps;
}
/** m a throw begins over his feet: the motor's chest (0.6 of his height, 1.02), where every star and bolt is let go. */
export const THROW_CHEST_Y = BODY_SIZE.player.height * 0.6;
/** A THROW IS ASKED BY HIS FEET, NOT HIS CHEST (the Lead, ae93a3d8, 664ad19b): else who throws at the top of a jump under a roof is 'on' it 1.02 m sooner than by his feet.
 *  A crouched throw is judged ~0.39 m low (a hit does not say whether he crouched), so `above` is set at least 0.4 m below the floor it stands for.
 *  (The 1e-6: feet at exactly `above` are on it, whatever adding and taking off the chest's height has rounded.) */
export const feetOfThrow = (from: Vec3): Vec3 => ({ x: from.x, y: from.y - THROW_CHEST_Y + 1e-6, z: from.z });
/** A hit of the player's across it, on an enemy who keeps to it; any other is an ordinary enemy to him, wherever the two stand. A THROW belongs to the place he let it go from (`from`: the hit's `thrownFrom`; the Lead, 427046ef, as in the
 *  Shogun's hall): thrown on the ground it counts although he has stepped out, thrown from outside it is turned although he has stepped in. Its height is asked by his feet (feetOfThrow).
 *  Everything else, ground he left burning too, belongs to where he stands as it lands. */
export const hitCrossesEdge = (ctx: SimContext, target: Actor, attackerId: number, from?: Vec3): boolean =>
  !!ctx.level.battles && !!ctx.player && attackerId === ctx.player.id && target.faction === 'enemy'
  && (edgeBetween(ctx, target, from ? { id: attackerId, pos: feetOfThrow(from) } : ctx.player, true) || notBegun(ctx.physics, target));
/** The first blow into a quiet drill yard may come from the doorstep. Close its edge as the alarm goes up. */
const ALARM = new WeakMap<PhysicsWorld, Set<number>>();
// Only the member being told of the first blow may hear of a player across this edge. Not his steps or the next blow.
const SHOUT = new WeakSet<object>();
export function tellAcrossYard(member: object, tell: () => void): void {
  SHOUT.add(member);
  try { tell(); } finally { SHOUT.delete(member); }
}
export function setYardAlarm(world: PhysicsWorld, group: number, raised: boolean): void {
  let ids = ALARM.get(world);
  if (!raised) { ids?.delete(group); return; }
  if (!ids) ALARM.set(world, (ids = new Set()));
  ids.add(group);
}
/** A battle that begins on a mark (`starts`) and has not. TODAY THAT IS THE GARDEN'S ALONE (the four seasons): from everywhere else its edge turns his blows already, and on the mark they do nothing either
 *  until it has begun (one step). Nobody notices anything by this. (Whoever gives another battle a mark decides whether a first star from afar shall count there.) */
function notBegun(world: PhysicsWorld, target: object): boolean {
  // (asked for every candidate of a throw or a lock: a battle without a mark is passed over at the first look)
  for (const b of world.level.battles!) if ((b as GardenBattleV2).starts && b.groupId === groupOf(target)) return unbegun(world, b) && !WON.get(world)?.has(b.groupId);
  return false;
}
/** For Steering.closed: a step that would take this enemy over to the wrong side (one that is there may walk back). Undefined: no battles. */
export function closedGround(world: PhysicsWorld, enemy: object): ((from: Vec3, x: number, z: number) => boolean) | undefined {
  return world.level.battles && ((from, x, z) => wrongSide(world, enemy, x, z) && !wrongSide(world, enemy, from.x, from.z));
}
/** The ground (his company's, if he has one) that takes the place of this member's own leash; null: he keeps his own (no battle or no ground, won, asleep, or his spawn
 *  has a `guardBox`, which is narrower). */
export function heldGround(world: PhysicsWorld, actor: Actor): readonly Box3[] | null {
  const b = battleOf(world.level, groupOf(actor));
  if (!b?.ground || WON.get(world)?.has(b.groupId) || ASLEEP.get(world)?.has(b.groupId)) return null;
  let own = OWN_BOX.get(actor); // (asked every step: his spawn is looked up once)
  if (own === undefined) OWN_BOX.set(actor, (own = !!world.level.spawns.enemies.find((e) => e.id === actor.id)?.guardBox));
  return own ? null : groundParts(b) || (b as GardenBattleV2).strip ? memberGround(b)! : (ownGround(world.level, actor) ?? b.ground);
}
/** Has his spawn a narrower box of its own? */
const OWN_BOX = new WeakMap<Actor, boolean>();
/** THE ONE PLACE THAT SAYS WHO HAS HIS PART: the classes that obey a battle in full, the edge and the turn. A class joins the list with its own part,
 *  not before, and only when its SEEING, its HEARING and its BEGINNING OF AN ATTACK all ask edgeBetween, its STEPS ask closedGround, and the same
 *  closedGround goes as `shut` into every offTrunkTop it calls (else one of them stays on a wall's top at the edge, and the battle hangs on him). The level check
 *  lets only these be members, and only for these is there an edge at all, for their senses and for the player's hits (edgeBetween, keepsToEdge). */
const BATTLE_READY: ReadonlySet<string> = new Set(['blade', 'wanderer', 'sorcerer', 'berserker', 'archer', 'phantom', 'wisp', 'bandit', 'lieutenant', 'heavy', 'sorceress']);

/** m a wisp rises from the player (wisp.ts coven.minFromPlayer, 3), and a little room. */
const WISP_ROOM = 3.5;
/** Is there a spot on this ground (a 1 m grid and its corners) from which nothing of it is WISP_ROOM away? */
function cramped(ground: readonly Box3[]): boolean {
  const corners = ground.flatMap((b) => [b.min.x, b.max.x].flatMap((x) => [b.min.z, b.max.z].map((z) => [x, z])));
  const reach = (x: number, z: number) => Math.max(...corners.map(([cx, cz]) => Math.hypot(cx - x, cz - z)));
  return ground.some((b) => {
    for (let x = b.min.x; x <= b.max.x; x++) for (let z = b.min.z; z <= b.max.z; z++) if (reach(x, z) < WISP_ROOM) return true;
    return false;
  });
}

/** m of water nobody of a battle may be knocked into, and how near its ground such water may not lie. */
const DEEP = 0.9, BESIDE = 2;
/** m a zone that only gives back (`returnOnly`) may reach onto a ground before it counts as water there: on open floor it would take him out of the fight (the Mechanics Lead). */
const RETURN_IN = 0.5;
/** A place with deep water (a river's, or a 'deepWater' zone) on this ground or beside it. Zones exactly; rivers every half metre, the edges
 *  included (a deep spot smaller than that is not found: nobody could stand in it). The land under
 *  the water is the terrain alone: ground on a deck or a bridge over deep water is refused too, though nobody could fall in there.
 *  `only`: the zones that only give back (`returnOnly`), or everything but them; absent: both. */
function deepWater(level: Level, ground: readonly Box3[], only?: 'returning' | 'water'): { x: number; z: number } | null {
  const land = new Heightfield(level.terrain);
  for (const b of ground) {
    const x0 = b.min.x - BESIDE, x1 = b.max.x + BESIDE, z0 = b.min.z - BESIDE, z1 = b.max.z + BESIDE;
    // (a zone that only gives back whoever comes down behind a wall, Zone.returnOnly, is passed over, as by everything that looks ahead: but not where it reaches onto the ground itself)
    const onto = (q: Box3, k: 'x' | 'z') => Math.min(q.max[k], b.max[k]) - Math.max(q.min[k], b.min[k]) > Math.min(RETURN_IN, (b.max[k] - b.min[k]) / 2);
    for (const { kind, box: q, returnOnly } of level.zones) if (kind === 'deepWater' && (!only || (only === 'returning') === !!returnOnly) && q.min.x <= x1 && q.max.x >= x0 && q.min.z <= z1 && q.max.z >= z0 && (!returnOnly || (onto(q, 'x') && onto(q, 'z'))))
      return { x: Math.max(q.min.x, x0), z: Math.max(q.min.z, z0) };
    if (only === 'returning') continue;
    const nx = Math.ceil((x1 - x0) / 0.5), nz = Math.ceil((z1 - z0) / 0.5);
    for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) {
      const x = Math.min(x0 + i * 0.5, x1), z = Math.min(z0 + k * 0.5, z1);
      for (const r of level.rivers) {
        const s = riverSample(r, x, z);
        if (s && s.dist <= s.halfWidth && s.surfaceY - land.height(x, z) > DEEP) return { x, z };
      }
    }
  }
  return null;
}

const p1 = (p: { x: number; z: number }): string => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
/** What the level check asks about ONE ground: the whole battle's, an act's, or a company's with its own members. `ground` undefined: it has none. `posts`: where the members' posts may lie, if not on it alone. */
interface Part { name: string; ground: readonly Box3[] | undefined; members: readonly EnemySpawn[]; posts?: readonly Box3[] }
function partsOf(level: Level, b: Battle): Part[] {
  const name = `Battle ${b.groupId}`, members = level.spawns.enemies.filter((e) => e.groupId === b.groupId), cs = companiesOf(b);
  // (each act's ground by itself: two that are never open together may well lie apart. The posts belong to the whole battle)
  if (!cs) return [
    { name, ground: everGround(b), members, ...(actGrounds(b).length ? { posts: allGround(b) } : {}) },
    ...((b as GardenBattleV2).acts ?? []).flatMap((a, i): Part[] => (a.ground ? [{ name: `${name}, act ${i + 1}`, ground: a.ground, members: [] }] : [])),
  ];
  return cs.map((c, i) => ({ name: `${name}, company ${i + 1}`, ground: c.ground?.length ? c.ground : undefined, members: members.filter((e) => c.ids.includes(e.id)) }));
}
const outsiders = (level: Level, b: Battle, ground: readonly Box3[] | undefined) => (ground ? overlooking(level, b.groupId, ground, classOf, (cls) => BATTLE_READY.has(cls)) : []);
/** Do two grounds share more than an edge? */
const overlap = (a: readonly Box3[] | undefined, b: readonly Box3[] | undefined): boolean =>
  !!a?.some((q) => b?.some((r) => q.min.x < r.max.x && r.min.x < q.max.x && q.min.z < r.max.z && r.min.z < q.max.z));
/** What whoever places a battle should know and decide himself, a plain sentence each: enemies near it whom nothing holds to their posts, and bosses who see its ground. No refusal. */
export const battleWarnings = (level: Level): string[] =>
  (level.battles ?? []).flatMap((b) => partsOf(level, b).flatMap((part) => outsiders(level, b, part.ground).filter((o) => o.how !== 'sees').map((o) => `${part.name}: ${o.spawn.id} (${classOf(o.spawn)}), posted at ${p1(o.from)}, ${o.how === 'free' ? `${o.far.toFixed(0)} m off, has no leash: can follow him onto this ground.` : `sees its ground at ${p1(o)}, ${o.far.toFixed(0)} m off: his fight would put this battle to sleep.`}`)));

/** Where the straight way from `a` to `b`, seen from above, first lies on none of these boxes; null: nowhere. (Reckoned from box to box, so that no gap is
 *  too narrow for it.) */
function leavesGround(ground: readonly Box3[], a: Vec3, b: Vec3): { x: number; z: number } | null {
  const spans = ground.map((q) => {
    let [from, to] = [0, 1];
    for (const k of ['x', 'z'] as const) {
      const d = b[k] - a[k];
      if (Math.abs(d) < 1e-9) {
        if (a[k] < q.min[k] || a[k] > q.max[k]) return null;
        continue;
      }
      const [s, t] = [(q.min[k] - a[k]) / d, (q.max[k] - a[k]) / d];
      [from, to] = [Math.max(from, Math.min(s, t)), Math.min(to, Math.max(s, t))];
    }
    return from <= to ? { from, to } : null;
  });
  for (let at = 0; ; ) {
    const next = Math.max(at, ...spans.map((q) => (q && q.from <= at + 1e-9 ? q.to : 0)));
    if (next >= 1) return null;
    if (next <= at) return { x: a.x + (b.x - a.x) * at, z: a.z + (b.z - a.z) * at };
    at = next;
  }
}
/** m: two pieces of one ground nearer to each other than this were meant to meet. A body and a margin: whose middle is in a narrower gap stands on both as far as anyone can see, and
 *  counts as outside (the Mechanics Lead 73810bed). A wider one is a hole, which everybody sees. */
const SEAM = 1;
/** What lies between two boxes along one axis: the stretch they share (`gap` 0), or the gap. */
const between = (k: 'x' | 'z', a: Box3, b: Box3) => {
  const lo = Math.max(a.min[k], b.min[k]), hi = Math.min(a.max[k], b.max[k]);
  return { from: Math.min(lo, hi), to: Math.max(lo, hi), gap: Math.max(0, lo - hi) };
};
/** ONE FIGHT ON ONE GROUND: a box that is joined to the first one neither directly nor through others; null: all are. (Touching at a corner alone joins nothing: nobody gets through a point.) */
function apart(ground: readonly Box3[]): Box3 | null {
  const joined = new Set(ground.slice(0, 1));
  for (const a of joined) for (const b of ground) {
    const X = between('x', a, b), Z = between('z', a, b);
    if (Math.max(X.gap, Z.gap) <= 1e-9 && Math.max(X.to - X.from, Z.to - Z.from) > 1e-9) joined.add(b); // (a Set grows while it is walked)
  }
  return ground.find((b) => !joined.has(b)) ?? null;
}
/** A seam between two pieces of a ground that do not quite meet, and what is left bare of it; null: none. Who crosses it is outside for a step, or not even that: a step may jump over a
 *  few millimetres, and what asks only where he stands never sees it (Sol f73a3334). So no level may have one. (Reckoned from the boxes' edges, no spacing.) */
function seamIn(ground: readonly Box3[]): { x: number; z: number; wide: number } | null {
  const cuts = (k: 'x' | 'z', from: number, to: number) => [from, ...ground.flatMap((q) => [q.min[k], q.max[k]]).filter((v) => v > from && v < to), to].sort((a, b) => a - b);
  for (const [i, a] of ground.entries()) for (const b of ground.slice(i + 1)) {
    const X = between('x', a, b), Z = between('z', a, b), wide = Math.max(X.gap, Z.gap);
    if (wide <= 1e-9 || wide >= SEAM) continue;
    // (two that face each other along a mere line: a hand's breadth round it, else there is nothing to look at; Sol on d3c301a1)
    for (const s of [X, Z]) if (s.to - s.from <= 1e-9) (s.from -= 0.005), (s.to += 0.005);
    const xs = cuts('x', X.from, X.to), zs = cuts('z', Z.from, Z.to);
    for (let n = 1; n < xs.length; n++) for (let m = 1; m < zs.length; m++) {
      const x = (xs[n - 1] + xs[n]) / 2, z = (zs[m - 1] + zs[m]) / 2;
      if (xs[n] - xs[n - 1] > 1e-9 && zs[m] - zs[m - 1] > 1e-9 && !onGround(ground, x, z)) return { x, z, wide };
    }
  }
  return null;
}
/** What is wrong with a level's battles, a plain sentence each; empty: nothing, or it has none. With companies, whatever is asked of a ground is asked of each company's. */
export function battleProblems(level: Level): string[] {
  const out: string[] = [], seen = new Set<number>();
  for (const b of level.battles ?? []) {
    const name = `Battle ${b.groupId}`, members = level.spawns.enemies.filter((e) => e.groupId === b.groupId), others = members.length - 1;
    const member = (id: number) => members.some((e) => e.id === id);
    const cs = companiesOf(b), parts = partsOf(level, b), all = wholeOf(b).ground, grounded = cs ? !!all?.length : !!all;
    if (seen.has(b.groupId)) out.push(`${name} is listed more than once.`);
    for (const e of members) {
      const cls = classOf(e);
      if (!BATTLE_READY.has(cls)) out.push(`${name}: ${e.id} (${cls}) is of a class that has no part of its own in battles yet.`);
    }
    // (his class's own pairing, one warning at a time among berserkers within 30 m whatever their groups, gives way to the shared turn, and without a ground nothing keeps the fights apart)
    if (!all?.length && members.some((e) => classOf(e) === 'berserker'))
      out.push(`${name} has a berserker but no ground: the berserkers' old pairing of warnings within 30 m, which the shared turn replaces, must be restored for such a battle before it is allowed.`);
    seen.add(b.groupId);
    if (b.keeps && !grounded) out.push(`${name} keeps its wounds but has no ground: there is none for him to leave.`);
    if (b.companies && !cs) out.push(`${name} has an empty list of companies.`);
    if (cs) {
      if (b.ground) out.push(`${name} has companies and a ground of its own: its ground is its companies' grounds; leave its own out.`);
      for (const e of members) {
        const n = cs.filter((c) => c.ids.includes(e.id)).length;
        if (n !== 1) out.push(`${name}: ${e.id} is in ${n ? `${n} companies` : 'no company'}, but every member belongs to exactly one.`);
      }
      cs.forEach((c, i) => {
        const his = parts[i].name;
        if (!c.ids.length) out.push(`${his} has no members.`);
        for (const id of c.ids) if (!member(id)) out.push(`${his}: ${id} is not one of the battle's members.`);
        if (!c.ground?.length) out.push(`${his} has no ground.`);
        for (let k = i + 1; k < cs.length; k++) if (overlap(c.ground, cs[k].ground)) out.push(`${his}: its ground overlaps that of company ${k + 1}.`);
      });
    }
    if (b.opening?.first !== undefined && !member(b.opening.first)) out.push(`${name}: opening.first ${b.opening.first} is not one of its members.`);
    const planned = new Set<number>([...(b.acts ?? []).flatMap((a) => a.company ?? []), ...(b.waves ?? []).flatMap((w) => w.ids)]);
    for (const s of (b.standBy ?? []) as readonly StandByV2[]) {
      // (a planned act-company id may be spawned only when its act opens; an unseen white created only then cannot be seen here)
      const m = members.find((e) => e.id === s.id) ?? (planned.has(s.id) ? level.spawns.enemies.find((e) => e.id === s.id) : undefined);
      if (!m && !planned.has(s.id)) out.push(`${name}: standBy ${s.id} is not one of its members.`);
      else if (s.fallen === undefined && !s.on?.length) out.push(`${name}: standBy ${s.id} has neither a number of fallen nor a place (on) that makes him join.`);
      else if (s.fallen !== undefined && !(s.fallen >= 1 && s.fallen <= others)) out.push(`${name}: standBy ${s.id} waits for ${s.fallen} fallen, but it must be 1 to ${others}.`);
      else if (b.up && m?.ambush?.unseen)
        out.push(`${name}: standBy ${s.id} waits unseen in a battle with up; Squad.mayRise counts a standing-by member as up, so an unseen white may not stand by when up is set.`);
      for (const id of s.also ?? []) if (!member(id) && !planned.has(id)) out.push(`${name}: standBy ${s.id} also joins for ${id}, who is not one of its members.`);
      if (s.on?.length && all && s.on.some((box) => !overlap([box], allGround(b) ?? all))) out.push(`${name}: standBy ${s.id} has a place (on) that does not touch the battle's ground.`);
    }
    if (b.standBy?.some((s) => s.id === b.opening?.first)) out.push(`${name}: ${b.opening!.first} is to attack first, but he stands by.`);
    for (const part of parts) if (part.members.length && part.members.every((e) => b.standBy?.some((s) => s.id === e.id)) && [...planned].every((id) => b.standBy?.some((s) => s.id === id))) out.push(`${part.name}: all its members stand by, so nobody fights.`);
    const lasting: readonly GroundWhileAlive[] | undefined = (b as BattleWithParts).groundWhileAlive;
    if (lasting?.length && !groundParts(b)) out.push(`${name} has groundWhileAlive, which adds to a ground of its own: it needs one, and can have no companies.`);
    lasting?.forEach((p, i) => {
      if (!p.boxes.length || !p.ids.length) out.push(`${name}: groundWhileAlive ${i + 1} has no ${p.boxes.length ? 'ids' : 'boxes'}.`);
      for (const id of p.ids) if (!member(id) && !planned.has(id)) out.push(`${name}: groundWhileAlive ${i + 1} waits for ${id}, who is not one of its members.`);
    });
    for (const o of level.battles!) if (o.groupId > b.groupId && overlap(allGround(wholeOf(b)), allGround(wholeOf(o))))
      out.push(`${name}: its ground overlaps that of battle ${o.groupId}.`);
    if (b.wisps && !grounded) out.push(`${name} has wisps but no ground.`);
    if (b.wisps && all && grounded && !onGround(all, b.wisps.from.x, b.wisps.from.z)) out.push(`${name}: the point its wisps rise from is outside its ground.`);
    if (b.well && !grounded) out.push(`${name} has a well but no ground.`);
    (b as GardenBattleV2).acts?.forEach((a, i) => a.ground && !a.ground.length && out.push(`${name}: act ${i + 1} has an empty ground.`));
    for (const part of parts) if (part.ground) out.push(...groundProblems(level, b, part, part.ground));
    out.push(...stripProblems(level, b));
  }
  return out;
}
/** m between two looks along the way out to a strip place, and how high a step he walks up there. */
const LOOK = 0.5, STEP_UP = 0.5;
/** m inside the edge at which the ground's floor is looked for: a wall on the edge itself has its top there, and over that one everything would be open. */
const INSIDE = 1.5;
/** The lowest floor at x/z with room for him crouched, a top that sheds passed over; none: the land. */
function lowestFloor(phys: PhysicsWorld, x: number, z: number): number {
  const earth = phys.terrainHeight(x, z);
  let low = earth;
  for (let g = phys.groundHeight(x, z); ; g = phys.groundHeight(x, z, g.y - 0.05)) {
    if (!g.solid?.slideTop && phys.isFree(box3(x - 0.05, g.y + 0.1, z - 0.05, x + 0.05, g.y + CROUCH_HEIGHT, z + 0.05))) low = g.y;
    if (g.y <= earth + 0.05) return low;
  }
}
/** m over the floor: plain built-edge climb reach from level-rules.md (Lead 664ad19b). A wall up to this height does not close a strip edge; only one out of reach does. */
const STRIP_OVER_WALL = 8.2;
/** THE STRIP ONLY MATTERS ACROSS AN OPEN EDGE (the Lead, ae93a3d8, 664ad19b): its places outside the ground, one every metre and its rims, to which either a line 1 m over the floor
 *  OR a line STRIP_OVER_WALL (8.2 m) over the floor from the nearest point of the ground is free of solids. (The line follows the floor in short pieces: a bank that falls away to deep
 *  water does not hide the water, and no wall's top is taken for the floor.) */
function openStrip(level: Level, b: Battle): { x: number; z: number }[] {
  const ground = [...(b.ground ?? []), ...actGrounds(b)], phys = new PhysicsWorld(level), out: { x: number; z: number }[] = [];
  const metres = (from: number, to: number): number[] => {
    const all = [from];
    for (let v = from + 0.5; v < to; v++) all.push(v); // (the middle of each metre: whatever is a metre wide has one inside it)
    return [...all, to];
  };
  const inward = (v: number, lo: number, hi: number): number => clamp(v, Math.min(lo + INSIDE, (lo + hi) / 2), Math.max(hi - INSIDE, (lo + hi) / 2));
  const open = (x: number, z: number): boolean => {
    let near = { x, z, far: Infinity, box: ground[0] };
    for (const box of ground) {
      const nx = clamp(x, box.min.x, box.max.x), nz = clamp(z, box.min.z, box.max.z), far = Math.hypot(x - nx, z - nz);
      if (far < near.far) near = { x: nx, z: nz, far, box };
    }
    const { min, max } = near.box, n = Math.max(1, Math.ceil(near.far / LOOK));
    const y0 = phys.groundHeight(near.x, near.z, lowestFloor(phys, inward(near.x, min.x, max.x), inward(near.z, min.z, max.z)) + STEP_UP).y;
    const clearAt = (lift: number): boolean => {
      let y = y0;
      let from: Vec3 = { x: near.x, y: y + lift, z: near.z };
      for (let i = 1; i <= n; i++) {
        const px = near.x + ((x - near.x) * i) / n, pz = near.z + ((z - near.z) * i) / n;
        y = phys.groundHeight(px, pz, y + STEP_UP).y;
        const to: Vec3 = { x: px, y: y + lift, z: pz };
        if (!phys.lineOfSight(from, to)) return false;
        from = to;
      }
      return true;
    };
    return clearAt(1) || clearAt(STRIP_OVER_WALL);
  };
  for (const q of stripOf(b)) for (const x of metres(q.min.x, q.max.x)) for (const z of metres(q.min.z, q.max.z)) if (!onGround(ground, x, z) && open(x, z)) out.push({ x, z });
  return out;
}
/** What is wrong with the strip round its grounds (Battle.strip), where he is still in the fight and its members come after him; empty: nothing, or it has none. Asked only of places he can walk
 *  out to (openStrip), and those are looked for only once something lies on the strip at all. */
function stripProblems(level: Level, b: Battle): string[] {
  const wide = stripOf(b), out: string[] = [], its = `Battle ${b.groupId}: its strip of ${(b as GardenBattleV2).strip} m`;
  if (!wide.length) return out;
  let places: { x: number; z: number }[] | undefined;
  const reached = () => (places ??= openStrip(level, b));
  /** (touching is not reaching in: `grow` a hair below 0) */
  const onto = (boxes: readonly Box3[] | undefined) => (boxes && overlap(wide, boxes) ? reached().find((p) => onGround(boxes, p.x, p.z, -1e-6)) : undefined);
  for (const c of level.checkpoints ?? []) if (c.shrine && onto((c as ShrineQuiet).quiet)) out.push(`${its} reaches into the quiet of shrine ${c.id} at ${p1(c.pos)}; nobody could attack him there.`);
  // (asked of every other one: its strip may reach where theirs does not)
  for (const o of level.battles ?? []) if (o.groupId !== b.groupId && onto(allGround(wholeOf(o)))) out.push(`${its} reaches onto the ground of battle ${o.groupId}.`);
  const back = deepWater(level, wide, 'returning') && onto(level.zones.filter((q) => q.kind === 'deepWater' && q.returnOnly).map((q) => q.box));
  if (back) out.push(`${its} reaches into a zone that gives him back, at ${p1(back)}; it would take him out of the fight.`);
  let wet: { x: number; z: number } | null = null;
  if (deepWater(level, wide, 'water')) for (const { x, z } of reached()) if ((wet = deepWater(level, [box3(x, 0, z, x, 0, z)], 'water'))) break;
  if (wet) out.push(`${its} has water deeper than ${DEEP} m on it or within ${BESIDE} m of it, at ${p1(wet)}.`);
  return out;
}
/** What is wrong with one ground, and with the posts on it. */
function groundProblems(level: Level, b: Battle, { name, members, posts: rawPosts }: Part, ground: readonly Box3[]): string[] {
  const posts = rawPosts ?? ground;
  const out: string[] = [];
  if (b.wisps && cramped(ground)) out.push(`${name}: its ground is too small for wisps; from somewhere on it no place to rise is ${WISP_ROOM} m from him.`);
  // (one who stood in deep water for good would keep the well shut. Until the one shared water rule is in, shared/water.ts: whoever is in water deeper
  // than he wades goes to the nearest dry place first. Then this does not go: it becomes "every member's class uses that rule", the Lead 97f15e8d)
  const wet = deepWater(level, ground);
  if (wet) out.push(`${name}: water deeper than ${DEEP} m lies on its ground or within ${BESIDE} m of it, at (${wet.x.toFixed(1)}, ${wet.z.toFixed(1)}); no battle may stand there until the shared water rule is in.`);
  for (const { spawn: e, from, x, z, far } of outsiders(level, b, ground).filter((o) => o.how === 'sees'))
    out.push(`${name}: ${e.id} (${classOf(e)}) keeps to no edge and sees its ground at ${p1({ x, z })} from ${p1(from)}, ${far.toFixed(0)} m off; he would attack into it outside its turn.`);
  for (const { hunt, x, z } of huntsOver(level, ground, classOf, (cls) => BATTLE_READY.has(cls)))
    out.push(`${name}: its ground lies on hunt ${hunt}'s, and ${!QUIET_PLACES.read ? 'no hunter reads quiet places yet: such a battle waits until one does' : `at ${p1({ x, z })} in none of that hunt's quiet places`}; its hunters would strike into it outside its turn.`);
  // (nobody may attack him in a shrine's own quiet: ground inside it would be a safe place in the battle. Seen from above, as the ground is; touching is not reaching in)
  for (const c of level.checkpoints ?? []) if (c.shrine && overlap(ground, (c as ShrineQuiet).quiet))
    out.push(`${name}: its ground reaches into the quiet of shrine ${c.id} at ${p1(c.pos)}; let it end where that begins.`);
  const seam = seamIn(ground);
  if (seam) out.push(`${name}: two pieces of its ground lie ${(seam.wide * 1000).toFixed(0)} mm apart at ${p1(seam)}; let them meet or overlap.`);
  const alone = apart(ground);
  if (alone) out.push(`${name}: its ground is not one piece; the part from ${p1(alone.min)} to ${p1(alone.max)} is joined to the rest nowhere.`);
  for (const e of members) if (!onGround(posts, e.pos.x, e.pos.z)) out.push(`${name}: the post of ${e.id} is outside its ground.`);
    else {
      // (he flies straight from where he waits to where he fights, and stops at the edge: there he would hang for good and attack nobody)
      const off = e.fightAt && classOf(e) === 'sorcerer' ? leavesGround(posts, e.pos, e.fightAt) : null;
      if (off) out.push(`${name}: ${e.id} would leave its ground at ${p1(off)}, on the straight way from his post to where he fights.`);
    }
  return out;
}

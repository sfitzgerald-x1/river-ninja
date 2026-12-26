// THE FOUR GROUPS OF THE GARDEN's BATTLE, the level's side (the user, 2026-12-24, and the Mechanics Lead's garden-battle.md, section 0): one group to a season, each out of its own door. It says
// WHO, FROM WHERE and TO WHERE; WHEN is the runner's (mechanics/enemies/battle.ts), and bringing them in is the game's (src/game). Switched off.
//
// IT IS PLACED ON THE FINISHED LEVEL (`placeGardenGroups`), before the game counts the battle's members and before a save is applied. Only the four keepers are in `level.spawns` from the start,
// each behind his shut door (the Sorceress on her balcony) and standing by; whoever comes later the runner knows by the acts' and the waves' lists and the game by `groupStage`, so nobody can be
// killed before his turn. Every height in the plan is the one the palace was built at; `palaceLift` carries it to the finished level.
//
// (`gardenBattle.ts` is the battle in its first order, which the game still reads; it goes when the game reads this one.)
import type { Battle, CharacterView, EnemySpawn, Level } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { COURT_GATE, COURT_POSTS } from './courtKeepers';
import { PAGODA, pagodaAt } from './courtPagoda';
import { DOOR_PARTS, doorPlaces, doorTag, stoneRolled, type GardenGroup } from './gardenDoors';
import { GARDEN_PLAN as P, type P2, type Rect } from './gardenPlan';
import { SPRING_REDS, SUMMER_ROW, springCrowd, type CrowdHide, type CrowdMember, SIEGE_IDS, summerCrowd, AUTUMN_IDS, AUTUMN_RISE, autumnCrowd } from './gardenWaves';
import { palaceLift } from './graph';
import { WINTER_CLASS, winterCrowd } from './winterWaves';
import { gardenDescents, type GardenDescent } from './templeCourt';

/** THE SWITCH */
export const GARDEN_BATTLE_GROUP = 530;
export const GARDEN_GROUPS_ON = { on: true }; // PREVIEW, never merge: on
export const GARDEN_GROUP = 530;
const GROUPS = [1, 2, 3, 4] as const;
type Class = NonNullable<EnemySpawn['class']>;

/** WHO THEY ARE, as the user settled them. The first of `keepers` has the entrance; `door`: they come out with him; `wall`: down that quarter's wall a little later; `far`: they shoot or cast. Ids from
 *  3110 on are nobody else's. (Autumn's wisps are the game's `GardenWisps`; winter's wraith is a member, a wisp with three lives) */
export const GARDEN_COMPANY = {
  // (spring's crowd, `gardenWaves.ts`: the lieutenant, nine bandits and nine bows; who comes back for them in the refill: 3132 to 3140 bows, 3141 to 3149 bandits)
  1: { keepers: [3081], door: [3098, 3120, 3121, 3094, 3095, 3096, 3097, 3122, 3123, 3124, ...SPRING_REDS.storm], wall: [], posted: [3088, 3089, 3130, 3131, 3125, 3126, 3127, 3128, 3129], caster: undefined, ghost: undefined },
  // (summer's crowd, `gardenWaves.ts`: 3222 and 3223 stand guard beside the knight on the tower; the siege and who comes back for it: SIEGE_IDS. The sorcerer comes with the siege)
  2: { keepers: [3110], door: [...SUMMER_ROW.map((m) => m.id), 3222, 3223], wall: [], posted: [3111, 3112, 3113], caster: 3105, ghost: undefined },
  3: { keepers: [3084], door: [...AUTUMN_IDS.reds, ...AUTUMN_IDS.whites], wall: [], posted: [3085, 3086, 3087, 3114], caster: undefined, ghost: undefined },
  // (winter's crowd, `winterWaves.ts`: everybody but the two blades comes by `later`, the wraith too, and nobody with the entrance)
  4: { keepers: [3080, 3115], door: [], wall: [], posted: [], caster: undefined, ghost: 3118 },
} as const;
const C = GARDEN_COMPANY;
const CLASS: ReadonlyMap<number, Class> = new Map<number, Class>([
  [3081, 'berserker'], [3110, 'heavy'], [3084, 'sorceress'], [3080, 'wanderer'], [3115, 'wanderer'], [3098, 'lieutenant'], [3105, 'sorcerer'], [3118, 'wisp'],
  ...[3094, 3095, 3096, 3097, 3120, 3121, 3122, 3123, 3124, 3141, 3142, 3143, 3144, 3145, 3146, 3147, 3148, 3149].map((id): [number, Class] => [id, 'bandit']),
  ...[3132, 3133, 3134, 3135, 3136, 3137, 3138, 3139, 3140].map((id): [number, Class] => [id, 'archer']),
  ...[...SUMMER_ROW.map((m) => m.id), ...AUTUMN_IDS.reds, ...AUTUMN_IDS.second.reds.flat(), ...SIEGE_IDS.guards, ...SIEGE_IDS.reds, ...SIEGE_IDS.back.reds, ...SPRING_REDS.storm, ...SPRING_REDS.gate, ...SPRING_REDS.wall, ...SPRING_REDS.half, ...SPRING_REDS.fall.flat(), ...SPRING_REDS.last.flat()].map((id): [number, Class] => [id, 'blade']),
  ...[...SIEGE_IDS.whites, ...SIEGE_IDS.back.whites].map((id): [number, Class] => [id, 'phantom']),
  ...[...SIEGE_IDS.bows, ...SIEGE_IDS.back.bows].map((id): [number, Class] => [id, 'archer']),
  ...[...AUTUMN_IDS.whites, AUTUMN_IDS.next, ...AUTUMN_IDS.second.whites, ...WINTER_CLASS.phantom].map((id): [number, Class] => [id, 'phantom']),
  ...WINTER_CLASS.blade.map((id): [number, Class] => [id, 'blade']), ...WINTER_CLASS.wisp.map((id): [number, Class] => [id, 'wisp']),
  ...GROUPS.flatMap((g) => C[g].posted.map((id): [number, Class] => [id, 'archer'])),
]);
export const classOfGroups = (id: number): Class | undefined => CLASS.get(id);

export type GardenSeason = NonNullable<CharacterView['gardenSeason']>;
const SEASONS: Record<GardenGroup, GardenSeason> = { 1: 'spring', 2: 'summer', 3: 'autumn', 4: 'winter' };
/** every id in a list of lists; what is no member's id (a list's seconds) is not in CLASS */
const idsIn = (o: unknown): number[] => (typeof o === 'number' ? (CLASS.has(o) ? [o] : []) : o && typeof o === 'object' ? Object.values(o).flatMap(idsIn) : []);
const SEASON: ReadonlyMap<number, GardenSeason> = new Map(([
  [1, [C[1], SPRING_REDS, [3132, 3133, 3134, 3135, 3136, 3137, 3138, 3139, 3140, 3141, 3142, 3143, 3144, 3145, 3146, 3147, 3148, 3149]]],
  [2, [C[2], SUMMER_ROW.map((m) => m.id), SIEGE_IDS]], [3, [C[3], AUTUMN_IDS]], [4, [C[4], WINTER_CLASS]],
] as [GardenGroup, unknown][]).flatMap(([g, who]) => idsIn(who).map((id): [number, GardenSeason] => [id, SEASONS[g]])));
/** WHOSE COLOURS HE WEARS (the user, 25 Dec: "can we make the ninjas match the color of their season?"): the season whose battle he belongs to; undefined for everybody else. Only drawn: the game puts it on his view. */
export const seasonOfGroups = (id: number): GardenSeason | undefined => SEASON.get(id);
/** all of the garden's people, for the rows */
export const GARDEN_IDS: readonly number[] = [...CLASS.keys()];

/** One who comes in, his feet: he stands at `from` first and goes to `to`, over the points `by` (round a wall's corner). `leap`: he jumps down instead. `after`: s after his door has opened. */
export interface GardenCome { id: number; class: Class; /** a leader who is only brought in: his colour and his health, for the spawn the game makes of him */ gardenLeader?: EnemySpawn['gardenLeader']; hpMul?: number; from: Vec3; by?: Vec3[]; to: Vec3; yaw: number; after: number; leap?: true; /** one of the crowd: 20 health, a quarter of a kill for his abilities (`EnemySpawn.fodder`) */ fodder?: true; /** an archer who asks for friends along her arrow's own arc (`EnemySpawn.tightFriendArc`) */ tightFriendArc?: true; /** his own piece of ground, which he never leaves; set down outside it he walks in first (`EnemySpawn.guardBox`) */ guardBox?: Box3 }
/** A season's door: `tag` its two shut leaves, `leaves` their boxes; `opens`: s from the start until its way is free, for so long they stay solid, and `after` counts from then; `inside` and `out`: the middle of the ground behind it and before it, `yaw` the way out */
export interface GardenDoor { tag: string; leaves: Box3[]; /** what of them stays solid while it stands open, where it is then drawn: winter's stone, rolled aside, course for course like `leaves`; nothing of the others, which go into the walls */ open: Box3[]; opens: number; inside: Vec3; out: Vec3; yaw: number; /** spring's: what closes the berserker's niche once he is out, movable like the leaves (`DOOR_PARTS.shutter`), and `room`, the niche behind it: it stays open while the player is in either */ shutter?: { tag: string; leaves: Box3[]; room: Box3 } }
/** THE PAGODA's DOOR (the captain, 24 Dec: shut in spring, summer and winter, lit and open in autumn): `leaves` the boxes of its two shut leaves, the only solids with `tag`; solid while they are drawn shut. `places`: all of the
 *  pagoda he can be in, both rooms with the stair and the balcony; the door never shuts while he is in one of them. `inside` and `out`: the middle of the ground behind it and before it, `yaw` the way out */
export interface PagodaDoor { tag: string; leaves: Box3[]; places: Box3[]; inside: Vec3; out: Vec3; yaw: number; /** THE SHUTTERS round the balcony, the only solids with this tag: solid, drawn, shut and open together with the door. The Sorceress waits behind them on her balcony, so that nobody sees her before her season */ shutters: { tag: string; boxes: Box3[] } }
/** Everything the game needs to bring them in, on the finished level. */
export interface GardenGroups {
  groupId: number;
  mark: Box3;
  grounds: Record<GardenGroup, Box3[]>;
  doors: Record<GardenGroup, GardenDoor>;
  pagoda: PagodaDoor;
  /** the keepers; the first of them gets the close-up */
  entrances: Record<GardenGroup, GardenCome[]>;
  /** who else comes with them, but not down a wall and not by a spell */
  arrivals: Record<GardenGroup, GardenCome[]>;
  /** who comes back in the season's refill, out of `hides`, by the ids of `Battle.acts[].refill` */
  returns: Partial<Record<GardenGroup, GardenCome[]>>;
  hides: CrowdHide[];
  /** where the others come down that quarter's wall; none in spring */
  descents: Record<GardenGroup, GardenDescent[]>;
  /** summer's sorcerer may warp in here */
  warps: Vec3[];
  /** autumn's wisps rise here */
  wisps: Vec3[];
  /** winter's wraith rises here, in his view (`EnemySpawn.patrol`) */
  graves: Vec3[];
  classOf(id: number): Class | undefined;
}

const EAST = Math.PI / 2, WEST = -Math.PI / 2, NORTH = 0;
/** where the sorceress comes down and fights: 2.5 m off her ground's middle, so that the cover rock at (22.5, 860.9) is out of her close-up */
const DUEL: P2 = [(P.duel.x0 + P.duel.x1) / 2, (P.duel.z0 + P.duel.z1) / 2 - 2.5];
/** the sorceress's post on the balcony, as built */
const HER = COURT_POSTS.find((p) => p.id === 3084)!.at;
/** 1 m under the balcony's floor, as built: no jump from the floor below brings his feet there, and whoever stands on the balcony is over it */
const LINE = 71.5;
/** half the pagoda's lower storey, main's, to its outer faces */
const ROOMS = { x: 5.92, z: 4.854 };
/** half its upper storey, main's, to its outer faces; the underside of the floor between the two rooms and the upper room's top, as built */
const UPPER = { x: 5.18, z: 4.246, under: 72.27, top: 77.39 };

const flat = (r: Rect, y0: number, y1: number): Box3 => box3(r.x0, y0, r.z0, r.x1, y1, r.z1);
/** a ground's boxes without what lies in `hole`, seen from above; the pieces share their edges exactly, so that no seam opens between them */
function without(ground: readonly Box3[], hole: Box3): Box3[] {
  return ground.flatMap(({ min: a, max: b }) => {
    const x0 = Math.max(a.x, hole.min.x), x1 = Math.min(b.x, hole.max.x), z0 = Math.max(a.z, hole.min.z), z1 = Math.min(b.z, hole.max.z);
    if (x0 >= x1 || z0 >= z1) return [box3(a.x, a.y, a.z, b.x, b.y, b.z)];
    const pieces: [number, number, number, number][] = [[a.x, a.z, x0, b.z], [x1, a.z, b.x, b.z], [x0, a.z, x1, z0], [x0, z1, x1, b.z]];
    return pieces.filter(([p, q, r, s]) => r > p && s > q).map(([p, q, r, s]) => box3(p, a.y, q, r, b.y, s));
  });
}
const { quiet: Q, off: OFF } = P.terrace;
function pagoda(up: number): { rooms: Box3; whole: Box3 } {
  const A = pagodaAt(), B = A.balcony, y0 = P.floor + up - 0.5, y1 = P.floor + up + 9.3;
  return { rooms: box3(A.x - ROOMS.x, y0, A.z - ROOMS.z, A.x + ROOMS.x, y1, A.z + ROOMS.z), whole: flat(B, y0, y1) };
}
/** THE TWO ROOMS for whoever walks indoors (`Battle.indoorRooms`): to the walls' inner faces, the stair in the lower one, the balcony and the ground under it in neither. They meet at the underside of the
 *  floor between them, so that every tread lies in one of the two */
function roomsWithin(up: number): Box3[] {
  const A = pagodaAt(), t = PAGODA.wall, north = A.z + UPPER.z - t, mid = UPPER.under + up;
  return [box3(A.x - ROOMS.x + t, P.floor + up - 0.5, A.z - ROOMS.z + t, A.x + ROOMS.x - t, mid, north), box3(A.x - UPPER.x + t, mid, A.z - UPPER.z + t, A.x + UPPER.x - t, UPPER.top + up, north)];
}
/** a ground less what is never part of one: the way in from gate 3's house to the foot of its steps, with as much round the entrance shrine's quiet as
 *  the fight's strip is wide */
const less = (ground: readonly Box3[], up: number): Box3[] => [flat({ x0: Math.min(P.terrace.floor.x0, Q.x0 - OFF), z0: P.bounds.z0, x1: Math.max(P.terrace.floor.x1, Q.x1 + OFF), z1: Q.z1 + OFF }, 0, 1), flat(P.terrace.down, 0, 1)].reduce<Box3[]>((g, hole) => without(g, hole), [...ground]);
/** how high a ground reaches over the floor: over the tower's top and a jump from there */
const OVER = 15;
/** (from 1.6 m under the floor, for the ice and the waters lie lower) */
const groundBox = (r: Rect, up: number, over = OVER): Box3 => flat(r, P.floor + up - 1.6, P.floor + up + over);
/** THE ROOM BEHIND A GATE lies outside the garden's bounds (autumn's with its last metre), and is its group's ground too: they wait in it, and whoever runs in after them has not left the fight. It touches the plan's ground
 *  at the wall's face or reaches into it. It ends at the room's ceiling: nobody in there is ever higher */
const roomsOf = (which: (g: GardenGroup) => boolean): Rect[] => doorPlaces().filter((d) => which(d.group)).map((d) => d.room);
const groundOf = (g: GardenGroup, up: number): Box3[] => less([...P.grounds[g].map((r) => groundBox(r, up)), ...roomsOf((q) => q === g).map((r) => groundBox(r, up, P.doors.high))], up);

/** WHO HOLDS THE TEMPLE'S GATE once its four by name are down and the garden is not won yet, the one to be marked first: winter's second ronin, then the wraith. */
export const GARDEN_GATE_HELD: readonly number[] = [C[4].keepers[1], C[4].ghost!];
/** The groups' places on this level, or null if the garden is not built. */
export function groupStage(level: Level): GardenGroups | null {
  const leavesOf = (g: GardenGroup) => level.solids.filter((s) => s.tag === doorTag(g)).map((s) => s.box);
  if (!leavesOf(2).length) return null;
  const up = palaceLift(level), G = P.berserkerGate, ph = new PhysicsWorld(level);
  const at = ([x, z]: P2, y: number = P.floor): Vec3 => ({ x, y: y + up, z }), onDeck = (x: number, z: number): Vec3 => ({ x, y: ph.groundHeight(x, z, P.floor + up + 4).y, z });
  const come = (id: number, from: Vec3, to: Vec3, yaw: number, after = 0, more: Partial<GardenCome> = {}): GardenCome => ({ id, class: CLASS.get(id)!, from, to, yaw, after, ...more });
  const doors = {} as Record<GardenGroup, GardenDoor>;
  for (const d of doorPlaces()) {
    const ahead = (m: number): P2 => (d.into === '+z' ? [d.mid, d.face + m] : [d.face + (d.into === '+x' ? m : -m), d.mid]);
    doors[d.group] = { tag: doorTag(d.group), leaves: leavesOf(d.group), open: d.group === 4 ? leavesOf(4).map(({ min, max }) => { const dz = stoneRolled(P.doors.opens[4]); return { min: { ...min, z: min.z + dz }, max: { ...max, z: max.z + dz } }; }) : [], opens: P.doors.opens[d.group], inside: at([(d.inside.x0 + d.inside.x1) / 2, (d.inside.z0 + d.inside.z1) / 2]), out: at(ahead(4)), yaw: d.into === '+z' ? NORTH : d.into === '+x' ? EAST : WEST };
  }
  for (const g of GROUPS) if (g === 4 ? doors[g].leaves.length < 2 : doors[g].leaves.length !== 2) throw new Error(`the garden's groups: door ${g} has ${doors[g].leaves.length} leaves, ${g === 4 ? "not winter's stone" : 'not 2'}`);
  const shutter = level.solids.filter((s) => s.tag === DOOR_PARTS.shutter).map((s) => s.box), N = G.walk;
  if (shutter.length !== 1) throw new Error(`the garden's groups: ${shutter.length} shutters before the berserker's niche, not 1`);
  doors[1].shutter = { tag: DOOR_PARTS.shutter, leaves: shutter, room: { min: { x: shutter[0].min.x, y: N.top + up, z: N.z0 }, max: { x: N.x1, y: N.top + N.high + up, z: N.z1 } } };
  /** beside the middle line of a door by `u` m, `m` m before its face (inside: negative) */
  const by = (g: 2 | 3 | 4, u: number, m: number): Vec3 => { const d = doorPlaces().find((q) => q.group === g)!; return at(d.into === '+z' ? [d.mid + u, d.face + m] : [d.face + m, d.mid + u]); };

  /** in the room behind a door's shut leaves, `m` m behind their front */
  const behind = (g: 2 | 3 | 4, u: number, m: number): Vec3 => { const d = doorPlaces().find((q) => q.group === g)!; return at(d.into === '+z' ? [d.mid + u, d.leaf - m] : [d.leaf - m, d.mid + u]); };

  // (WHOEVER ENDS TO THE SIDE goes straight out first: a step before the wall, still beside the middle line as he stood in the room, and only then he turns)
  const CLEAR = 1;
  /** summer's room and autumn's are only about 2 m deep behind their doors: whoever waits there stands in one row in the room's middle, this far behind the door's front */
  const row = (g: 2 | 3): number => { const d = doorPlaces().find((q) => q.group === g)!; return d.leaf - (d.inside.z0 + d.inside.z1) / 2; }, ROW = row(2), ROW3 = row(3);
  // SPRING's CROWD: whoever has a post from the start stands at it as the door opens (the camera is on the door then); the others run out, the lieutenant when his step has come
  const spring = springCrowd(level)!, one = (m: CrowdMember): GardenCome => come(m.id, m.from ?? m.post, m.post, m.yaw, 0, { fodder: true, ...(m.class === 'archer' ? { tightFriendArc: true as const } : {}), ...(m.by ? { by: m.by } : {}) });
  /** a bow over the north wall, at the reds' two places: the `k`th of them, three abreast, the next three 0.6 s later */
  const overWall = (m: CrowdMember, k: number): GardenCome => {
    const ways = gardenDescents(level).filter((d) => d.group === 1), d = ways[m.post.x < 72 ? 0 : 1], u = ((k % 3) - 1) * 1.1;
    return { ...one(m), from: { x: d.top.x + u, y: d.top.y, z: d.top.z }, by: [{ x: d.foot.x + u, y: d.foot.y, z: d.foot.z }], after: Math.floor(k / 3) * 0.6 };
  };
  const siege = summerCrowd(level)!, autumn = autumnCrowd(level)!;
  // THE TOWER's ARCHERS stand on its two terraces and see the seal (the Mechanics Lead). It has no stair: they step out along their own terrace
  const tower: readonly { from: Vec3; by: Vec3[]; to: Vec3 }[] = P.tower.archers.map(({ at: [x, z], top }, i) => {
    const { at: [cx, cz], r } = P.tower.platforms[i ? 1 : 0], a = Math.atan2(z - cz, x - cx) + 1.8 / r, d = Math.hypot(x - cx, z - cz);
    return { from: at([cx + d * Math.cos(a), cz + d * Math.sin(a)], top), by: [], to: at([x, z], top) };
  });
  // THE PAGODA's stand on its balcony, on the sides toward the garden's middle
  const sill = HER[1], [ax, az] = P.pagoda, high = (x: number, z: number): Vec3 => at([x, z], sill);
  const stands: readonly P2[] = [[ax + 4, az + 7.3], [ax + 6.4, az + 7.3], [ax + 8.7, az + 5], [ax + 8.7, az + 1.6]];
  /** AND FROM THERE EACH GOES TO HER OWN PIECE OF IT as the fight begins, and never leaves it (the Mechanics Lead 85573158; `stands` is the entrance's picture and stays): the north side with its western corner, the north-east corner, the
   *  east side, the south side with its western corner [x0, z0, x1, z1 from the pagoda's middle]. All four used to crowd at the railing nearest to him, 0.1 to 3.4 m apart, and lowered four bows in ten for each other. The two long
   *  ones are what still shoots at one west of the pagoda */
  const pieces: readonly (readonly [number, number, number, number])[] = [[-9.1, 4.7, 5, 7.7], [7.4, 4.9, 9.1, 7.7], [5.7, -1.5, 9.1, 0.4], [-9.1, -7.7, 7, -4.6]];
  const piece = ([x0, z0, x1, z1]: readonly [number, number, number, number]): Box3 => ({ min: high(ax + x0, az + z0), max: { ...high(ax + x1, az + z1), y: high(ax, az).y + 4 } });

  const pagodaLeaves = level.solids.filter((s) => s.tag === PAGODA.door.tag).map((s) => s.box);
  if (pagodaLeaves.length !== 2) throw new Error(`the garden's groups: ${pagodaLeaves.length} leaves in the pagoda's door, not 2`);
  const middle = (Math.min(...pagodaLeaves.map((q) => q.min.z)) + Math.max(...pagodaLeaves.map((q) => q.max.z))) / 2, face = Math.max(...pagodaLeaves.map((q) => q.max.x)), { rooms: lower, whole } = pagoda(up);
  const pagodaDoor: PagodaDoor = {
    tag: PAGODA.door.tag, leaves: pagodaLeaves, inside: at([face - 1.3, middle]), out: at([face + 3, middle]), yaw: EAST, shutters: { tag: PAGODA.shutter.tag, boxes: level.solids.filter((s) => s.tag === PAGODA.shutter.tag).map((s) => s.box) },
    places: [{ min: { ...lower.min }, max: { ...lower.max, y: LINE + up } }, { min: { ...whole.min, y: LINE + up }, max: { ...whole.max } }],
  };

  return {
    groupId: GARDEN_GROUP,
    pagoda: pagodaDoor,
    mark: flat(P.mark, P.floor + up - 0.5, P.floor + up + 6),
    grounds: { 1: groundOf(1, up), 2: groundOf(2, up), 3: groundOf(3, up), 4: groundOf(4, up) },
    doors,
    entrances: {
      // (from his niche over the gate, 5 m up, down before it)
      1: [come(3081, at(G.walk.stand, G.walk.top), at(G.lands), WEST)],
      // (THE CLIMB, the user: "show the doors open and them climbing the tower in the cutscene". The camera is on his door first; as it turns to the tower he is at its foot. Until spring is won he waits in the room behind the door)
      2: [come(3110, siege.leaps[0].low, siege.stand, Math.atan2(31 - siege.stand.x, 866 - siege.stand.z))],
      3: [come(3084, at([HER[0], HER[2]], HER[1]), at(DUEL), EAST)],
      4: [come(3080, by(4, -1, -2), by(4, -1, 3), EAST), come(3115, by(4, 1.4, -3), by(4, 2.2, 1.6), EAST, 1.2, { gardenLeader: 'winterAsh', hpMul: 1.5, by: [by(4, 1.4, CLEAR)] })],
    },
    arrivals: {
      1: [
        ...spring.crowd.map((m) => (spring.late.includes(m.id) ? overWall(m, spring.late.indexOf(m.id)) : one(m))), ...spring.storm.map(one),
        come(3098, at([G.x + 2.5, G.z]), at([G.x - 4.4, G.z]), WEST),
      ],
      2: [
        // (eight, in two rows behind the leaves, out in a stream: the two in the middle first)
        ...SUMMER_ROW.map((m) => come(m.id, behind(2, m.u, ROW + m.back), by(2, ...m.to), NORTH, m.after, { ...(m.fodder ? { fodder: true } : {}), by: [by(2, m.through, CLEAR)] })),
        ...C[2].posted.map((id, i) => come(id, tower[i].from, tower[i].to, WEST, 0.4 + i * 0.3, { by: tower[i].by })),
        ...siege.guards.map((g) => come(g.id, g.from, g.post, g.yaw, 0, { fodder: true })),
      ],
      3: [
        // (out from behind her wave, in two rows behind the leaves: the two in the middle first)
        ...autumn.row.map((m) => come(m.id, behind(3, m.u, ROW3 + m.back), by(3, ...m.to), NORTH, m.after, { fodder: true, by: [by(3, m.through, CLEAR)] })),
        // (they stand on the pagoda from the start: the entrance's last look goes to them (the user, 25 Dec: "we should pan to the archers on the pagoda before cutting"))
        ...C[3].posted.map((id, i) => come(id, high(...stands[i]), high(...stands[i]), EAST, 0, { guardBox: piece(pieces[i]) })),
      ],
      // (nobody: whoever is called with the entrance runs through its picture, and that is the two blades' alone)
      4: [],
    },
    // (THE ARCHERS among them come over the north wall, at the reds' two places, the western posts first, and do not wait at the gate behind the lieutenant's company (the Mechanics Lead). "At the seal the archers can be silent for up to about 16 s round the Butcher's fall; in those
    // seconds the Butcher, then a red and the lieutenant's company press him." Three abreast, the next three 0.6 s later)
    returns: { 1: spring.refill.members.map((m) => {
      const bows = spring.refill.members.filter((q) => q.class === 'archer').sort((a, b) => a.post.x - b.post.x), k = bows.indexOf(m);
      return k < 0 ? one(m) : overWall(m, k);
    }) },
    hides: [...spring.hides, ...siege.hides, ...autumn.hides, ...winterCrowd(level)!.hides],
    descents: ((all) => ({ 1: all.filter((d) => d.group === 1), 2: all.filter((d) => d.group === 2), 3: all.filter((d) => d.group === 3), 4: all.filter((d) => d.group === 4) }))(gardenDescents(level)),
    // (between the river and the tower, all within its archers' 40 m: whoever hunts him comes under their bows, the Mechanics Lead)
    warps: [at([82.5, 855.4]), at([66, 848.5]), at([62.5, 857.6]), at([70, 840.5])],
    wisps: AUTUMN_RISE.map(([x, z]) => onDeck(x, z)),
    graves: P.graves.map(([x, z]) => onDeck(x, z)),
    classOf: classOfGroups,
  };
}

/** THE LEADERS' COLOURS, the user's own choice: black cherry, forest pine, white (the second ronin comes in with winter: his stand in `entrances`) */
const LEADER: Partial<Record<number, NonNullable<EnemySpawn['gardenLeader']>>> = { 1: 'spring', 2: 'summer', 4: 'winter' };
/** On the finished level with the garden built: the four keepers at their places, the battle, and the temple's gate waiting for them. Returns the battle. */
export function placeGardenGroups(level: Level): Battle {
  const stage = groupStage(level), gate = level.barredGates?.find((g) => g.id === COURT_GATE.id), posted = COURT_POSTS.map((p) => p.id), E = level.spawns.enemies;
  if (!stage || E.filter((e) => posted.includes(e.id)).length !== posted.length || !gate?.keepers) throw new Error("the garden's groups: its doors, its posts or its gate are not on this level");
  if (E.some((e) => CLASS.has(e.id) && !posted.includes(e.id))) throw new Error("the garden's groups: somebody has one of their ids");
  const up = palaceLift(level), first = GROUPS.map((g) => C[g].keepers[0]), like = E.find((e) => e.id === 3081)!;
  // each keeper behind his own shut door, facing it; the Sorceress on her balcony, behind its shutters until autumn, and WITHOUT A FIGHTING PLACE OF HER OWN her class would put her down in the garden at once
  const keepers = GROUPS.map((g): EnemySpawn => {
    // (HEALTH, the user on 24 Dec: the Butcher twice a berserker's, the other three seasons' leaders one and a half times)
    const id = first[g - 1], own = E.find((e) => e.id === id), base = { ...(own ?? { ...like, id }), hpMul: g === 1 ? 2 : 1.5, ...(LEADER[g] ? { gardenLeader: LEADER[g] } : {}) }, d = stage.doors[g];
    if (g === 3) return { ...base, groupId: GARDEN_GROUP, class: 'sorceress', sorceressSeason: 'autumn', fightAt: { x: DUEL[0], y: P.floor + up, z: DUEL[1] } };
    return { ...base, groupId: GARDEN_GROUP, class: CLASS.get(id), ...(g === 1 ? {} : { pos: { ...d.inside }, yaw: d.yaw }) };
  });
  level.spawns.enemies = [...E.filter((e) => !posted.includes(e.id)), ...keepers];
  // THE GATE waits for the four by name. THAT ALONE IS NOT ENOUGH IN WINTER, whose second half begins when its two ronins are down: the game holds it until the battle is won (GARDEN_GATE_HELD)
  // (its `court` is the old court's, x -26 and up, and stays: the Butcher, the whites and the sorcerer go by it. The seasons reach further west and south, and there the line of the
  //  keepers has to stand as well: every season's own ground, ended at the bar like the court)
  const ground = GROUPS.flatMap((g) => stage.grounds[g]).filter((b) => b.min.z < gate.court.max.z).map((b) => box3(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, Math.min(b.max.z, gate.court.max.z)));
  level.barredGates = level.barredGates!.map((g) => (g === gate ? { ...g, groups: [GARDEN_GROUP], only: first, ground } : g));
  const W = springCrowd(level)!, M = summerCrowd(level)!, A = autumnCrowd(level)!, N = winterCrowd(level)!, bowsBack = [...W.refill.members.filter((m) => m.class === 'archer').map((m) => m.id), ...M.siege.bows, ...M.refill.bows];
  const far = GROUPS.flatMap((g): number[] => [...C[g].posted, ...(C[g].caster === undefined ? [] : [C[g].caster as number])]);
  // (the siege: a blow exchanged with the knight, wherever, or 5 s on the top)
  const engaged = { kind: 'engagedOn' as const, id: M.mains[0], box: M.anywhere, fallbackBox: M.top, anywaySec: M.anywaySec };
  const threes = (ids: readonly number[]): number[][] => ids.flatMap((_, i) => (i % 3 ? [] : [ids.slice(i, i + 3)]));
  /** SUMMER's TIMETABLE (the user, 25 Dec; the Mechanics Lead 54d2020c, b220e448): the first three of the wood's reds as six of the gate's eight have fallen, and three more each time three have fallen, counted over all of them: so two
   *  are always still there as the next three set out from the wood, 10 to 16 m off, and he is never left alone meanwhile. As the first of the two mains falls, whoever of the wood's first six has fallen comes back: 28
   *  in all at most, where the first count had 27 to 30 (e5204391). With all twelve it would be 34, for by then all twelve have fallen */
  const eight = SUMMER_ROW.map((r) => r.id), woodFrom = M.hides.map((h) => h.id);
  /** EACH THREE OUT OF ANOTHER HIDING PLACE than the one before (west, southwest, north, west again; the others only if that one is taken): the runner takes the first that is free, and with one list for all of them
   *  he stood 2 to 4 m from the only door and felled 28 of 60 threes before one of them could begin anything */
  const woodOf = (i: number): string[] => [woodFrom[i % 3], ...woodFrom.filter((_, k) => k !== i % 3)];
  const wood = threes(M.siege.reds).map((ids, i) => ({ ids, from: woodOf(i), when: { kind: 'fallenCount' as const, ids: [...eight, ...M.siege.reds.slice(0, 3 * i)], count: 6 + 3 * i } }));
  const fallen = (count: number) => ({ kind: 'fallenCount' as const, ids: W.crowd.map((m) => m.id), count });
  const battle: Battle = {
    groupId: GARDEN_GROUP, gap: 0.4, starts: stage.mark, strip: 4,
    // (all four together: whoever reads only this one still knows where the battle can be)
    ground: less([{ ...P.bounds, x0: P.hallCorner.x }, { ...P.bounds, x1: P.hallCorner.x, z0: P.hallCorner.z }].map((r) => groundBox(r, up)).concat(roomsOf(() => true).map((r) => groundBox(r, up, P.doors.high))), up),
    // THE PAGODA is ordinary ground, inside and on its balcony (the user, by the captain: no zone with a sign in a place he can clearly reach; the Mechanics Lead): it is shut but in autumn, and then the reds find the door and come up inside, the
    // whites rise beside him, and she casts up at him
    indoors: true, indoorRooms: roomsWithin(up), sorceressCastsUp: true,
    // (THE KNIGHT AND HIS TWO GUARDS keep the tower until the player's feet are near it or one of them is struck; read only while summer is open)
    leaps: M.leaps,
    // (THE KNIGHT HOLDS HIS TOWER, the captain and the Mechanics Lead, 24 Dec: until the player has stood on the top, has hurt him, or has stayed below for 25 s; his two guards keep to the same two platforms)
    towerHold: { id: M.mains[0], top: M.top, terrace: M.terrace, belowSec: 18 },
    // (the knight is in it from the start, wherever the player is: his 18 s of holding the tower (towerHold) began only once the player came near it, x 60 and beyond, and until then he never set out: the Mechanics Lead f9b04f77)
    standBy: [M.mains[0], ...M.guards.map((g) => g.id)].map((id, i, all) => ({ id, on: i ? [M.top, M.terrace] : [M.anywhere], also: all.filter((q) => q !== id) })),
    canopies: [flat(P.tower.crown.rect, P.tower.crown.from + up, P.tower.crown.to + up)],
    // (`gap`: the bows' own pause between two arrows, the Mechanics Lead; first figure, for 10 to 12 warnings a minute)
    // (winter's wraith has the far lane to itself; its whites and wisps strike in the blades')
    lanes: { far: [...far, ...bowsBack, 3084, C[4].ghost], gap: 3 }, hides: [...W.hides, ...M.hides, ...A.hides, ...N.hides],
    acts: GROUPS.map((g) => ({
      keeper: first[g - 1], ground: stage.grounds[g], press: g === 4 ? 3 : 4,
      ...(g === 3 ? { closeQuarters: stage.pagoda.places } : {}),
      // (spring's: six bows, the walk's three and the gate's six at once; three bandits and three bows as there is room; the lieutenant comes by `later`)
      company: g === 1 ? W.company : [...C[g].keepers.slice(1), ...C[g].door, ...C[g].posted, ...(C[g].caster === undefined || g === 2 ? [] : [C[g].caster as number])],
      ...(C[g].caster === undefined ? {} : { caster: C[g].caster as number }), ...(g === 4 ? { ends: 'all' as const } : {}),
      // (the mains by the Mechanics Lead's table, both ronins at once. Summer's, autumn's and winter's crowds follow; until then these are the companies the user named first)
      // (THE SIEGE: when the knight is engaged, wherever that is, or the player has stood on the top for 5 s. Out of the wood and the bamboo, only the sorcerer by himself; its fodder is restored once, as the first of the two mains falls)
      // (whitesUp: the user asked for the siege "with 2 white ninjas", so both take part while the knight lives; every other act keeps to one)
      // (casterHold: while the knight lives the sorcerer casts nothing, wherever the player is, the Mechanics Lead)
      // (laneSep: two different attackers' hits keep 1.5 s from each other in this act, where it is 1 s everywhere else: the captain's one change for summer's fourth count. At home 14 and 20 of 20 won where it was 9 and 17)
      ...(g === 2 ? { laneSep: 1.5, ends: 'all' as const, leaves: [...C[2].posted, ...M.siege.bows, ...M.refill.bows], whitesUp: 2, casterHold: { caster: M.caster, whileAlive: M.mains[0], box: M.anywhere }, refill: { ids: [...M.refill.reds.slice(0, 6), ...M.refill.bows, ...M.refill.whites], for: [...M.siege.reds.slice(0, 6), ...M.siege.bows, ...M.siege.whites], to: 6 + M.refill.bows.length + M.refill.whites.length, from: M.refill.from, batch: M.batch }, later: [
        // (the whites first: twelve reds would take all the room. From a hiding place he sees them come; they reach him by their own vanishing, the Mechanics Lead)
        { ids: M.siege.whites, from: M.hides.map((h) => h.id), when: engaged },
        // (after the first count, 11 and 3 of 20 won: until then all twelve came at once, on top of the knight, and before him he stood alone from 9 s to 31)
        ...wood,
        { ids: M.siege.bows, from: M.bowsFrom, when: engaged },
        { ids: [M.caster], when: engaged },
      ] } : {}),
      ...(g === 1 ? {} : { mains: g === 2 ? M.mains : g === 3 ? [3084] : N.mains, maxAlive: g === 3 ? A.maxAlive : g === 4 ? N.maxAlive : 16 }),
      // (WINTER: the reds after the entrance, a restore as the first blade falls, the lake 3 s after the second, and one more as the wraith has lost a life)
      ...(g === 4 ? { later: N.later, swell: N.swell, whitesUp: N.whitesUp } : {}),
      // (AUTUMN: her fighters behind the wave, then three and three reds through the same gate, by the fallen or as the pagoda's archers are down, and so on, 21 in all. The whites one after another by the fallen reds too, however many of them are up. SHE STANDS BY until nine reds are down, `leaderHold`: she begins nothing, no wisp rises, and she parries whatever he strikes or throws at her. No refill: her wisps come for the fallen. It ends as spring and summer do,
      // when she and every blade are down; the archers at their posts break off)
      ...(g === 3 ? { ends: 'all' as const, leaves: [...C[3].posted], whitesUp: A.whites.length + 1 + A.second.whites.length, leaderHold: { id: C[3].keepers[0], fallen: [...A.reds, ...A.second.reds.flat()], count: A.ladyAt }, later: [
        ...A.second.reds.map((ids, i) => ({ ids: [...ids], from: ['autumn-door'], when: i < 2 ? { kind: 'fallenCount' as const, ids: [...A.reds], count: A.second.redsAt[i], orAll: { ids: [...C[3].posted], afterSec: 0 } } : { kind: 'fallenCount' as const, ids: [...A.reds, ...A.second.reds.slice(0, i).flat()], count: A.second.redsAt[i] } })),
        ...[A.next, ...A.second.whites].map((id, i) => ({ ids: [id], from: ['autumn-door'], when: { kind: 'fallenCount' as const, ids: [...A.reds, ...A.second.reds.flat()], count: A.second.whitesAt[i] } })),
      ] } : {}),
      // (SPRING: the Butcher leaps in as the opening's end (the user, 25 Dec) and fights from the first second; the lieutenant comes as he falls, and his fall restores the crowd once)
      // (`leaves`: spring's walk and whoever comes back for it never keep it open; summer waits for every blade, only its archers break off, the Mechanics Lead)
      ...(g === 1 ? { mains: W.mains, ends: 'all' as const, leaves: [...W.refill.for, ...W.refill.members.map((m) => m.id)], maxAlive: W.maxAlive, refill: { ids: W.refill.members.map((m) => m.id), for: W.refill.for, to: W.refill.members.length, from: W.refill.from, batch: W.batch, own: W.refill.members.filter((m) => m.class === 'archer').map((m) => m.id) }, later: [
        { ids: [...SPRING_REDS.wall], when: fallen(W.reds.first) }, { ids: [...SPRING_REDS.gate], from: ['spring-door'], when: fallen(W.reds.second) },
        { ids: [...SPRING_REDS.half], when: { kind: 'healthAt' as const, id: W.mains[0], fraction: 0.5 } },
        // (the second half: the lieutenant in one group with three of his reds, so that it waits for four free places: called alone, a leader may be the seventeenth. WITHOUT `after`: with one the runner knows no direct handing over, and the walk's archers never come back; the breath is the gate's own sign, 3 s)
        { ids: [W.mains[1], ...SPRING_REDS.fall[0]], from: ['spring-door'], when: { kind: 'allFallen' as const, ids: [W.mains[0]] } },
        { ids: [...SPRING_REDS.fall[1]], after: W.breath, when: { kind: 'allFallen' as const, ids: [W.mains[0]] } },
        ...SPRING_REDS.last.map((ids, i) => ({ ids: [...ids], ...(i ? {} : { from: ['spring-door'] }), when: { kind: 'fallenCount' as const, ids: SPRING_REDS.fall.flat(), count: W.reds.last } })),
      ] } : {}),
    })),
    waves: GROUPS.map((g) => ({ ids: [...C[g].wall] })),
  };
  // (only enemies/aheadOfBattle.ts reads `classes`: most of them are called in as their act opens and stand in no list of the level until then. Without it nothing is prepared for them)
  Object.assign(battle, { classes: CLASS });
  level.battles = [...(level.battles ?? []).filter((b) => b.groupId !== GARDEN_GROUP), battle];
  return battle;
}

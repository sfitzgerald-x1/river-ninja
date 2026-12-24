// THE FOUR GROUPS OF THE GARDEN's BATTLE, the level's side (the user, 2026-12-24, and the Mechanics Lead's garden-battle.md, section 0): one group to a season, each out of its own door. It says
// WHO, FROM WHERE and TO WHERE; WHEN is the runner's (mechanics/enemies/battle.ts), and bringing them in is the game's (src/game). Switched off.
//
// IT IS PLACED ON THE FINISHED LEVEL (`placeGardenGroups`), before the game counts the battle's members and before a save is applied. Only the four keepers are in `level.spawns` from the start,
// each behind his shut door (the Sorceress on her balcony) and standing by; whoever comes later the runner knows by the acts' and the waves' lists and the game by `groupStage`, so nobody can be
// killed before his turn. Every height in the plan is the one the palace was built at; `palaceLift` carries it to the finished level.
//
// (`gardenBattle.ts` is the battle in its first order, which the game still reads; it goes when the game reads this one.)
import type { Battle, EnemySpawn, Level } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { COURT_GATE, COURT_POSTS } from './courtKeepers';
import { pagodaAt } from './courtPagoda';
import { doorPlaces, doorTag, type GardenGroup } from './gardenDoors';
import { GARDEN_PLAN as P, type P2, type Rect } from './gardenPlan';
import { palaceLift } from './graph';
import { gardenDescents, type GardenDescent } from './templeCourt';

/** THE SWITCH */
export const GARDEN_GROUPS_ON = { on: false };
export const GARDEN_GROUP = 530;
const GROUPS = [1, 2, 3, 4] as const;
type Class = NonNullable<EnemySpawn['class']>;

/** WHO THEY ARE, as the user settled them. The first of `keepers` has the entrance; `door`: they come out with him; `wall`: down that quarter's wall a little later; `far`: they shoot or cast. Ids from
 *  3110 on are nobody else's. (Autumn's wisps are the game's `GardenWisps`; winter's wraith is a member, a wisp with three lives) */
export const GARDEN_COMPANY = {
  1: { keepers: [3081], door: [3094, 3095, 3096, 3097, 3098], wall: [], posted: [3088, 3089], caster: undefined, ghost: undefined },
  2: { keepers: [3110], door: [3090, 3091], wall: [3092, 3093], posted: [3111, 3112, 3113], caster: 3105, ghost: undefined },
  3: { keepers: [3084], door: [3106, 3108], wall: [3107, 3109], posted: [3085, 3086, 3087, 3114], caster: undefined, ghost: undefined },
  4: { keepers: [3080, 3115], door: [3103, 3104], wall: [3116, 3117], posted: [], caster: undefined, ghost: 3118 },
} as const;
const C = GARDEN_COMPANY;
const CLASS: ReadonlyMap<number, Class> = new Map<number, Class>([
  [3081, 'berserker'], [3110, 'heavy'], [3084, 'sorceress'], [3080, 'wanderer'], [3115, 'wanderer'], [3098, 'lieutenant'], [3105, 'sorcerer'], [3118, 'wisp'],
  ...[3094, 3095, 3096, 3097].map((id): [number, Class] => [id, 'bandit']),
  ...[3090, 3091, 3092, 3093, 3108, 3109].map((id): [number, Class] => [id, 'blade']),
  ...[3103, 3104, 3106, 3107, 3116, 3117].map((id): [number, Class] => [id, 'phantom']),
  ...GROUPS.flatMap((g) => C[g].posted.map((id): [number, Class] => [id, 'archer'])),
]);
export const classOfGroups = (id: number): Class | undefined => CLASS.get(id);

/** One who comes in, his feet: he stands at `from` first and goes to `to`, over the points `by` (round a wall's corner). `leap`: he jumps down instead. `after`: s after his door has opened. */
export interface GardenCome { id: number; class: Class; from: Vec3; by?: Vec3[]; to: Vec3; yaw: number; after: number; leap?: true }
/** A season's door: `tag` its two shut leaves, `leaves` their boxes; `inside` and `out`: the middle of the ground behind it and before it, `yaw` the way out */
export interface GardenDoor { tag: string; leaves: Box3[]; inside: Vec3; out: Vec3; yaw: number }
/** Everything the game needs to bring them in, on the finished level. */
export interface GardenGroups {
  groupId: number;
  mark: Box3;
  grounds: Record<GardenGroup, Box3[]>;
  doors: Record<GardenGroup, GardenDoor>;
  /** the keepers; the first of them gets the close-up */
  entrances: Record<GardenGroup, GardenCome[]>;
  /** who else comes with them, but not down a wall and not by a spell */
  arrivals: Record<GardenGroup, GardenCome[]>;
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
function pagoda(up: number): { rooms: Box3; whole: Box3 } {
  const A = pagodaAt(), B = A.balcony, y0 = P.floor + up - 0.5, y1 = P.floor + up + 9.3;
  return { rooms: box3(A.x - ROOMS.x, y0, A.z - ROOMS.z, A.x + ROOMS.x, y1, A.z + ROOMS.z), whole: flat(B, y0, y1) };
}
/** (from 1.6 m under the floor, for the ice and the small lake lie lower, to over the ruin's and the path's highest place) */
const groundOf = (g: GardenGroup, up: number): Box3[] => without(P.grounds[g].map((r) => flat(r, P.floor + up - 1.6, P.floor + up + 9.3)), pagoda(up).rooms);

/** The groups' places on this level, or null if the garden is not built. */
export function groupStage(level: Level): GardenGroups | null {
  const leavesOf = (g: GardenGroup) => level.solids.filter((s) => s.tag === doorTag(g)).map((s) => s.box);
  if (!leavesOf(2).length) return null;
  const up = palaceLift(level), G = P.berserkerGate, walk = G.walk, ph = new PhysicsWorld(level);
  const at = ([x, z]: P2, y: number = P.floor): Vec3 => ({ x, y: y + up, z }), onDeck = (x: number, z: number): Vec3 => ({ x, y: ph.groundHeight(x, z, P.floor + up + 4).y, z });
  const come = (id: number, from: Vec3, to: Vec3, yaw: number, after = 0, more: Partial<GardenCome> = {}): GardenCome => ({ id, class: CLASS.get(id)!, from, to, yaw, after, ...more });
  // (spring's door is the berserker's gate; the others from the plan)
  const doors = { 1: { tag: doorTag(1), leaves: leavesOf(1), inside: at([(G.yard.x0 + G.yard.x1) / 2, G.z]), out: at([G.x - 4, G.z]), yaw: WEST } } as Record<GardenGroup, GardenDoor>;
  for (const d of doorPlaces()) {
    const ahead = (m: number): P2 => (d.into === '+z' ? [d.mid, d.face + m] : [d.face + m, d.mid]);
    doors[d.group] = { tag: doorTag(d.group), leaves: leavesOf(d.group), inside: at(ahead(-2.2)), out: at(ahead(4)), yaw: d.into === '+z' ? NORTH : EAST };
  }
  for (const g of GROUPS) if (doors[g].leaves.length !== 2) throw new Error(`the garden's groups: door ${g} has ${doors[g].leaves.length} leaves, not 2`);
  /** beside the middle line of a door by `u` m, `m` m before its face (inside: negative) */
  const by = (g: 2 | 3 | 4, u: number, m: number): Vec3 => { const d = doorPlaces().find((q) => q.group === g)!; return at(d.into === '+z' ? [d.mid + u, d.face + m] : [d.face + m, d.mid + u]); };

  const files: readonly [number, number, number, number][] = [[3.5, -1.6, 5.4, -1.9], [3.5, 1.6, 5.4, 1.9], [5.5, -1.6, 3.4, -1.9], [5.5, 1.6, 3.4, 1.9]];
  const ends: readonly P2[] = [[walk.archers[0][0], walk.z0 + 0.7], [walk.archers[1][0], walk.z1 - 0.7]];
  // THE RUIN's ARCHERS leap in over its broken wall, from its top on the east side onto the upper floor's edge toward the middle: he can get to each of them by stair and rubble
  const [rx, rz] = P.ruin.at, F = P.ruin.floor, brink: readonly P2[] = [[F.x0 + 0.9, rz + 4.9], [F.x0 + 0.9, rz + 1.2], [F.x0 + 0.9, rz - 2.3]];
  const wallTop = (z: number): Vec3 => { const x = rx + P.ruin.r - P.ruin.wall / 2 - 0.3; return { x, y: ph.groundHeight(x, z, P.floor + up + 12).y, z }; };
  // THE PAGODA's come out of the upper room by its door in the east, and round the balcony to the side toward the garden's middle
  const A = pagodaAt(), sill = HER[1], [ax, az] = P.pagoda, doorZ = (A.upperDoor.z0 + A.upperDoor.z1) / 2, high = (x: number, z: number): Vec3 => at([x, z], sill);
  const out = high(ax + 7.4, doorZ), corner = high(ax + 7.4, az + 6.2), stands: readonly [P2, boolean][] = [[[ax + 4, az + 7.3], true], [[ax + 6.4, az + 7.3], true], [[ax + 8.7, az + 5], false], [[ax + 8.7, az + 1.6], false]];

  return {
    groupId: GARDEN_GROUP,
    mark: flat(P.mark, P.floor + up - 0.5, P.floor + up + 6),
    grounds: { 1: groundOf(1, up), 2: groundOf(2, up), 3: groundOf(3, up), 4: groundOf(4, up) },
    doors,
    entrances: {
      // (from the walk over his gate, over its parapet and down before it. From the walk's back: his shoulders are wide, and nearer he brushes the parapet in his first step)
      1: [come(3081, at([walk.x1 - 1.3, G.z], walk.top), at([G.x - 8, G.z]), WEST)],
      2: [come(3110, by(2, 0, -2.2), by(2, 0, 5.5), NORTH)],
      3: [come(3084, at([HER[0], HER[2]], HER[1]), at(DUEL), EAST)],
      4: [come(3080, by(4, -1, -2), by(4, -1, 3), EAST), come(3115, by(4, 1.4, -3), by(4, 2.2, 1.6), EAST, 1.2)],
    },
    arrivals: {
      1: [
        ...C[1].door.slice(0, 4).map((id, i) => { const [a, u, b, v] = files[i]; return come(id, at([G.x + a, G.z + u]), at([G.x - b, G.z + v]), WEST); }),
        come(3098, at([G.x + 4.5, G.z]), at([G.x - 4.4, G.z]), WEST),
        ...C[1].posted.map((id, i) => come(id, at(ends[i], walk.top), at(walk.archers[i], walk.top), WEST)),
      ],
      2: [
        come(3090, by(2, -1.7, -3), by(2, -2.6, 3.4), NORTH, 0.8), come(3091, by(2, 1.7, -3), by(2, 2.6, 3.4), NORTH, 0.8),
        ...C[2].posted.map((id, i) => come(id, wallTop(rz + [2.5, 0.5, -1.5][i]), at(brink[i], F.top), WEST, 1.5 + i * 0.5, { leap: true })),
      ],
      3: [
        come(3106, by(3, -1.2, -3), by(3, -1.8, 4), NORTH, 0.6), come(3108, by(3, 1.2, -3), by(3, 2, 4), NORTH, 0.6),
        // (whoever has the farthest way goes first)
        ...C[3].posted.map((id, i) => { const [to, round] = stands[i]; return come(id, high(ax + 4.2, doorZ), high(...to), EAST, i * 0.7, { by: round ? [out, corner] : [out] }); }),
      ],
      // (straight through the door, then to the side)
      4: [come(3103, by(4, -2.2, -3), by(4, -3.4, 2.6), EAST, 0.8, { by: [by(4, -2.2, 0.8)] }), come(3104, by(4, 2.4, -3.6), by(4, 4.4, 3), EAST, 1.6, { by: [by(4, 2.4, 0.8)] })],
    },
    descents: ((all) => ({ 1: [], 2: all.filter((d) => d.group === 2), 3: all.filter((d) => d.group === 3), 4: all.filter((d) => d.group === 4) }))(gardenDescents(level)),
    // (before the ruin toward the middle, on its upper floor and beside it: from each he sees the middle)
    warps: [at([50, 856.5]), at([F.x0 + 2, rz + 3], F.top), at([40, 851]), at([54, 866])],
    wisps: P.wispsRise.map(([x, z]) => onDeck(x, z)),
    graves: P.graves.map(([x, z]) => onDeck(x, z)),
    classOf: classOfGroups,
  };
}

/** What `Battle` has for the four groups as soon as the runner's branch is on main (agreed with the Enemies coder, 24 Dec); until then this says it. */
export type GroupsBattle = Battle & { starts?: Box3; strip?: number; acts?: (NonNullable<Battle['acts']>[number] & { ground?: Box3[]; second?: number; ends?: 'all'; press?: number })[] };

/** On the finished level with the garden built: the four keepers at their places, the battle, and the temple's gate waiting for them. Returns the battle. */
export function placeGardenGroups(level: Level): GroupsBattle {
  const stage = groupStage(level), gate = level.barredGates?.find((g) => g.id === COURT_GATE.id), posted = COURT_POSTS.map((p) => p.id), E = level.spawns.enemies;
  if (!stage || E.filter((e) => posted.includes(e.id)).length !== posted.length || !gate?.keepers) throw new Error("the garden's groups: its doors, its posts or its gate are not on this level");
  if (E.some((e) => CLASS.has(e.id) && !posted.includes(e.id))) throw new Error("the garden's groups: somebody has one of their ids");
  const up = palaceLift(level), first = GROUPS.map((g) => C[g].keepers[0]), like = E.find((e) => e.id === 3081)!;
  // each keeper behind his own shut door, facing it; the Sorceress on her balcony, and WITHOUT A FIGHTING PLACE OF HER OWN her class would put her down in the garden at once
  const keepers = GROUPS.map((g): EnemySpawn => {
    const id = first[g - 1], own = E.find((e) => e.id === id), base = own ?? { ...like, id }, d = stage.doors[g];
    if (g === 3) return { ...base, groupId: GARDEN_GROUP, class: 'sorceress', fightAt: { x: DUEL[0], y: P.floor + up, z: DUEL[1] } };
    return { ...base, groupId: GARDEN_GROUP, class: CLASS.get(id), ...(g === 1 ? {} : { pos: { ...d.inside }, yaw: d.yaw }) };
  });
  level.spawns.enemies = [...E.filter((e) => !posted.includes(e.id)), ...keepers];
  // THE GATE waits for the four by name. THAT ALONE IS NOT ENOUGH IN WINTER, which ends when all seven are down: the game opens it as the battle is won
  level.barredGates = level.barredGates!.map((g) => (g === gate ? { ...g, groups: [GARDEN_GROUP], only: first } : g));
  const T = pagoda(up), far = GROUPS.flatMap((g): number[] => [...C[g].posted, ...(C[g].caster === undefined ? [] : [C[g].caster as number])]);
  const battle: GroupsBattle = {
    groupId: GARDEN_GROUP, gap: 0.4, starts: stage.mark, strip: 4,
    // (all four together: whoever reads only this one still knows where the battle can be)
    ground: without([flat({ ...P.bounds, x0: P.hallCorner.x }, P.floor + up - 1.6, P.floor + up + 9.3), flat({ ...P.bounds, x1: P.hallCorner.x, z0: P.hallCorner.z }, P.floor + up - 1.6, P.floor + up + 9.3)], T.rooms),
    // THE PAGODA: its inside, up to 1 m under the balcony's floor, is a passage, the first 2.5 s of each visit free; over that line it is ground while one of autumn's archers lives
    passage: [{ boxes: [T.rooms], below: up + LINE, grace: 2.5 }],
    groundWhileAlive: [{ boxes: [T.whole], ids: [...C[3].posted], above: up + LINE }],
    lanes: { far: [...far, 3084] },
    acts: GROUPS.map((g) => ({
      keeper: first[g - 1], ground: stage.grounds[g], press: g === 4 ? 3 : 4,
      company: [...C[g].keepers.slice(1), ...C[g].door, ...C[g].posted, ...(C[g].caster === undefined ? [] : [C[g].caster as number]), ...(C[g].ghost === undefined ? [] : [C[g].ghost as number])],
      ...(C[g].caster === undefined ? {} : { caster: C[g].caster as number }), ...(g === 4 ? { second: C[4].keepers[1], ends: 'all' as const } : {}),
    })),
    waves: GROUPS.map((g) => ({ ids: [...C[g].wall] })),
  };
  level.battles = [...(level.battles ?? []).filter((b) => b.groupId !== GARDEN_GROUP), battle];
  return battle;
}

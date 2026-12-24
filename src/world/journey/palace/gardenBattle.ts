// THE BATTLE IN THE GARDEN BEFORE THE SHOGUN's TEMPLE, the level's side of it (the Mechanics Lead's garden-battle.md): who fights in which act, where he comes
// from and where he goes. It says WHO and WHERE; WHEN is the runner's (mechanics/enemies/battle.ts), and bringing them in is the game's (src/game). Switched off.
//
// IT IS PLACED ON THE FINISHED LEVEL (`placeGardenBattle`), before the game counts the battle's members and before a save is applied. It is brought in act by act:
// `acts` says how many, and whoever belongs to a later one is not there at all. THE SORCERESS HAS NO STAND-IN: with fewer than four acts the balcony has its three archers alone.
//
// ONE WHO COMES LATER IS NOT IN `level.spawns`: the runner knows him by the acts' and the waves' lists, the game by `gardenStage`. Every height in the plan is the
// one the palace was built at; `palaceLift` carries it to the finished level.
import type { Battle, EnemySpawn, Level } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { COURT_GATE, COURT_POSTS, GARDEN_GROUND } from './courtKeepers';
import { pagodaAt } from './courtPagoda';
import { GARDEN_PLAN as P, type P2 } from './gardenPlan';
import { palaceLift } from './graph';
import { COURT, gardenDescents, type GardenDescent } from './templeCourt';

/** THE SWITCH: how many acts the battle has; 0: there is none, and the garden's eight are an ordinary group */
export const GARDEN_BATTLE_ON = { acts: 0 as 0 | GardenActs };
/** how many of its acts are built: two, three, or all four */
export type GardenActs = 2 | 3 | 4;
export const GARDEN_BATTLE_GROUP = 530;
/** s between the end of one attack and the next warning of its lane (the Lead's first guess) */
const GAP = 0.4;

type Class = NonNullable<EnemySpawn['class']>;
const run = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
/** WHO THEY ARE. The keepers and the archers have their posts in `courtKeepers.ts`; ids 3090 … 3109 are nobody else's. */
export const GARDEN_PEOPLE = {
  ronin: 3080, berserker: 3081, sorceress: 3084, tower: [3085, 3086, 3087], walk: [3088, 3089],
  wave1: run(3090, 4), bandits: run(3094, 4), lieutenant: 3098,
  wave3: { reds: run(3099, 4), whites: run(3103, 2) }, sorcerer: 3105,
  wave4: { whites: run(3106, 2), reds: run(3108, 2) },
} as const;
const W = GARDEN_PEOPLE;
const CLASS: ReadonlyMap<number, Class> = new Map<number, Class>([
  ...[...W.tower, ...W.walk].map((id): [number, Class] => [id, 'archer']), [W.ronin, 'wanderer'], [W.berserker, 'berserker'], [W.lieutenant, 'lieutenant'], [W.sorcerer, 'sorcerer'], [W.sorceress, 'sorceress'],
  ...[...W.wave1, ...W.wave3.reds, ...W.wave4.reds].map((id): [number, Class] => [id, 'blade']), ...W.bandits.map((id): [number, Class] => [id, 'bandit']), ...[...W.wave3.whites, ...W.wave4.whites].map((id): [number, Class] => [id, 'phantom']),
]);

/** One who comes in: he stands at `from` first (behind the gate, at the walk's end) and goes to `to`, both his feet. `out`: where he goes as his company breaks. */
export interface GardenArrival { id: number; class: Class; from: Vec3; to: Vec3; out: Vec3; yaw: number }
/** A keeper's own entrance (`Member.enter(from, to)`), `yaw`: the way he looks at its end */
export interface GardenEntrance { keeper: number; from: Vec3; to: Vec3; yaw: number }
/** Everything the game needs to bring them in, on the finished level. */
export interface GardenStage {
  groupId: number;
  /** where the waves come down, and where whoever of them is left goes up again */
  descents: GardenDescent[];
  /** the class of everybody in the battle, by id: the waves' too */
  classOf(id: number): Class | undefined;
  /** act 4's wisps rise here first, at the lake's edge (mechanics/wisp/battleWisp.ts `spots`); one more rises for each of that act's reds and whites who falls */
  wisps: Vec3[];
  /** by act (2, 3, 4): the keeper's entrance, and those of his company who don't come down the walls */
  entrances: Partial<Record<number, GardenEntrance>>;
  arrivals: Partial<Record<number, GardenArrival[]>>;
  /** where act 3's sorcerer may warp in, the plan's own post first */
  warps: Vec3[];
  /** THE BERSERKER's GATE: the tag of its two shut leaves. They go as act 2 opens, and stand again when the battle starts over. */
  gate: { act: 2; tag: string; leaves: Box3[] };
}

const G = P.berserkerGate, WEST = -Math.PI / 2;
/** where the sorceress comes down and fights, on the ground before the pagoda: 2.5 m off its middle, so that the cover rock at (22.5, 860.9) is out of her close-up */
const DUEL: P2 = [(P.duel.x0 + P.duel.x1) / 2, (P.duel.z0 + P.duel.z1) / 2 - 2.5];
/** the sorceress's post on the balcony, as built */
const HER = COURT_POSTS.find((p) => p.id === GARDEN_PEOPLE.sorceress)!.at;
/** the ronin's bridge: its middle line, and where it is highest */
const BRIDGE = { x: (P.bridge.x0 + P.bridge.x1) / 2, crown: (P.bridge.z0 + P.bridge.z1) / 2 };
/** before the gate, in the avenue: the berserker first, his people in two files behind him, the lieutenant between them */
const LANDS: P2 = [G.x - 8, G.z];
const FILES: readonly { from: P2; to: P2 }[] = [
  { from: [G.x + 3.5, G.z - 1.6], to: [G.x - 5.4, G.z - 1.9] }, { from: [G.x + 3.5, G.z + 1.6], to: [G.x - 5.4, G.z + 1.9] },
  { from: [G.x + 5.5, G.z - 1.6], to: [G.x - 3.4, G.z - 1.9] }, { from: [G.x + 5.5, G.z + 1.6], to: [G.x - 3.4, G.z + 1.9] },
];

/** 1 m under the balcony's floor, as built: no jump from the floor below brings his feet there, and whoever stands on the balcony is over it */
const LINE = 71.5;
/** the pagoda seen from above: its closed walls' outer faces, and the balcony's outline */
function tower(up: number): { rooms: Box3; whole: Box3 } {
  const A = pagodaAt(), B = A.balcony, y0 = P.floor + up - 0.5, y1 = P.floor + up + 9.3;
  return { rooms: box3(A.x - ROOMS.x, y0, A.z - ROOMS.z, A.x + ROOMS.x, y1, A.z + ROOMS.z), whole: box3(B.x0, y0, B.z0, B.x1, y1, B.z1) };
}
/** half the lower storey, main's, to its outer faces (`courtPagoda.test.ts` holds it against what is built) */
const ROOMS = { x: 5.92, z: 4.854 };

/** a ground's boxes without what lies in `hole`, seen from above; the pieces share their edges exactly, so that no seam opens between them */
function without(ground: readonly Box3[], hole: Box3): Box3[] {
  return ground.flatMap(({ min: a, max: b }) => {
    const x0 = Math.max(a.x, hole.min.x), x1 = Math.min(b.x, hole.max.x), z0 = Math.max(a.z, hole.min.z), z1 = Math.min(b.z, hole.max.z);
    if (x0 >= x1 || z0 >= z1) return [box3(a.x, a.y, a.z, b.x, b.y, b.z)];
    const pieces: [number, number, number, number][] = [[a.x, a.z, x0, b.z], [x1, a.z, b.x, b.z], [x0, a.z, x1, z0], [x0, z1, x1, b.z]];
    return pieces.filter(([p, q, r, s]) => r > p && s > q).map(([p, q, r, s]) => box3(p, a.y, q, r, b.y, s));
  });
}

/** The battle's people and places on this level, or null if it has no garden battle. */
export function gardenStage(level: Level): GardenStage | null {
  const battle = level.battles?.find((b) => b.groupId === GARDEN_BATTLE_GROUP);
  if (!battle?.acts) return null;
  const up = palaceLift(level), at = ([x, z]: P2, y: number = P.floor): Vec3 => ({ x, y: y + up, z });
  const company = (id: number, from: P2, to: P2, out: P2, y?: number): GardenArrival => ({ id, class: CLASS.get(id)!, from: at(from, y), to: at(to, y), out: at(out, y), yaw: WEST });
  // (the bridge is an arch: its height is read from what is built)
  const ph = new PhysicsWorld(level), onDeck = (x: number, z: number): Vec3 => ({ x, y: ph.groundHeight(x, z, P.floor + up + 4).y, z });
  const back: P2 = [G.x + 6.5, G.z], walk = G.walk, ends: readonly P2[] = [[walk.archers[0][0], walk.z0 + 0.7], [walk.archers[1][0], walk.z1 - 0.7]];
  const leaves = level.solids.filter((s) => s.tag === COURT.berserker.tag).map((s) => s.box);
  if (leaves.length !== 2) throw new Error(`the garden's battle: the berserker's gate has ${leaves.length} leaves, not 2`);
  return {
    groupId: GARDEN_BATTLE_GROUP,
    descents: gardenDescents(level),
    classOf: (id) => CLASS.get(id),
    entrances: {
      // (from the walk over his gate, over its parapet and down into the avenue)
      // (from its back: his shoulders are wide, and nearer he brushes the parapet in his first step)
      2: { keeper: W.berserker, from: at([walk.x1 - 1.3, G.z], walk.top), to: at(LANDS), yaw: WEST },
      // (a few calm steps to the crown of his bridge, and he draws there; until then he stands on the ice beside it. Farther down the arch the next higher board is in his body's
      // way, and his class refuses the place)
      ...(battle.acts.length > 2 ? { 3: { keeper: W.ronin, from: onDeck(BRIDGE.x, BRIDGE.crown + 2.2), to: onDeck(BRIDGE.x, BRIDGE.crown), yaw: Math.PI / 2 } } : {}),
      // (down from the balcony to the middle of her duel's ground, before the pagoda)
      ...(battle.acts.length > 3 ? { 4: { keeper: W.sorceress, from: at([HER[0], HER[2]], HER[1]), to: at(DUEL), yaw: Math.PI / 2 } } : {}),
    },
    arrivals: {
      2: [
        ...W.bandits.map((id, i) => company(id, FILES[i].from, FILES[i].to, back)),
        company(W.lieutenant, [G.x + 4.5, G.z], [G.x - 4.4, G.z], back),
        ...W.walk.map((id, i) => company(id, ends[i], walk.archers[i], ends[i], walk.top)),
      ],
    },
    warps: battle.acts.length > 2 ? [P.sorcererPost, [52, 860] as P2, [52, 882] as P2, [22, 858] as P2].map((p) => at(p)) : [],
    wisps: battle.acts.length > 3 ? P.wispsRise.map(([x, z]) => onDeck(x, z)) : [],
    gate: { act: 2, tag: COURT.berserker.tag, leaves },
  };
}

/** On the finished level with the garden built: the people of the first `acts` acts, the battle, and the temple's gate waiting for their keepers. Returns the battle.
 *  `noWave` (a practice start at act 2): act 1 has nobody to come down the walls, so act 2 opens in the step after he comes onto the ground. */
export function placeGardenBattle(level: Level, acts: GardenActs, noWave = false): Battle {
  const E = level.spawns.enemies, gate = level.barredGates?.find((g) => g.id === COURT_GATE.id), posted = COURT_POSTS.map((p) => p.id);
  if (E.filter((e) => posted.includes(e.id)).length !== posted.length || !gate?.keepers) throw new Error('the garden\'s battle: its eight or its gate are not on this level');
  if (E.some((e) => e.id >= 3090 && e.id <= 3109)) throw new Error('the garden\'s battle: somebody has one of its ids');
  // (whoever comes in later is not there yet, and a keeper whose act is not built not at all)
  const keepers: number[] = [W.berserker, ...(acts > 2 ? [W.ronin] : []), ...(acts > 3 ? [W.sorceress] : [])], there = new Set<number>([...keepers, ...W.tower]);
  level.spawns.enemies = E.filter((e) => !posted.includes(e.id) || there.has(e.id)).map((e) => (there.has(e.id) ? { ...e, groupId: GARDEN_BATTLE_GROUP, class: CLASS.get(e.id) } : e));
  level.barredGates = level.barredGates!.map((g) => (g === gate ? { ...g, groups: [GARDEN_BATTLE_GROUP], only: keepers } : g));
  const up = palaceLift(level), lifted = (q: Box3) => box3(q.min.x, q.min.y + up, q.min.z, q.max.x, q.max.y + up, q.max.z);
  const battle: Battle = {
    groupId: GARDEN_BATTLE_GROUP, gap: GAP, ground: without(GARDEN_GROUND.map(lifted), tower(up).rooms),
    // THE PAGODA (the Mechanics Lead, 24 Dec; the runner asks the ordinary ground first, so its rooms are cut out of that): its inside, up to 1 m under the balcony's floor, is a passage: outside, but the first 2.5 s of each visit are free, so that going up
    // to the archers costs him nothing. Over that line the tower is ground while one of its three archers lives. (The floor under the balcony is ordinary ground, always)
    passage: [{ boxes: [tower(up).rooms], below: up + LINE, grace: 2.5 }],
    groundWhileAlive: [{ boxes: [tower(up).whole], ids: [...W.tower], above: up + LINE }],
    lanes: { far: [...W.tower, ...W.walk, ...(acts > 2 ? [W.sorcerer] : []), ...(acts > 3 ? [W.sorceress] : [])] },
    acts: [{}, { keeper: W.berserker, company: [...W.bandits, W.lieutenant, ...W.walk] }, ...(acts > 2 ? [{ keeper: W.ronin, company: [W.sorcerer], caster: W.sorcerer }] : []), ...(acts > 3 ? [{ keeper: W.sorceress }] : [])],
    ...(noWave && acts === 2 ? {} : { waves: [{ ids: noWave ? [] : [...W.wave1] }, { ids: [] }, ...(acts > 2 ? [{ ids: [...W.wave3.reds, ...W.wave3.whites] }] : []), ...(acts > 3 ? [{ ids: [...W.wave4.whites, ...W.wave4.reds] }] : [])] }),
  };
  level.battles = [...(level.battles ?? []).filter((b) => b.groupId !== GARDEN_BATTLE_GROUP), battle];
  // (WITHOUT A FIGHTING PLACE OF HER OWN her class would put her down in the garden at once: she waits on the balcony, and fights on her duel's ground)
  const her = level.spawns.enemies.find((e) => e.id === W.sorceress);
  if (her) her.fightAt = { x: DUEL[0], y: P.floor + up, z: DUEL[1] };
  return battle;
}

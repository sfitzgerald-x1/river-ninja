// THE PALACE FORTRESS's GARRISON: its 48 enemies, court by court (the enemies coder's pin, garrison v2; stretched coordinates).
// 47 new spawns (ids 3000 … 3049; 3003 is unused, 3022 and 3039 left out for now) in groups 500 … 522, and main's landing blade 2212, re-posted at the sanmon as
// the gate box's fourth. The landing's other two (2210, 2211) are retired: their ids are never reused, and an old save that lists
// them as killed removes nothing. The Shogun himself takes `STAGE1_HP_MUL`; no other spawn is touched.
import { YARD_POSTS, yardBattle } from './drillYardBattle';
import type { EnemySpawn, Level, NinjaClass } from '../../../core/contract';
import type { Box3 } from '../../../core/math';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { STRETCH_OF } from '../../stretchRecord';
import { fortGraph } from './graph';
import { HALL_FIRST, hallIsFirst } from './hallIsFirst';
import { PALACE_BY } from './kit';
import { COURT_POSTS, courtStands } from './templeCourt';
import { tunnelStands } from './yardTunnel';

const N = 0, E = Math.PI / 2, S = Math.PI, W = -Math.PI / 2;

export interface GarrisonPost {
  /** (EnemySpawn) one of the many in the drill yard's battle; a leader's health times this */
  fodder?: true;
  hpMul?: number;
  /** (EnemySpawn) a white assassin who stands in the open is drawn white only with this; one in ambush always is */
  snowAssassin?: true;
  id: number;
  /** the space of `fortGraph` it belongs to */
  space: string;
  group: number;
  class: NinjaClass;
  /** x, the floor's nominal height, z: `placeGarrison` sets the feet on the built floor there */
  at: [number, number, number];
  yaw: number;
  rest?: 'sit' | 'drill';
  /** a gallery's or a roof's post: never one of a gate's floor groups */
  walk?: true;
}

/** Main's leg-4 landing squad (group 264): its blade moves to the gate box, its heavy and its white assassin are retired. */
export const REPOSTED: GarrisonPost = { id: 2212, space: 'K0', group: 500, class: 'blade', at: [24.75, 65.5, 777.75], yaw: S };
export const RETIRED: readonly number[] = [2210, 2211];

/** the Shogun's first-stage health on the palace's level (× his usual) */
export const STAGE1_HP_MUL = 1.1;

export const GARRISON: readonly GarrisonPost[] = [
  // 500 — the gate box's squad, before the sanmon (its fourth is main's blade 2212, re-posted: `REPOSTED`)
  { id: 3000, space: 'K0', group: 500, class: 'blade', at: [22.5, 64.5, 760], yaw: 2.678 },
  { id: 3001, space: 'K0', group: 500, class: 'blade', at: [30, 65, 766], yaw: -2.863 },
  { id: 3002, space: 'K0', group: 500, class: 'blade', at: [26, 65, 772], yaw: S },
  // 501 — THE DRILL YARD's battle: four leaders with eight men each (drillYardBattle.ts)
  ...YARD_POSTS,
  // 503 — the lane: its west third, its centre, its east third
  { id: 3009, space: 'K3', group: 503, class: 'blade', at: [-20, 68, 825.5], yaw: E },
  { id: 3010, space: 'K3', group: 503, class: 'blade', at: [-4, 68, 825], yaw: E },
  { id: 3011, space: 'K3', group: 503, class: 'blade', at: [12, 68, 826], yaw: E },
  // 504 — W3's gallery over the lane (not counted by the gate)
  { id: 3012, space: 'W3', group: 504, class: 'archer', at: [-12, 70.5, 830.5], yaw: S, walk: true },
  { id: 3013, space: 'W3', group: 504, class: 'archer', at: [23.1, 70.5, 830.5], yaw: S, walk: true },
  // 505 — the pagoda's ring, its north side, over the garden (the pin's z 848.5 is inside its second tier; not counted by the gate)
  { id: 3014, space: 'K5', group: 505, class: 'archer', at: [-17, 72.77, 854], yaw: N, walk: true },
  // 506 — the island's flat top, facing the east bridge
  { id: 3015, space: 'K5', group: 506, class: 'blade', at: [-10, 69, 871], yaw: E },
  { id: 3016, space: 'K5', group: 506, class: 'blade', at: [-4, 69, 871], yaw: E },
  { id: 3017, space: 'K5', group: 506, class: 'blade', at: [-7, 69, 874], yaw: E },
  // 507 — whites: rise by the sakura once 506 is dead
  { id: 3018, space: 'K5', group: 507, class: 'phantom', at: [-9.5, 69, 876.5], yaw: S },
  { id: 3019, space: 'K5', group: 507, class: 'phantom', at: [-4.5, 69, 876.5], yaw: S },
  // 508 — the audience hall: its red fights first; 521 — its heavy, in plain sight in the far corner, waits for him to fall
  // (`WAITERS`; the lead's ruling: one after the other, never all three at once)
  { id: 3020, space: 'HALL', group: 521, class: 'heavy', at: [-38.9, 68, 835.6], yaw: 0.49 },
  { id: 3021, space: 'HALL', group: 508, class: 'blade', at: [-38, 68, 845], yaw: 1.03 },
  // (3022, the hall's second red, is left out until the hall's fight is remade: with one red before the heavy it passes the lead's
  // bar — 0 deaths in 60 at 7 hearts, 1 in 80 at 5 — and with two it did not; his id stays free for him)
  // 509 — alone, at the head of the hall stair, facing down it (the pin's z 873 stood 3 m back from the flight as built)
  { id: 3023, space: 'S3', group: 509, class: 'heavy', at: [-35.5, 72.5, 871], yaw: S },
  // 510 — the west alley
  { id: 3024, space: 'K6', group: 510, class: 'blade', at: [-52, 72.5, 882], yaw: S },
  { id: 3025, space: 'K6', group: 510, class: 'blade', at: [-52, 72.5, 890], yaw: S },
  { id: 3026, space: 'K6', group: 510, class: 'blade', at: [-53, 72.5, 897], yaw: S },
  // 511 — the north alley, before G6
  { id: 3027, space: 'K6', group: 511, class: 'blade', at: [-48, 72.5, 916.8], yaw: W },
  { id: 3028, space: 'K6', group: 511, class: 'blade', at: [-42, 72.5, 916.8], yaw: W },
  { id: 3029, space: 'K6', group: 511, class: 'blade', at: [-37.5, 72.5, 916.8], yaw: W },
  // 512 — S4's switchback: a blade on the first flight and one at the foot of the second; 522 — its heavy, waiting in plain sight
  // at the back of the landing (`WAITERS`), alone in his group: a red's shout reaches its own group, and must not raise him (≥ 16 m from the FORECOURT shrine; it faces the first flight's head)
  { id: 3030, space: 'K7', group: 522, class: 'heavy', at: [-27.3, 75.25, 931.5], yaw: S },
  { id: 3031, space: 'K7', group: 512, class: 'blade', at: [-30.1, 74.15, 921.5], yaw: S },
  { id: 3032, space: 'K7', group: 512, class: 'blade', at: [-23.6, 75.25, 926], yaw: -2.13 },
  // 513 — the reds, at the ruined gate
  { id: 3033, space: 'K8', group: 513, class: 'blade', at: [-6, 78, 918], yaw: S },
  { id: 3034, space: 'K8', group: 513, class: 'blade', at: [6, 78, 918], yaw: S },
  // 514 — whites: stand in view, passive until the reds fall
  { id: 3035, space: 'K8', group: 514, class: 'phantom', at: [-4, 78, 932], yaw: S },
  { id: 3036, space: 'K8', group: 514, class: 'phantom', at: [0, 78, 931], yaw: S },
  { id: 3037, space: 'K8', group: 514, class: 'phantom', at: [4, 78, 932], yaw: S },
  // 516 — about the ward's middle, out of the forecourt's fight: no line to its patio through the east entry (x 21.4 … 22, z 917.5 …
  // 922.5), no cell of it in sight within 16.5 m, and beyond hearing (the pin's doorway and south-west corner looked straight in)
  { id: 3038, space: 'K9', group: 516, class: 'blade', at: [44, 78, 931], yaw: S },
  // (3039, the ward's fourth red, is left out: with four, two of them waiting, he died in 3 of 80 fights at 5 hearts from the east doorway, 1
  // allowed; the lead's rule of 2026-12-22)
  { id: 3040, space: 'K9', group: 516, class: 'blade', at: [40, 78, 940], yaw: S },
  { id: 3041, space: 'K9', group: 516, class: 'blade', at: [36.5, 78, 930.5], yaw: S },
  // 517 — whites: rise once 516 is dead
  { id: 3042, space: 'K9', group: 517, class: 'phantom', at: [44, 78, 925], yaw: W },
  { id: 3043, space: 'K9', group: 517, class: 'phantom', at: [38, 78, 946], yaw: -2.863 },
  // 518 — optional: facing the side gate from the gate box
  { id: 3044, space: 'K1', group: 518, class: 'heavy', at: [-14, 65.5, 770], yaw: E },
  { id: 3045, space: 'K1', group: 518, class: 'blade', at: [-6.5, 65.5, 778], yaw: E },
  // 519 — optional: the yard off the alleys
  { id: 3046, space: 'NW', group: 519, class: 'heavy', at: [-51, 72.5, 925], yaw: S },
  { id: 3047, space: 'NW', group: 519, class: 'blade', at: [-47, 72.5, 928], yaw: S },
  // 520 (3048, 3049) — removed with the brook door (POSTERN) on the user's word; ids left unused.
];

/** The posts of THIS level: with the hall before the lane its heavy stands where he reaches all of it, and its red looks across it. */
export function garrisonOf(level: Level): readonly GarrisonPost[] {
  const posts = postsOfHall(level);
  if (!courtStands(level)) return posts;
  // WITH THE TEMPLE's COURT: its own eight for the garden's groups, the forecourt's two reds back toward his doors (the great stair comes up where
  // they stood), and nobody in a space the graph does not have (what the court shuts off)
  const open = new Set(fortGraph(level).spaces.map((s) => s.id));
  // (19.5 m from the shrine at the head of that stair: they see 16 m, and 3 m round a shrine is a rest)
  const moved: Readonly<Record<number, [number, number, number]>> = {
    3033: [-8.5, 78, 930.5], 3034: [8.5, 78, 930.5],
    // WITH THE TUNNEL: two of the south walk's archers stood where its mouth is now; they take the next free gaps at either end of the row
    ...(tunnelStands(level) ? { 3405: [8.25, 70.5, 819.6], 3406: [44.25, 70.5, 819.6] } : {}),
  };
  // (the tunnel shuts the lane, its gallery and the hall in the graph: 3009 to 3013, 3020 and 3021 fall away with their spaces)
  return [...posts.filter((p) => open.has(p.space) && p.space !== 'K5').map((p) => (moved[p.id] ? { ...p, at: moved[p.id] } : p)), ...COURT_POSTS];
}
function postsOfHall(level: Level): readonly GarrisonPost[] {
  if (!hallIsFirst(level)) return GARRISON;
  const { heavy, red } = HALL_FIRST;
  return GARRISON.map((p) => (p.id === heavy.id ? { ...p, at: heavy.at, yaw: heavy.yaw } : p.id === red.id ? { ...p, yaw: red.yaw } : p));
}

/** The white assassins' four groups: each rises the step its court's first squad is dead (`armAfter`), wherever he stands on the
 *  court's floor (`radius` covers it), and is held to that floor (`leash`; 507's runs on west over the
 *  drawbridge's approach. 502's takes in wall-walk W1 over its south side and 507's W4 over its own: a last red killed from any of
 *  them still raises the whites). All but his doors' three (514, who stand in view) are not there until they rise (`unseen`). */
export const RISERS: Readonly<Record<number, { at: [number, number, number]; radius: number; armAfter: number[]; leash: Box3; unseen?: true }>> = {
  507: { at: [8, 68, 868.25], radius: 51, armAfter: [506], leash: box3(-28, 67.5, 833, 38, 71, 900), unseen: true },
  514: { at: [0, 78, 928], radius: 31, armAfter: [513], leash: box3(-22, 77.5, 906, 22, 81, 934.7) },
  517: { at: [41, 78, 935], radius: 27, armAfter: [516], leash: box3(22, 77.5, 916, 60, 81, 954), unseen: true },
};

/** THE WAITING HEAVIES, by id (`EnemySpawn.ambush` on a heavy): each stands at his post in plain sight and rises when the player
 *  comes within 6 m of him or hits him, when his gate calls him, or, inside the circle, once the groups before him are dead.
 *  3020: the hall's red first. 3030 has no group before him, so ANY circle would raise him at once: his radius must stay 0, and
 *  only his own ground, a blow or his gate raises him.
 *  `leash`: his own space, so that archers outside it do not take his circle for an ambush of theirs to keep out of. */
export const WAITERS: Readonly<Record<number, { at: [number, number, number]; radius: number; armAfter?: number[]; leash: Box3 }>> = {
  3020: { at: [-35, 68, 851], radius: 19, armAfter: [508], leash: box3(-41, 67.5, 833, -29, 71, 869) },
  3030: { at: [-27.3, 75.25, 931.5], radius: 0, leash: box3(-31.5, 74.5, 924, -22.6, 78, 933.8) },
};

/** THE GUARD BOXES: the REDS of two squads keep to their own ground, whatever is done to them (`EnemySpawn.guardBox`: the body's
 *  centre). 512's never leave the last stairwell (x -22.6 keeps every body out of the forecourt, so none is shut in with the
 *  Shogun); 519's never leaves its yard; its box runs north into the rock face that closes the yard behind its lower strip (z 935).
 *  So an edge only ever stops a guard in a doorway (`guardBox.test.ts`). (y is ignored by the rule.) Their HEAVIES (3030, 3046)
 *  have none: a heavy can't throw, and boxed in he could be burned to death from the doorway for nothing (the lead's ruling); his
 *  own 14 m holds him. */
export const GUARD_BOXES: Readonly<Record<number, Box3>> = {
  512: box3(-32, 60, 904.2, -22.6, 90, 933.8),
  519: box3(-56.4, 60, 920.4, -34, 90, 940),
};

/** half-width of the footprint a post's feet are set by (the heavy's is the widest of the classes posted here) */
const FOOT: Partial<Record<NinjaClass, number>> = { heavy: 0.5 };

/** The post's feet on the built floor: the highest support under its body, from a step over the nominal height down. */
function feet(ph: PhysicsWorld, p: GarrisonPost): { x: number; y: number; z: number } {
  const [x, y, z] = p.at, r = 0.9 * (FOOT[p.class] ?? 0.35);
  let top = -Infinity;
  for (const [dx, dz] of [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]]) top = Math.max(top, ph.groundHeight(x + dx, z + dz, y + 0.6).y);
  return { x, y: top, z };
}

/** Squads that hold some back (`EnemySpawn.reserve`), by group: at least two always attack, so of the upper ward's three the one farthest from him at the alarm waits,
 *  whichever of its two entrances he came by. */
export const RESERVES: Readonly<Record<number, { hold: number; joinAfter: number }>> = {
  516: { hold: 2, joinAfter: 25 },
};

/** `first`: the hall before the lane (`hallIsFirst`): its red keeps to its floor, and the heavy's own ground ends at the wall across it */
function spawnOf(ph: PhysicsWorld, p: GarrisonPost, first = false): EnemySpawn {
  const a: { at: [number, number, number]; radius: number; armAfter?: number[]; leash: Box3; unseen?: true } | undefined = WAITERS[p.id] ?? RISERS[p.group];
  const [x0, z0, x1, z1] = HALL_FIRST.hall, g = p.class !== 'blade' ? undefined : first && p.group === HALL_FIRST.red.group ? box3(x0, 60, z0, x1, 90, z1) : GUARD_BOXES[p.group];
  const endZ = first && p.id === HALL_FIRST.heavy.id ? HALL_FIRST.heavy.to : a?.leash.max.z;
  return {
    id: p.id, leg: 4, kind: 'ninja', class: p.class, groupId: p.group, pos: feet(ph, p), yaw: p.yaw,
    ...(p.rest ? { rest: p.rest } : {}),
    ...(p.fodder ? { fodder: true } : {}),
    ...(p.hpMul ? { hpMul: p.hpMul } : {}),
    ...(p.snowAssassin ? { snowAssassin: true } : {}),
    ...(p.class === 'blade' && RESERVES[p.group] ? { reserve: { ...RESERVES[p.group] } } : {}),
    ...(g ? { guardBox: { min: { ...g.min }, max: { ...g.max } } } : {}),
    // (a fresh copy for every member: no two spawns share a record)
    ...(a ? { ambush: { at: { x: a.at[0], y: a.at[1], z: a.at[2] }, radius: a.radius, ...(a.armAfter ? { armAfter: [...a.armAfter] } : {}), leash: { min: { ...a.leash.min }, max: { ...a.leash.max, z: endZ! } }, ...(a.unseen ? { unseen: true } : {}) } } : {}),
  };
}

/** Posts the garrison on a level whose palace is built; does nothing on any other, or on one that already has it. */
export function placeGarrison(level: Level): void {
  if (!fortGraph(level).spaces.length) return;
  const es = level.spawns.enemies;
  if (es.some((e) => e.groupId === GARRISON[0].group)) return;
  const ph = new PhysicsWorld(level);
  // (every spawn added, retired or re-posted is listed in the stretch's record, like the palace's other pieces)
  const stretch = STRETCH_OF.get(level);
  const record = (id: number, how: { added?: true; removed?: true } = {}) => { if (stretch) (stretch.replaced ??= []).push({ kind: 'enemy', id, by: PALACE_BY, ...how }); };
  for (const id of RETIRED) { const i = es.findIndex((e) => e.id === id); if (i >= 0) { es.splice(i, 1); record(id, { removed: true }); } }
  // (in place in the list; its old patrol on the landing goes with its old post)
  const blade = spawnOf(ph, REPOSTED), i = es.findIndex((e) => e.id === REPOSTED.id);
  if (i >= 0) { es[i] = blade; record(blade.id); } else { es.push(blade); record(blade.id, { added: true }); }
  const first = hallIsFirst(level);
  for (const p of garrisonOf(level)) { es.push(spawnOf(ph, p, first)); record(p.id, { added: true }); }
  level.battles = [...(level.battles ?? []), yardBattle()];
  // THE SHOGUN: a tenth more health in his armoured first stage, on the palace's level only (the user's); nothing else of his moves
  const boss = es.find((e) => e.kind === 'shogun' && (e.boss ?? 'shogun') === 'shogun' && level.forts.some((f) => f.bossSpawnId === e.id));
  if (boss) { boss.stage1HpMul = STAGE1_HP_MUL; record(boss.id); }
}

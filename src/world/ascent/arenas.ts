// The four boss arenas of the ascent, each a `Fort` record (bounds, courtyard = the fight floor, entrances, the boss,
// `gate` = the ENTRANCE door, closed while the boss is engaged; `seal` = the exit door + the seal where the way on
// crosses its first shelf step, solid until the boss falls; `shrine` = where the bell appears) plus what its boss needs
// (plan §11.4): the Bandit King's charge lanes ending in walls and his henchmen's vault gaps; the Dragon Empress's
// kick-pillars and reflecting channel (fire cannot burn in it) and her heavy guards' level posts; the Hollow Ronin's
// open graveyard with a standing wall pair and no dead ends; the Shogun's great hall with two pillar rows, 2 m beams at
// 5 m under the ceiling and wide doors.
//
// BOUNDARIES (plan §11.2a, stage 1.1b): the HARD line is the terrain step with its stair cut and the `Fort.seal` doors —
// nothing standable within 18 m of it; the rest of the perimeter is SOFT (a 3–4 m palisade, court walls, the river bank,
// broken shrine walls): leaving over it is allowed, the boss's leash resets the fight. Inside the pad every reachable top
// is cover (≤ 0.6 m), a boss-usable deck (≤ 4.5 m) or a perimeter wall top (≤ 4 m); kick pairs are the gaps between two
// deck blocks.
import type { EnemySpawn, Fort, Level, SolidMaterial } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';
import { bridge } from '../structures';
import { vinedBlock } from '../structures';
import { rectXZ } from '../terrain';
import { platform, templeGate, torii, toriiScale, wall } from './kit';
import { ASCENT, stop, type BossId, type PlannedClass } from './layout';
import { CHANNEL } from './relief';

/** A clear strip the Bandit King charges along, ending in a solid wall (x0…x1, z0…z1; `axis` its length). */
export interface ChargeLane {
  rect: { x0: number; z0: number; x1: number; z1: number };
  axis: 'x' | 'z';
  /** The end the charge hits (+1: the high end of the axis, −1: the low end). */
  end: 1 | -1;
}

/** What each arena declares for its validator (ascent/validate.ts). */
export interface ArenaInfo {
  stop: string;
  fortId: number;
  boss: BossId;
  floorY: number;
  /** Radius of the largest clear circle the floor must hold (m). */
  clearRadius: number;
  chargeLanes: ChargeLane[];
  /** The kick pairs (two facing plain faces 2.5–4 m apart): the lane between them and its long axis. */
  kickPairs: { lane: { x0: number; z0: number; x1: number; z1: number }; axis: 'x' | 'z' }[];
  /** The entrance and the exit of the path through the arena (x, z). */
  entry: [number, number];
  exit: [number, number] | null;
  /**
   * The SEAL on the way on: a door box where the exit path crosses the relief's first step beyond the arena (the shelf
   * round an arena is open ground, so the pad-edge door alone can be walked round). Closed until the boss falls — needs
   * the contract (proposed `Fort.seal`); validated with it closed.
   */
  seal: Box3 | null;
  /** The SOFT line: the perimeter wall rects (x/z, ≤ 4 m tall) — leaving over them is allowed (the boss's leash resets). */
  perimeter: { x0: number; z0: number; x1: number; z1: number }[];
  /** The decks (raised boss-usable tops 2.6–4.5 m, ≥ 2 × 2 m; the kick pairs' blocks are decks too). */
  decks: number[];
  /** A roofed arena (the hall): its pillar rows run to the ceiling. */
  roofed: boolean;
}

/** The way-on seals the builder computed from the relief (stop id → box); set by buildArenas. */
let SEALS: Record<string, Box3 | null> = {};

/**
 * THE BOUNDARY RULING (plan §11.2a): the HARD line is the way on — the terrain's step with its stair cut and the
 * Fort.seal door at the stair's foot; the rest of an arena's perimeter is SOFT: a 3–4 m palisade / court wall / bank
 * the player may leave over (the boss's leash resets). Inside, every reachable top is cover (≤ 0.6 m), a boss-usable
 * deck (≤ 4.5 m, ≥ 2 × 2 m, 3 m headroom) or a perimeter wall top (≤ 4 m). Kick pairs are the gaps between two deck
 * blocks (faces ≥ 1.2 m wide, 2.5–4 m apart, DECK_H tall).
 */
export const SOFT_H = 3.5;
/** The henchmen's vault points in A1's palisade (his module vaults a 3.2 m palisade). */
export const VAULT_H = 3.2;
export const DECK_H = 4.2;
/** Doors: 4 m (a perimeter top is ≤ 4 m). */
export const DOOR_H = 4;
function softWall(b: LevelBuilder, r: { x0: number; z0: number; x1: number; z1: number }, floorY: number, h: number, material: SolidMaterial, tag: string, group: number, out: { x0: number; z0: number; x1: number; z1: number }[]): void {
  b.grounded(rectXZ(r.x0, r.z0, r.x1, r.z1), Math.round((floorY + h) * 1000) / 1000, material, { tag, group });
  out.push(r);
}
/** A deck block (a boss-usable top DECK_H m over the floor). */
function deck(b: LevelBuilder, r: { x0: number; z0: number; x1: number; z1: number }, floorY: number, material: SolidMaterial, tag: string, group: number, out: number[], h = DECK_H): void {
  out.push(b.grounded(rectXZ(r.x0, r.z0, r.x1, r.z1), Math.round((floorY + h) * 1000) / 1000, material, { tag, group }).id);
}

export const ARENAS: ArenaInfo[] = [];
/** Each built level's arenas (validators read these, not the module's last build). */
export const ARENAS_OF = new WeakMap<Level, ArenaInfo[]>();
/** The same by level identity across copies (its name and seed: a test's mutated clone keeps them). */
const ARENAS_BY_KEY = new Map<string, ArenaInfo[]>();
export const levelKey = (l: Level): string => `${l.name}#${l.backdrop.seed}`;
export function keepArenas(l: Level, a: ArenaInfo[]): void {
  ARENAS_OF.set(l, a);
  ARENAS_BY_KEY.set(levelKey(l), a);
}
/** The arenas of a level built by buildAscent (or of a copy of one). */
export const arenasOf = (l: Level): ArenaInfo[] => ARENAS_OF.get(l) ?? ARENAS_BY_KEY.get(levelKey(l)) ?? [];

/** Boss actor ids: 900 + order. */
export const BOSS_IDS: Record<BossId, number> = { banditKing: 900, dragonEmpress: 901, hollowRonin: 902, shogun: 903 };

/** A spawn's boss (contract `EnemySpawn.boss`). */
export function setBoss(e: EnemySpawn, boss: BossId): void {
  e.boss = boss;
}
export const bossOf = (e: EnemySpawn): BossId | undefined => e.boss;

/** A spawn's class (contract NinjaClass, incl. 'bandit'). */
export function setClass(e: EnemySpawn, cls: PlannedClass): void {
  e.class = cls;
}
export const classOfSpawn = (e: EnemySpawn): string => e.class ?? 'blade';

/** One door leaf of an arena gate (the captain's #219 contract shape: `Fort.gateLeaves`): its hinge post's centre on the
 *  gate's plane at the floor, its width (hinge → free edge) and height, and the yaw (0 = +Z) from the hinge to the free
 *  edge when SHUT (in the plane, toward the opening's middle) and when OPEN (swung 90° INTO the arena). */
export interface GateLeaf {
  hinge: { x: number; y: number; z: number };
  width: number;
  height: number;
  openYaw: number;
  shutYaw: number;
}
/** A Fort carrying its gate's leaves (extra properties until the captain's #219 adds the fields). */
export type FortWithLeaves = Fort & { gateLeaves?: GateLeaf[]; gateCloseTime?: number };
/** The leaves' closing time (s): the swing, non-solid until it ends. */
export const GATE_CLOSE_TIME = 0.9;
/** The two leaves of a gate box (thin across its plane, long across the opening), hinged at the opening's two jambs on
 *  its arena-side face, each half the opening wide, swinging INTO the arena (the courtyard's side). */
export function gateLeavesOf(gate: Box3, court: Box3): GateLeaf[] {
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const thinX = gate.max.x - gate.min.x < gate.max.z - gate.min.z;
  const mid = thinX ? (gate.min.x + gate.max.x) / 2 : (gate.min.z + gate.max.z) / 2;
  const [a0, a1] = thinX ? [gate.min.z, gate.max.z] : [gate.min.x, gate.max.x];
  const inward = Math.sign((thinX ? (court.min.x + court.max.x) / 2 : (court.min.z + court.max.z) / 2) - mid) || 1;
  // the leaves hang on the opening's ARENA-SIDE face (swung open they lie along the jambs' inner ends, clear of the walls)
  const plane = thinX ? (inward > 0 ? gate.max.x : gate.min.x) : inward > 0 ? gate.max.z : gate.min.z;
  const w = (a1 - a0) / 2;
  const yawOf = (dx: number, dz: number) => r3(Math.atan2(dx, dz));
  const open = thinX ? yawOf(inward, 0) : yawOf(0, inward);
  return [a0, a1].map((a, k) => {
    const dir = k === 0 ? 1 : -1; // toward the opening's middle
    return {
      hinge: thinX ? { x: r3(plane), y: r3(gate.min.y), z: r3(a) } : { x: r3(a), y: r3(gate.min.y), z: r3(plane) },
      width: r3(w),
      height: r3(gate.max.y - gate.min.y),
      shutYaw: thinX ? yawOf(0, dir) : yawOf(dir, 0),
      openYaw: open,
    };
  });
}

const fortRecord = (b: LevelBuilder, id: number, name: string, court: { x0: number; z0: number; x1: number; z1: number }, floorY: number, entrances: Box3[], bossId: number, gate: Box3 | undefined, extra: Box3[] = [], seal: Box3[] = [], shrine?: { x: number; z: number }): Fort => {
  const ys = [floorY - 1, floorY + 12];
  let bounds = box3(court.x0 - 1, ys[0], court.z0 - 1, court.x1 + 1, ys[1], court.z1 + 1);
  for (const e of extra) bounds = box3(Math.min(bounds.min.x, e.min.x), Math.min(bounds.min.y, e.min.y), Math.min(bounds.min.z, e.min.z), Math.max(bounds.max.x, e.max.x), Math.max(bounds.max.y, e.max.y), Math.max(bounds.max.z, e.max.z));
  const f: Fort = { id, name, bounds, courtyard: box3(court.x0, floorY - 0.5, court.z0, court.x1, floorY + 8, court.z1), entrances, bossSpawnId: bossId };
  if (gate) {
    f.gate = gate;
    const g = f as FortWithLeaves;
    g.gateLeaves = gateLeavesOf(gate, f.courtyard);
    g.gateCloseTime = GATE_CLOSE_TIME;
  }
  if (seal.length) f.seal = seal;
  if (shrine) {
    f.shrine = { x: shrine.x, y: Math.round((floorY + 0.02) * 1000) / 1000, z: shrine.z };
    // the bell's stand: a stone lantern (tag 'shrine-bell') facing the arena's centre, no collider
    b.decorAt('stoneLantern', shrine.x, shrine.z, { yaw: Math.round(Math.atan2((court.x0 + court.x1) / 2 - shrine.x, (court.z0 + court.z1) / 2 - shrine.z) * 1000) / 1000, tag: 'shrine-bell' });
  }
  b.forts.push(f);
  b.zone('fortInterior', box3(court.x0, floorY - 0.5, court.z0, court.x1, floorY + 8, court.z1), name);
  return f;
};

const bossSpawn = (b: LevelBuilder, boss: BossId, fortId: number, x: number, z: number, yaw: number, floorY: number): EnemySpawn => {
  const e = b.shogun(BOSS_IDS[boss], 90 + fortId, fortId, x, z, yaw);
  e.pos = b.feet(x, z, 0.85, floorY + 1); // the floor under him, never a roof over him
  setBoss(e, boss);
  return e;
};

// ------------------------------------------------------------------------------------------------ A1
/** The Bandit King's toll camp on the river bank: a 3.5 m palisade (W, S, N; 3.2 m at the two vault points), the river
 *  bank as its east side, the toll bridge's gate, tents, cook fires, a kick pair of crate decks, the central platform. */
export function tollCamp(b: LevelBuilder): Fort {
  const S = stop('A1');
  const P = S.pad!;
  const y = S.y;
  const g = 101; // arena solids' group (not the fort id: an arena has no wall-walk circuit)
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  const pal = (r: { x0: number; z0: number; x1: number; z1: number }, h = SOFT_H) => softWall(b, r, y, h, 'wood', 'palisade', g, line);
  // west side: the vault point at z −142 … −139
  pal(rectXZ(P.x0, P.z0, P.x0 + 0.5, -142));
  pal(rectXZ(P.x0, -142, P.x0 + 0.5, -139), VAULT_H);
  pal(rectXZ(P.x0, -139, P.x0 + 0.5, -130));
  // south side: the vault point at x −2 … 1
  pal(rectXZ(P.x0 + 0.5, P.z0, -2, P.z0 + 0.5));
  pal(rectXZ(-2, P.z0, 1, P.z0 + 0.5), VAULT_H);
  pal(rectXZ(1, P.z0, P.x1, P.z0 + 0.5));
  // the north-east keeps a palisade (x 0 … 16); the north-west is open toward the gate stairs: the upper shelf's rim
  // (the hard line) lies within 18 m there, and nothing above the ground may stand that close to it (plan §11.2a)
  pal(rectXZ(2.5, P.z1 - 0.5, P.x1, P.z1));
  // the east side is the river bank: no wall (the toll bridge lands at x 16, its gate across the bridge's end)
  torii(b, 36, -145, -Math.PI / 2, toriiScale(3.2));
  // the kick pair: two crate decks 4.2 m tall, 3 m apart (faces 4 m wide) — kick up the gap onto either
  deck(b, rectXZ(-13, -152, -10.5, -148), y, 'wood', 'crate', g, decks);
  deck(b, rectXZ(-7.5, -152, -5, -148), y, 'wood', 'crate', g, decks);
  // the central watch platform (deck 3.5 m: a jump and a ledge grab), the bridge archer's post
  decks.push(platform(b, -2.3, -142.3, 1.2, 3.5, g).id);
  // low cover by the fires (0.6 m sandbags)
  for (const r of [rectXZ(-5.2, -146.6, -3.8, -145.2), rectXZ(9.3, -150.6, 10.7, -149.2)]) b.grounded(r, y + 0.6, 'wood', { tag: 'crate', group: g });
  b.decorAt('house', -6.5, -128.5, { yaw: 0.2, scale: 0.8, tag: 'bandit-tent' });
  b.decorAt('house', 10, -153, { yaw: -0.3, scale: 0.8, tag: 'bandit-tent' });
  b.decorAt('campfire', -5, -142, { scale: 1 });
  b.decorAt('campfire', 9, -145.5, { scale: 0.9 });
  b.decorAt('banner', 14, -148.5, { yaw: -Math.PI / 2 });
  b.decorAt('banner', 14, -141.5, { yaw: -Math.PI / 2 });
  // the toll bridge over the wading reach (deck at the road's height): from the camp's bank (x 16) over the water
  // (x ≈ 17.5…24.9) onto the far bank where it stands level with the deck (x 28…), ending at x 29 — the river under its
  // middle, ≈ 4 m of dry deck at the east end, 1.75 m at the west; two pier pairs in the stream (x ≈ 20.3, 24.7)
  bridge(b, { axis: 'x', from: P.x1, to: 29, at: -145, width: 3.2, deckY: y + 0.02, group: 2001, pillarEvery: 4.3 });
  // the entrance gate: across the bridge's west end (closed while the King is engaged)
  const gate = box3(P.x1 - 0.5, y, -146.6, P.x1, y + DOOR_H, -143.4);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, P.z1 - 2);
  const boss = bossSpawn(b, 'banditKing', 1, 0, -146, 0, y);
  const seal = SEALS.A1 ?? null;
  ARENAS.push({
    stop: 'A1',
    fortId: 1,
    boss: 'banditKing',
    floorY: y,
    clearRadius: 8.5,
    chargeLanes: [
      { rect: { x0: P.x0 + 0.5, z0: -137.25, x1: 15, z1: -134.75 }, axis: 'x', end: -1 }, // west into the palisade
      { rect: { x0: 3.75, z0: P.z0 + 0.5, x1: 6.25, z1: -126 }, axis: 'z', end: -1 }, // south into the palisade
    ],
    kickPairs: [{ lane: { x0: -10.5, z0: -152, x1: -7.5, z1: -148 }, axis: 'z' }],
    entry: [P.x1, -145],
    exit: [0, P.z1],
    seal,
    perimeter: line,
    decks,
    roofed: false,
  });
  return fortRecord(
    b,
    1,
    "The Bandit King's toll camp",
    court,
    y,
    [gate, box3(-2.45, y, P.z1 - 0.5, 2.45, y + 3, P.z1), box3(P.x0, y + VAULT_H, -141.95, P.x0 + 0.5, y + 5, -139.05), box3(-1.95, y + VAULT_H, P.z0, 0.95, y + 5, P.z0 + 0.5)],
    boss.id,
    gate,
    [box3(P.x0, y - 1, P.z0, P.x1, y + DECK_H + 1, P.z1)],
    seal ? [seal] : [],
    { x: 0, z: -128.5 },
  );
}

// ------------------------------------------------------------------------------------------------ A2
/** The Dragon Empress's lantern court: 3.5 m court walls (S, W, E), the vermilion pavilion (a 12.6 m body: its roof is
 *  out of every reach) closing the north-west, the north-east open to the thousand gates, two kick pairs of lantern
 *  plinth decks, the lantern dais over the reflecting channel, her heavy guards' posts. */
export function lanternCourt(b: LevelBuilder): Fort {
  const S = stop('A2');
  const P = S.pad!;
  const y = S.y;
  const g = 102;
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  // court walls 3 m (the thousand gates' rim stands 11 m over the court: a 3 m wall top keeps it out of reach)
  const w = (r: { x0: number; z0: number; x1: number; z1: number }) => softWall(b, r, y, 3, 'stone', 'temple-wall', g, line);
  // court walls: the entrance gap at x −32 … −28 (south)
  w(rectXZ(P.x0, P.z0, -32, P.z0 + 0.5));
  w(rectXZ(-28, P.z0, P.x1, P.z0 + 0.5));
  w(rectXZ(P.x0, P.z0 + 0.5, P.x0 + 0.5, P.z1));
  w(rectXZ(P.x1 - 0.5, P.z0 + 0.5, P.x1, 18));
  // the vermilion pavilion closes the north-west: its body runs 12.6 m up (the drawn roof sits on it; nothing reaches it)
  // the pavilion: 15.1 m — a CAP nothing stands on or grabs (the last containment review's tightest line: 0.26 m on seed 3
  // by the air arc, 1.79 m by the lip rule from the plinth decks 19.5 m off; now ≥ 4.29 m by the lip rule)
  b.grounded(rectXZ(-37, 30, -15, 41.5), y + 15.1, 'wood', { tag: 'crimson-pavilion', group: g });
  // two kick pairs of lantern plinths (stone decks 4.2 m, 2.5 × 3.5 m tops, 3 m apart)
  deck(b, rectXZ(-35.5, 8, -33, 11.5), y, 'stone', 'plinth', g, decks);
  deck(b, rectXZ(-30, 8, -27.5, 11.5), y, 'stone', 'plinth', g, decks);
  // (faces 4 m long: a wall kick needs MOTOR_REACH.wallRun.minWallLength 3.73 m)
  deck(b, rectXZ(-14.5, 4.75, -12, 8.75), y, 'stone', 'plinth', g, decks);
  deck(b, rectXZ(-9, 4.75, -6.5, 8.75), y, 'stone', 'plinth', g, decks);
  // the lantern dais over the channel (the central zone; deck 3 m on four posts)
  decks.push(platform(b, -20, 15, 1.2, 3, g).id);
  for (const [lx, lz] of [
    [-25, 11],
    [-15, 11],
    [-25, 22],
    [-15, 22],
  ])
    b.decorAt('stoneLantern', lx, lz, {});
  for (const [bx, bz] of [
    [-35, 28],
    [-5, 26],
  ])
    b.decorAt('banner', bx, bz, { tag: 'dragon' });
  torii(b, -30, -16.5, 0, toriiScale(3));
  const gate = box3(-32, y, P.z0, -28, y + DOOR_H, P.z0 + 0.5);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, P.z1);
  const boss = bossSpawn(b, 'dragonEmpress', 2, -20, 22, Math.PI, y);
  const seal = SEALS.A2 ?? null;
  ARENAS.push({
    stop: 'A2',
    fortId: 2,
    boss: 'dragonEmpress',
    floorY: y,
    clearRadius: 8,
    chargeLanes: [],
    kickPairs: [
      { lane: { x0: -33, z0: 8, x1: -30, z1: 11.5 }, axis: 'z' },
      { lane: { x0: -12, z0: 5, x1: -9, z1: 8.5 }, axis: 'z' },
    ],
    entry: [-30, P.z0],
    exit: [-11, 30.3],
    seal,
    perimeter: line,
    decks,
    roofed: false,
  });
  void CHANNEL;
  return fortRecord(b, 2, "The Dragon Empress's lantern court", court, y, [gate, box3(-15, y, 29.5, -3, y + 3, 30.5)], boss.id, gate, [box3(-37, y - 1, 0, -3, y + DECK_H + 1, 30)], seal ? [seal] : [], { x: -11.5, z: 26.6 });
}

// ------------------------------------------------------------------------------------------------ A3
/** The Hollow Ronin's sunken shrine: a graveyard behind broken 3 m walls (S, W, E, with gaps), open north to the great
 *  stair, the ruined shrine's base, the collapsed hall's two wall stubs as a kick pair of decks, tombstones, a plinth. */
export function sunkenShrine(b: LevelBuilder): Fort {
  const S = stop('A3');
  const P = S.pad!;
  const y = S.y;
  const g = 103;
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  const w = (r: { x0: number; z0: number; x1: number; z1: number }, h = 3) => softWall(b, r, y, h, 'stone', 'temple-wall', g, line);
  // broken walls: the entrance at x 39 … 43 (south, the shrine stairs' mouth); gaps where they have fallen; the north
  // is open to the great stair (its rim, the hard line, lies within 18 m there)
  w(rectXZ(P.x0, P.z0, 39, P.z0 + 0.6));
  w(rectXZ(43, P.z0, 54, P.z0 + 0.6));
  w(rectXZ(56.5, P.z0, P.x1, P.z0 + 0.6), 2.2);
  w(rectXZ(P.x0, P.z0 + 0.6, P.x0 + 0.6, 128));
  w(rectXZ(P.x0, 131, P.x0 + 0.6, 135), 2.4);
  w(rectXZ(P.x1 - 0.6, P.z0 + 0.6, P.x1, 126));
  w(rectXZ(P.x1 - 0.6, 129, P.x1, 136));
  // the ruined shrine's stone base: a 0.6 m PLINTH (cover in the Ronin's fight). It was tagged 'ronin-shrine', which the
  // renderer draws as a hall with its roof at the solid's top — a roof lying on the ground (the user: "a weird house that
  // is just a roof on the ground"); a plinth it is (the same box: the tuned fight floor does not change)
  b.grounded(rectXZ(31.5, 121, 38.5, 133), y + 0.6, 'stone', { tag: 'plinth', group: g });
  // the collapsed hall's standing wall stubs: two decks 4.2 m (2 m thick), faces 3 m apart — a kick pair
  deck(b, rectXZ(49, 128.6, 56, 130.6), y, 'stone', 'temple-wall', g, decks);
  deck(b, rectXZ(49, 133.6, 56, 135.6), y, 'stone', 'temple-wall', g, decks);
  // broken low walls and tombstones (0.6 m cover)
  for (const r of [rectXZ(40, 133, 43, 133.6), rectXZ(40, 124, 43, 124.6)]) b.grounded(r, y + 0.6, 'stone', { tag: 'temple-wall', group: g });
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 4; i++) {
      const cx = 47 + i * 3 + row * 1.5;
      const cz = 123 + row * 4;
      b.grounded(rectXZ(cx - 0.4, cz - 0.29, cx + 0.4, cz + 0.29), y + 0.6, 'stone', { tag: 'grave', group: g });
    }
  // the central plinth (deck 3 m)
  decks.push(platform(b, 43.8, 131, 1.2, 3, g).id);
  for (const [mx, mz] of [
    [38, 124],
    [54, 128],
    [44, 142],
    [58, 146],
  ])
    b.decorAt('mist', mx, mz, { scale: 0.35, tag: 'ronin' });
  for (const [lx, lz] of [
    [37.5, 119.5],
    [44.5, 119.5],
    [42, 140],
    [50, 140],
  ])
    b.decorAt('stoneLantern', lx, lz, { tag: 'ronin' });
  torii(b, 41, 110, 0, toriiScale(3), 'ronin');
  const gate = box3(39, y, P.z0, 43, y + DOOR_H, P.z0 + 0.6);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, 148.4);
  const boss = bossSpawn(b, 'hollowRonin', 3, 46, 138, Math.PI, y);
  const seal = SEALS.A3 ?? null;
  ARENAS.push({
    stop: 'A3',
    fortId: 3,
    boss: 'hollowRonin',
    floorY: y,
    clearRadius: 4,
    chargeLanes: [],
    kickPairs: [{ lane: { x0: 49, z0: 130.6, x1: 56, z1: 133.6 }, axis: 'x' }],
    entry: [41, P.z0],
    exit: [46, 149],
    seal,
    perimeter: line,
    decks,
    roofed: false,
  });
  return fortRecord(b, 3, "The Hollow Ronin's sunken shrine", court, y, [gate, box3(31, y, 148.4, 61, y + 3, 149)], boss.id, gate, [box3(30, y - 1, 117, 62, y + DECK_H + 1, 149)], seal ? [seal] : [], { x: 46.5, z: 144.5 });
}

/** The temple cliff's group: a sheer DRESSED-STONE face with its one vine strand — a built face, not a boulder (material
 *  'stone': the round-rock pass would split it into cylinders and nudge its skin off the vine). */
export const TEMPLE_CLIFF_GROUP = 1206;
export function hilltopTemple(b: LevelBuilder): Fort {
  const S = stop('A4');
  const y = S.y;
  const g = 104;
  // --- the temple gate (sanmon) on the plaza, the great stair's head
  templeGate(b, 40, 212, 0, 1);
  // --- the cliff between the plaza and the court's cliff-top annex: sheer rock with ONE vine strand on its plaza face
  vinedBlock(b, rectXZ(30, 216, 34, 226), y, 'stone', { tag: 'cliff', group: TEMPLE_CLIFF_GROUP }, [{ side: '+x', a0: 220.8, a1: 221.2 }]);
  // --- the court: tile-capped walls (3 m), the stair arrives through the east side at z 227.5 … 232.5
  const C = { x0: -22, z0: 216, x1: 22, z1: 244 };
  wall(b, rectXZ(C.x0, C.z0, C.x1, C.z0 + 0.6), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(C.x0, C.z0 + 0.6, C.x0 + 0.6, 245), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(C.x1 - 0.6, C.z0 + 0.6, C.x1, 227.5), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(C.x1 - 0.6, 232.5, C.x1, 245), 3, 'stone', { tag: 'temple-wall', group: g });
  for (const [lx, lz] of [
    [-6, 236],
    [6, 236],
    [-6, 224],
    [6, 224],
  ])
    b.decorAt('stoneLantern', lx, lz, {});
  // --- the great hall: outer x −19 … 19, z 245 … 271; walls 1 m, 8.6 m tall; doors x −5 … 5 (6 m high, lintel above)
  const H = 8.6;
  const hall = { x0: -19, z0: 245, x1: 19, z1: 271 };
  wall(b, rectXZ(hall.x0, hall.z0, -5, hall.z0 + 1), H, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(5, hall.z0, hall.x1, hall.z0 + 1), H, 'stone', { tag: 'temple-wall', group: g });
  b.solid(box3(-5, y + 6, hall.z0, 5, y + H, hall.z0 + 1), 'wood', { tag: 'beam', group: g }); // the lintel over the doors
  wall(b, rectXZ(hall.x0, hall.z1 - 1, hall.x1, hall.z1), H, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(hall.x0, hall.z0 + 1, hall.x0 + 1, hall.z1 - 1), H, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(hall.x1 - 1, hall.z0 + 1, hall.x1, hall.z1 - 1), H, 'stone', { tag: 'temple-wall', group: g });
  // the ceiling slab (the multi-tier roofs rest on it): underside at the floor + 8.6 m
  b.solid(box3(hall.x0, y + H, hall.z0, hall.x1, y + H + 0.6, hall.z1), 'roof', { tag: 'temple-hall', group: g });
  // two rows of square pillars (1.2 m: kick faces 3.8 m apart along each row) to the ceiling, and 2 m beams at 5 m along
  // each row and across (wide enough for the Shogun to stand on: no player-only perch)
  for (const xc of [-10.5, 10.5]) {
    for (const zc of [250, 255, 260, 265]) b.grounded(rectXZ(xc - 0.6, zc - 0.6, xc + 0.6, zc + 0.6), y + H, 'wood', { tag: 'temple-pillar', group: g });
    b.solid(box3(xc - 1, y + 4.5, 249.45, xc + 1, y + 5, 265.55), 'wood', { tag: 'temple-beam', group: g }); // (ends 5 cm inside the end pillars' outer faces: not coplanar)
  }
  b.solid(box3(-9.5, y + 4.5, 256.5, 9.5, y + 5, 258.5), 'wood', { tag: 'temple-beam', group: g });
  for (const [fx, fz] of [
    [-15, 251],
    [15, 251],
    [-15, 265],
    [15, 265],
  ])
    b.decorAt('campfire', fx, fz, { scale: 1, tag: 'brazier', y: y + 0.885 });
  // the pagoda behind the hall: the landmark seen from the valley floor
  b.decorAt('pagoda', 0, 288, { scale: 1.6, yaw: 0, y: Math.round(b.th(0, 288) * 1000) / 1000 }); // (on the terrain: a rock there is rounded later)
  const door = box3(-5, y, hall.z0, 5, y + 6, hall.z0 + 1);
  const court = rectXZ(-18, 246, 18, 270);
  const boss = bossSpawn(b, 'shogun', 4, 0, 263, Math.PI, y);
  ARENAS.push({
    stop: 'A4',
    fortId: 4,
    boss: 'shogun',
    floorY: y,
    clearRadius: 8,
    chargeLanes: [],
    kickPairs: [{ lane: { x0: -11.1, z0: 250.6, x1: -9.9, z1: 254.4 }, axis: 'x' }],
    entry: [0, hall.z0],
    exit: null,
    seal: null,
    perimeter: [],
    decks: [],
    roofed: true,
  });
  return fortRecord(b, 4, "The Shogun's great hall", court, y, [door], boss.id, door, [box3(hall.x0, y - 1, hall.z0, hall.x1, y + H + 0.6, hall.z1)]);
}

/** Every arena in order (resets ARENAS); `seals`: the way-on seal box per arena stop (from the relief's step crossings). */
export function buildArenas(b: LevelBuilder, seals: Record<string, Box3 | null> = {}): Fort[] {
  ARENAS.length = 0;
  SEALS = seals;
  return [tollCamp(b), lanternCourt(b), sunkenShrine(b), hilltopTemple(b)];
}
export { ASCENT };

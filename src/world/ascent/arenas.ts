// The four boss arenas of the ascent, each a `Fort` record (bounds, courtyard = the fight floor, entrances, the boss,
// `gate` = the ENTRANCE door, closed while the boss is engaged; `seal` = the exit door + the seal where the way on
// crosses its first shelf step, solid until the boss falls; `shrine` = where the bell appears) plus what its boss needs
// (plan §11.4): the Bandit King's charge lanes ending in walls and his henchmen's vault gaps; the Dragon Empress's
// kick-pillars and reflecting channel (fire cannot burn in it) and her heavy guards' level posts; the Hollow Ronin's
// open graveyard with a standing wall pair and no dead ends; the Shogun's great hall with two pillar rows, 2 m beams at
// 5 m under the ceiling and wide doors.
//
// CONTAINMENT (the lead's ruling): the perimeter is 8 m of plain, non-climbable wall topped by a tiled cap pitched
// inward (solid 'wall-cap' to 8.8 m: out of reach of every motor move, drawn as an inward-pitched tiled roof); nothing
// standable more than 0.6 m above the floor within 12 m of the perimeter — raised platforms live in each arena's
// central zone; the kick pairs are 8 m tall (their tops out of reach) and ≥ 4.5 m from the perimeter; low cover ≤ 0.6 m.
import type { EnemySpawn, Fort, SolidMaterial } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';
import { bridge } from '../structures';
import { vinedBlock } from '../structures';
import { rectXZ } from '../terrain';
import { palisade, pillar, platform, templeGate, torii, toriiScale, wall } from './kit';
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
  /** The containment line: the perimeter wall rects (x/z) — nothing standable > 0.6 m within 12 m of them. */
  perimeter: { x0: number; z0: number; x1: number; z1: number }[];
  /** A roofed arena (the hall): contained by its ceiling, not by the 12 m rule. */
  roofed: boolean;
}

/** The way-on seals the builder computed from the relief (stop id → box); set by buildArenas. */
let SEALS: Record<string, Box3 | null> = {};

/** Perimeter wall: plain, non-climbable, PERIM_H m over the floor, with its 'wall-cap' (the inward-pitched tiled roof) to
 *  CAP_H — the cap is the only part above the 8 m line and nothing reaches it. */
export const PERIM_H = 8;
export const CAP_H = 8.8;
/** Kick pairs: 8 m (their tops out of reach), faces ≥ 1.2 m wide, 2.5–4 m apart, ≥ 4.5 m from the perimeter. */
export const KICK_H = 8;
function perimeter(b: LevelBuilder, r: { x0: number; z0: number; x1: number; z1: number }, floorY: number, material: SolidMaterial, tag: string, group: number, out: { x0: number; z0: number; x1: number; z1: number }[]): void {
  b.grounded(rectXZ(r.x0, r.z0, r.x1, r.z1), Math.round((floorY + PERIM_H) * 1000) / 1000, material, { tag, group });
  b.solid(box3(r.x0, floorY + PERIM_H, r.z0, r.x1, floorY + CAP_H, r.z1), 'roof', { tag: 'wall-cap', group });
  out.push(r);
}
/** A door lintel from the door head (4.5 m) to the cap's top: the doorway is capped to the wall's full height. */
const lintel = (b: LevelBuilder, x0: number, z0: number, x1: number, z1: number, floorY: number, group: number) => b.solid(box3(x0, floorY + 4.5, z0, x1, floorY + CAP_H, z1), 'wood', { tag: 'beam', group });

export const ARENAS: ArenaInfo[] = [];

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

const fortRecord = (b: LevelBuilder, id: number, name: string, court: { x0: number; z0: number; x1: number; z1: number }, floorY: number, entrances: Box3[], bossId: number, gate: Box3 | undefined, extra: Box3[] = [], seal: Box3[] = [], shrine?: { x: number; z: number }): Fort => {
  const ys = [floorY - 1, floorY + 12];
  let bounds = box3(court.x0 - 1, ys[0], court.z0 - 1, court.x1 + 1, ys[1], court.z1 + 1);
  for (const e of extra) bounds = box3(Math.min(bounds.min.x, e.min.x), Math.min(bounds.min.y, e.min.y), Math.min(bounds.min.z, e.min.z), Math.max(bounds.max.x, e.max.x), Math.max(bounds.max.y, e.max.y), Math.max(bounds.max.z, e.max.z));
  const f: Fort = { id, name, bounds, courtyard: box3(court.x0, floorY - 0.5, court.z0, court.x1, floorY + 8, court.z1), entrances, bossSpawnId: bossId };
  if (gate) f.gate = gate;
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
/** The Bandit King's toll camp: an 8 m capped stockade, tents, cook fires, timber kick screens, a central watch
 *  platform, the two breaches into the reinforcements' pockets, the toll bridge. */
export function tollCamp(b: LevelBuilder): Fort {
  const S = stop('A1');
  const P = S.pad!;
  const y = S.y;
  const g = 101; // arena solids' group (not the fort id: an arena has no wall-walk circuit)
  const line: ArenaInfo['perimeter'] = [];
  const st = (r: { x0: number; z0: number; x1: number; z1: number }) => perimeter(b, r, y, 'wood', 'palisade', g, line);
  // the stockade on the pad's edge: east entrance z −147.5 … −142.5, north exit x −2.5 … 2.5, breaches west / south
  st(rectXZ(P.x0, P.z0, P.x0 + 0.5, -142));
  st(rectXZ(P.x0, -139, P.x0 + 0.5, P.z1));
  st(rectXZ(P.x0 + 0.5, P.z0, -2, P.z0 + 0.5));
  st(rectXZ(1, P.z0, P.x1 - 0.5, P.z0 + 0.5));
  st(rectXZ(P.x1 - 0.5, P.z0, P.x1, -147.5));
  st(rectXZ(P.x1 - 0.5, -142.5, P.x1, P.z1));
  st(rectXZ(P.x0 + 0.5, P.z1 - 0.5, -2.5, P.z1));
  st(rectXZ(2.5, P.z1 - 0.5, P.x1 - 0.5, P.z1));
  lintel(b, P.x1 - 0.5, -147.5, P.x1, -142.5, y, g); // the entrance gatehouse
  lintel(b, -2.5, P.z1 - 0.5, 2.5, P.z1, y, g); // the exit gatehouse
  // the two breaches (0.6 m of broken palisade: the henchmen vault in) and the closed pockets behind them
  palisade(b, P.x0 + 0.25, -142, P.x0 + 0.25, -139, 0.6, g);
  palisade(b, -2, P.z0 + 0.25, 1, P.z0 + 0.25, 0.6, g);
  for (const A of S.annex ?? []) {
    const west = A.x1 <= P.x0 + 1e-6;
    if (west) {
      st(rectXZ(A.x0, A.z0, A.x0 + 0.5, A.z1));
      st(rectXZ(A.x0 + 0.5, A.z0, A.x1, A.z0 + 0.5));
      st(rectXZ(A.x0 + 0.5, A.z1 - 0.5, A.x1, A.z1));
    } else {
      st(rectXZ(A.x0, A.z0, A.x0 + 0.5, A.z1));
      st(rectXZ(A.x1 - 0.5, A.z0, A.x1, A.z1));
      st(rectXZ(A.x0 + 0.5, A.z0, A.x1 - 0.5, A.z0 + 0.5));
    }
  }
  // torii at the entrance (beyond the toll bridge) and the exit (north)
  torii(b, 36, -145, -Math.PI / 2, toriiScale(3.2));
  torii(b, 0, P.z1 + 2.2, 0, toriiScale(3));
  // the kick pair: two timber screens 8 m tall, 3 m apart, 4.5 m off the stockade
  wall(b, rectXZ(-11, -151, -10, -144), KICK_H, 'wood', { tag: 'palisade', group: g });
  wall(b, rectXZ(-7, -151, -6, -144), KICK_H, 'wood', { tag: 'palisade', group: g });
  // the watch platform in the central zone (deck 3.5 m: a jump and a ledge grab), the bridge archer's post
  platform(b, -2.3, -142.3, 1.2, 3.5, g);
  // low cover by the fires (0.6 m sandbags)
  for (const r of [rectXZ(-5.2, -152.6, -3.8, -151.2), rectXZ(9.3, -150.6, 10.7, -149.2)]) b.grounded(r, y + 0.6, 'wood', { tag: 'crate', group: g });
  // tents and cook fires (scenery), banners
  b.decorAt('house', -6.5, -128.5, { yaw: 0.2, scale: 0.8, tag: 'bandit-tent' });
  b.decorAt('house', 10, -153, { yaw: -0.3, scale: 0.8, tag: 'bandit-tent' });
  b.decorAt('campfire', -5, -146, { scale: 1 });
  b.decorAt('campfire', 9, -145.5, { scale: 0.9 });
  b.decorAt('banner', 14, -148.5, { yaw: -Math.PI / 2 });
  b.decorAt('banner', 14, -141.5, { yaw: -Math.PI / 2 });
  // the toll bridge over the river (deck at the road's height), from the gate to the far bank
  bridge(b, { axis: 'x', from: P.x1, to: 35.5, at: -145, width: 3.2, deckY: y + 0.02, group: 2001 });
  const gate = box3(P.x1 - 0.5, y, -147.45, P.x1, y + 4.5, -142.55);
  const exit = box3(-2.45, y, P.z1 - 0.5, 2.45, y + 4.5, P.z1);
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
      { rect: { x0: P.x0 + 0.5, z0: -137.25, x1: 15, z1: -134.75 }, axis: 'x', end: -1 }, // west into the stockade
      { rect: { x0: 3.75, z0: P.z0 + 0.5, x1: 6.25, z1: -126 }, axis: 'z', end: -1 }, // south into the stockade
    ],
    kickPairs: [{ lane: { x0: -10, z0: -151, x1: -7, z1: -144 }, axis: 'z' }],
    entry: [P.x1, -145],
    exit: [0, P.z1],
    seal,
    perimeter: line,
    roofed: false,
  });
  return fortRecord(
    b,
    1,
    "The Bandit King's toll camp",
    court,
    y,
    [gate, exit, box3(P.x0, y + 0.6, -141.95, P.x0 + 0.5, y + 3, -139.05), box3(-1.95, y + 0.6, P.z0, 0.95, y + 3, P.z0 + 0.5)],
    boss.id,
    gate,
    [box3(-20, y - 1, -160, 16, y + CAP_H, -124)],
    [exit, ...(seal ? [seal] : [])],
    { x: 0, z: -128.5 },
  );
}

// ------------------------------------------------------------------------------------------------ A2
/** The Dragon Empress's lantern court: 8 m capped walls, the vermilion pavilion (8.2 m) on the north, two kick pairs of
 *  8 m crimson pillars, a lantern dais over the reflecting channel, her heavy guards' posts. */
export function lanternCourt(b: LevelBuilder): Fort {
  const S = stop('A2');
  const P = S.pad!;
  const y = S.y;
  const g = 102;
  const line: ArenaInfo['perimeter'] = [];
  const w = (r: { x0: number; z0: number; x1: number; z1: number }) => perimeter(b, r, y, 'stone', 'temple-wall', g, line);
  // tile-capped walls: the entrance gap at x −32 … −28 (south), the exit at x −15 … −7 (north, east of the pavilion)
  w(rectXZ(P.x0, P.z0, -32, P.z0 + 0.5));
  w(rectXZ(-28, P.z0, P.x1, P.z0 + 0.5));
  w(rectXZ(P.x0, P.z0 + 0.5, P.x0 + 0.5, P.z1));
  w(rectXZ(P.x1 - 0.5, P.z0 + 0.5, P.x1, P.z1));
  w(rectXZ(-7, P.z1, P.x1, P.z1 + 0.6));
  // the vermilion pavilion closes the north-west (its body 8.2 m: above the 8 m line)
  b.grounded(rectXZ(-37, 30, -15, 41.5), y + 8.2, 'wood', { tag: 'crimson-pavilion', group: g });
  line.push({ x0: -37, z0: 30, x1: -15, z1: 30.5 });
  lintel(b, -32, P.z0, -28, P.z0 + 0.5, y, g);
  lintel(b, -15, P.z1, -7, P.z1 + 0.6, y, g);
  // the kick pairs: 2 × 2 m crimson pillars 8 m tall, faces 3 m apart across z, 4.5 m off the walls
  for (const xc of [-31, -9]) for (const zc of [6, 11]) pillar(b, xc, zc, 1, KICK_H, 'wood', { tag: 'crimson-pillar', group: g });
  // the lantern dais over the channel (the central zone; deck 3 m on four posts)
  platform(b, -20, 15, 1.2, 3, g);
  for (const [lx, lz] of [
    [-25, 9],
    [-15, 9],
    [-25, 22],
    [-15, 22],
  ])
    b.decorAt('stoneLantern', lx, lz, {});
  for (const [bx, bz] of [
    [-35, 28],
    [-5, 28],
  ])
    b.decorAt('banner', bx, bz, { tag: 'dragon' });
  torii(b, -30, P.z0 - 2.2, 0, toriiScale(3));
  torii(b, -11, 32.2, 0, toriiScale(3));
  const gate = box3(-32, y, P.z0, -28, y + 4.5, P.z0 + 0.5);
  const exit = box3(-15, y, P.z1, -7, y + 4.5, P.z1 + 0.6);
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
      { lane: { x0: -32, z0: 7, x1: -30, z1: 10 }, axis: 'x' },
      { lane: { x0: -10, z0: 7, x1: -8, z1: 10 }, axis: 'x' },
    ],
    entry: [-30, P.z0],
    exit: [-11, 30.3],
    seal,
    perimeter: line,
    roofed: false,
  });
  void CHANNEL;
  return fortRecord(b, 2, "The Dragon Empress's lantern court", court, y, [gate, exit], boss.id, gate, [box3(-37, y - 1, 0, -3, y + CAP_H, 41.5)], [exit, ...(seal ? [seal] : [])], { x: -11.5, z: 26.6 });
}

// ------------------------------------------------------------------------------------------------ A3
/** The Hollow Ronin's sunken shrine: 8 m capped walls round a graveyard, the ruined shrine's base, the standing wall
 *  pair (8 m), low broken walls and tombstones, a central plinth, mist. */
export function sunkenShrine(b: LevelBuilder): Fort {
  const S = stop('A3');
  const P = S.pad!;
  const y = S.y;
  const g = 103;
  const line: ArenaInfo['perimeter'] = [];
  const w = (r: { x0: number; z0: number; x1: number; z1: number }) => perimeter(b, r, y, 'stone', 'temple-wall', g, line);
  // walls: the entrance at x 39 … 43 (south, the shrine stairs' mouth), the exit at x 44 … 48 (north)
  w(rectXZ(P.x0, P.z0, 39, P.z0 + 0.6));
  w(rectXZ(43, P.z0, P.x1, P.z0 + 0.6));
  w(rectXZ(P.x0, 148.4, 44, P.z1));
  w(rectXZ(48, 148.4, P.x1, P.z1));
  w(rectXZ(P.x0, P.z0 + 0.6, P.x0 + 0.6, 148.4));
  w(rectXZ(P.x1 - 0.6, P.z0 + 0.6, P.x1, 148.4));
  lintel(b, 39, P.z0, 43, P.z0 + 0.6, y, g);
  lintel(b, 44, 148.4, 48, P.z1, y, g);
  // the ruined shrine: its stone base (0.6 m; the broken hall above it is drawn, not walked)
  b.grounded(rectXZ(31.5, 129, 38.5, 141), y + 0.6, 'stone', { tag: 'ronin-shrine', group: g });
  // the collapsed hall's standing wall pair: 8 m, 2 m thick, faces 3 m apart across z, open at both ends
  wall(b, rectXZ(49, 132.6, 56, 134.6), KICK_H, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(49, 137.6, 56, 139.6), KICK_H, 'stone', { tag: 'temple-wall', group: g });
  // broken low walls and tombstones (0.6 m: cover you cannot stand above the fight on)
  for (const r of [rectXZ(40, 142, 43, 142.6), rectXZ(40, 124, 43, 124.6)]) b.grounded(r, y + 0.6, 'stone', { tag: 'temple-wall', group: g });
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 4; i++) {
      const cx = 47 + i * 3 + row * 1.5;
      const cz = 123 + row * 4;
      b.grounded(rectXZ(cx - 0.4, cz - 0.29, cx + 0.4, cz + 0.29), y + 0.6, 'stone', { tag: 'grave', group: g });
    }
  // the central plinth (deck 3 m), a raised place in the middle of the graveyard
  platform(b, 43.8, 135, 1.2, 3, g);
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
  torii(b, 41, P.z0 - 1.6, 0, toriiScale(3), 'ronin');
  const gate = box3(39, y, P.z0, 43, y + 4.5, P.z0 + 0.6);
  const exit = box3(44, y, 148.4, 48, y + 4.5, P.z1);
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
    kickPairs: [{ lane: { x0: 49, z0: 134.6, x1: 56, z1: 137.6 }, axis: 'x' }],
    entry: [41, P.z0],
    exit: [46, 149],
    seal,
    perimeter: line,
    roofed: false,
  });
  return fortRecord(b, 3, "The Hollow Ronin's sunken shrine", court, y, [gate, exit], boss.id, gate, [box3(30, y - 1, 117, 62, y + CAP_H, 149)], [exit, ...(seal ? [seal] : [])], { x: 46.5, z: 144.5 });
}

export function hilltopTemple(b: LevelBuilder): Fort {
  const S = stop('A4');
  const y = S.y;
  const g = 104;
  // --- the temple gate (sanmon) on the plaza, the great stair's head
  templeGate(b, 40, 212, 0, 1);
  // --- the cliff between the plaza and the court's cliff-top annex: sheer rock with ONE vine strand on its plaza face
  vinedBlock(b, rectXZ(30, 216, 34, 226), y, 'rock', { tag: 'cliff' }, [{ side: '+x', a0: 220.8, a1: 221.2 }]);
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
    b.solid(box3(xc - 1, y + 4.5, 249.4, xc + 1, y + 5, 265.6), 'wood', { tag: 'temple-beam', group: g });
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
  b.decorAt('pagoda', 0, 288, { scale: 1.6, yaw: 0 });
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

// The four boss arenas of the ascent, each a `Fort` record (bounds, courtyard = the fight floor, entrances, the boss,
// `gate` = the exit's door box) plus what its boss needs (plan §11.4): the Bandit King's charge lanes ending in walls
// and his henchmen's vault gaps; the Dragon Empress's kick-pillars and reflecting channel (fire cannot burn in it)
// and her heavy guards' level posts; the Hollow Ronin's open graveyard with a standing wall pair and no dead ends;
// the Shogun's great hall with two pillar rows, beams at 5 m and wide doors.
import type { EnemySpawn, Fort, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';
import { bridge } from '../structures';
import { vinedBlock } from '../structures';
import { rectXZ } from '../terrain';
import { crateStack, palisade, pillar, platform, templeGate, torii, toriiScale, wall, grave } from './kit';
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
}

/** Where each exit path crosses its first step (the terrain coder's relief): x, z, the path's direction there. */
export const SEAL_AT: Record<string, { x: number; z: number; dir: [number, number]; width: number } | null> = {
  A1: { x: -38, z: -103, dir: [0, 1], width: 3 },
  A2: { x: 9.1, z: 60.9, dir: [17, 12], width: 2.6 },
  A3: { x: 40, z: 175, dir: [0, 1], width: 4 },
  A4: null,
};

/** The seal box: across the path (its width + 1 m shoulders each side), 0.6 m thick, from the walking surface up 8 m. */
function sealBox(b: LevelBuilder, stopId: string): Box3 | null {
  const s = SEAL_AT[stopId];
  if (!s) return null;
  const L = Math.hypot(s.dir[0], s.dir[1]);
  const ux = s.dir[0] / L;
  const uz = s.dir[1] / L;
  const half = s.width / 2 + 1;
  // the door's two ends across the path and its thickness along it, as an axis-aligned box
  const xs = [s.x - uz * half, s.x + uz * half, s.x + ux * 0.3, s.x - ux * 0.3];
  const zs = [s.z + ux * half, s.z - ux * half, s.z + uz * 0.3, s.z - uz * 0.3];
  const y = b.groundAt(s.x, s.z, 0, b.th(s.x, s.z) + 1);
  const floor = Math.round(y * 1000) / 1000;
  return box3(Math.min(...xs), floor, Math.min(...zs), Math.max(...xs), floor + 8, Math.max(...zs));
}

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

const fortRecord = (b: LevelBuilder, id: number, name: string, court: { x0: number; z0: number; x1: number; z1: number }, floorY: number, entrances: Box3[], bossId: number, gate: Box3 | undefined, extra: Box3[] = []): Fort => {
  const ys = [floorY - 1, floorY + 12];
  let bounds = box3(court.x0 - 1, ys[0], court.z0 - 1, court.x1 + 1, ys[1], court.z1 + 1);
  for (const e of extra) bounds = box3(Math.min(bounds.min.x, e.min.x), Math.min(bounds.min.y, e.min.y), Math.min(bounds.min.z, e.min.z), Math.max(bounds.max.x, e.max.x), Math.max(bounds.max.y, e.max.y), Math.max(bounds.max.z, e.max.z));
  const f: Fort = { id, name, bounds, courtyard: box3(court.x0, floorY - 0.5, court.z0, court.x1, floorY + 8, court.z1), entrances, bossSpawnId: bossId };
  if (gate) f.gate = gate;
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
/** The Bandit King's toll camp: palisade, tents, cook fires, crate walls, a watch platform, the toll bridge. */
export function tollCamp(b: LevelBuilder): Fort {
  const S = stop('A1');
  const P = S.pad!;
  const y = S.y;
  const g = 101; // arena solids' group (not the fort id: an arena has no wall-walk circuit)
  const t = 0.25;
  const H = 3.2;
  // palisade on the pad's edge: east entrance z −147.5 … −142.5, north exit x −2.5 … 2.5, two low vault gaps
  palisade(b, P.x0 + t, P.z0 + t, P.x0 + t, -142, H, g); // west, south part
  palisade(b, P.x0 + t, -139, P.x0 + t, P.z1 - t, H, g); // west, north part
  palisade(b, P.x0 + t, P.z0 + t, -2, P.z0 + t, H, g); // south, west part
  palisade(b, 1, P.z0 + t, P.x1 - t, P.z0 + t, H, g); // south, east part
  palisade(b, P.x1 - t, P.z0 + t, P.x1 - t, -147.5, H, g); // east, south of the entrance
  palisade(b, P.x1 - t, -142.5, P.x1 - t, P.z1 - t, H, g); // east, north of it
  // the north stockade is TALL (8 m: the way on runs right behind it) with a capped gatehouse over the exit
  palisade(b, P.x0 + t, P.z1 - t, -2.5, P.z1 - t, 8, g); // north, west of the exit
  palisade(b, 2.5, P.z1 - t, P.x1 - t, P.z1 - t, 8, g); // north, east of it
  b.solid(box3(-2.5, y + 4.5, P.z1 - 0.5, 2.5, y + 8, P.z1), 'wood', { tag: 'beam', group: g }); // the gatehouse lintel
  // the two vault gaps: broken palisade 1.1 m high
  palisade(b, P.x0 + t, -142, P.x0 + t, -139, 1.1, g);
  palisade(b, -2, P.z0 + t, 1, P.z0 + t, 1.1, g);
  // torii at the entrance (outside the east gap) and the exit (north)
  torii(b, 36, -145, -Math.PI / 2, toriiScale(3.2)); // at the far end of the toll bridge
  torii(b, 0, P.z1 + 2.2, 0, toriiScale(3));
  // the crate walls: a kick pair 3 m apart (x −14 … −11), 4.5 m tall, along z — their tops are drop-in perches
  crateStack(b, rectXZ(-15.5, -155.5, -14.3, -143), 4.5, g);
  crateStack(b, rectXZ(-11.3, -155.5, -10.1, -143), 4.5, g);
  // the watch platform (deck 4 m) in the north-east corner, the bridge archer's post
  platform(b, 11, -130, 1.5, 4, g);
  // cover crates by the fires
  crateStack(b, rectXZ(-5.2, -152.6, -3.8, -151.2), 1.2, g);
  crateStack(b, rectXZ(9.3, -150.6, 10.7, -149.2), 2.4, g);
  // tents and cook fires (scenery), banners
  b.decorAt('house', -6.5, -128.5, { yaw: 0.2, scale: 0.8, tag: 'bandit-tent' });
  b.decorAt('house', 10, -153, { yaw: -0.3, scale: 0.8, tag: 'bandit-tent' });
  b.decorAt('campfire', -5, -146, { scale: 1 });
  b.decorAt('campfire', 9, -145.5, { scale: 0.9 });
  b.decorAt('banner', 14, -148.5, { yaw: -Math.PI / 2 });
  b.decorAt('banner', 14, -141.5, { yaw: -Math.PI / 2 });
  // the toll bridge over the river (deck at the road's height)
  bridge(b, { axis: 'x', from: P.x1, to: 35.5, at: -145, width: 3.2, deckY: y + 0.02, group: 2001 });
  const gate = box3(-2.5, y, P.z1 - 0.5, 2.5, y + 4.5, P.z1);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, P.z1 - 2);
  const boss = bossSpawn(b, 'banditKing', 1, 0, -146, 0, y);
  ARENAS.push({
    stop: 'A1',
    fortId: 1,
    boss: 'banditKing',
    floorY: y,
    clearRadius: 10,
    chargeLanes: [
      { rect: { x0: P.x0 + 0.5, z0: -137.25, x1: 15, z1: -134.75 }, axis: 'x', end: -1 }, // west into the palisade
      { rect: { x0: 3.75, z0: P.z0 + 0.5, x1: 6.25, z1: -126 }, axis: 'z', end: -1 }, // south into the palisade
    ],
    kickPairs: [{ lane: { x0: -14.3, z0: -155.5, x1: -11.3, z1: -143 }, axis: 'z' }],
    entry: [P.x1, -145],
    exit: [0, P.z1],
    seal: sealBox(b, 'A1'),
  });
  return fortRecord(
    b,
    1,
    "The Bandit King's toll camp",
    court,
    y,
    [box3(P.x1 - 0.5, y, -147.45, P.x1, y + H, -142.55), gate, box3(P.x0, y + 1.6, -141.95, P.x0 + 0.5, y + H, -139.05), box3(-1.95, y + 1.6, P.z0, 0.95, y + H, P.z0 + 0.5)],
    boss.id,
    gate,
  );
}

// ------------------------------------------------------------------------------------------------ A2
/** The Dragon Empress's lantern court: low walls, the vermilion pavilion, kick-pillars, the reflecting channel. */
export function lanternCourt(b: LevelBuilder): Fort {
  const S = stop('A2');
  const P = S.pad!;
  const y = S.y;
  const g = 102;
  // low tile-capped walls south / west / east (1.1 m: a vault), the entrance gap at x −32 … −28
  wall(b, rectXZ(P.x0, P.z0, -32, P.z0 + 0.5), 1.1, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(-28, P.z0, P.x1, P.z0 + 0.5), 1.1, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(P.x0, P.z0 + 0.5, P.x0 + 0.5, 30.5), 1.1, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(P.x1 - 0.5, P.z0 + 0.5, P.x1, 30), 1.1, 'stone', { tag: 'temple-wall', group: g });
  // north: the vermilion pavilion on its terrace (west), the exit at x −15 … −7, a tall wall east of it
  b.grounded(rectXZ(-37, 30.5, -15, 41.5), y + 6.9, 'wood', { tag: 'crimson-pavilion', group: g });
  wall(b, rectXZ(-7, 30, P.x1, 30.6), 8, 'stone', { tag: 'temple-wall', group: g });
  // the kick-pillars: two facing pairs each side (1.2 m square, 4.5 m, faces 3 m apart across x) — perches and her hop
  // points; stone lanterns between
  const pillars: Solid[] = [];
  for (const zc of [5.6, 22.6])
    for (const xc of [-34.6, -30.4, -9.6, -5.4]) pillars.push(pillar(b, xc, zc, 0.6, 4.5, 'wood', { tag: 'crimson-pillar', group: g }));
  for (const [lx, lz] of [
    [-32.5, 10],
    [-7.5, 10],
    [-32.5, 26],
    [-7.5, 26],
  ])
    b.decorAt('stoneLantern', lx, lz, {});
  for (const [bx, bz] of [
    [-36, 29],
    [-4, 29],
  ])
    b.decorAt('banner', bx, bz, { tag: 'dragon' });
  torii(b, -30, P.z0 - 2.2, 0, toriiScale(3));
  torii(b, -11, 32.2, 0, toriiScale(3));
  b.solid(box3(-15, y + 4.5, 30, -7, y + 8, 30.6), 'wood', { tag: 'beam', group: g }); // the gate's lintel (capped)
  const gate = box3(-15, y, 30, -7, y + 4.5, 30.6);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, P.z1);
  const boss = bossSpawn(b, 'dragonEmpress', 2, -20, 22, Math.PI, y);
  ARENAS.push({
    stop: 'A2',
    fortId: 2,
    boss: 'dragonEmpress',
    floorY: y,
    clearRadius: 9.5,
    chargeLanes: [],
    kickPairs: [
      { lane: { x0: -34, z0: 5, x1: -31, z1: 6.2 }, axis: 'z' },
      { lane: { x0: -9, z0: 22, x1: -6, z1: 23.2 }, axis: 'z' },
    ],
    entry: [-30, P.z0],
    exit: [-11, 30.3],
    seal: sealBox(b, 'A2'),
  });
  void CHANNEL;
  return fortRecord(b, 2, "The Dragon Empress's lantern court", court, y, [box3(-32, y, P.z0, -28, y + 3, P.z0 + 0.5), gate], boss.id, gate, [box3(-37, y - 1, 30, -3, y + 9, 41.5)]);
}

// ------------------------------------------------------------------------------------------------ A3
/** The Hollow Ronin's sunken shrine: the ruined shrine, a standing wall pair, broken walls, graves in mist. */
export function sunkenShrine(b: LevelBuilder): Fort {
  const S = stop('A3');
  const P = S.pad!;
  const y = S.y;
  const g = 103;
  // south: broken walls either side of the stair's mouth (x 39 … 43): beyond them is the stair (the way back)
  wall(b, rectXZ(P.x0, P.z0, 39, P.z0 + 0.6), 2, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(43, P.z0, P.x1, P.z0 + 0.6), 2, 'stone', { tag: 'temple-wall', group: g });
  // north: the shrine's tall back wall (8 m: the great stair runs behind it), the exit x 44 … 48 under a capped lintel
  wall(b, rectXZ(P.x0, 148.4, 44, 149), 8, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(48, 148.4, P.x1, 149), 8, 'stone', { tag: 'temple-wall', group: g });
  b.solid(box3(44, y + 4.5, 148.4, 48, y + 8, 149), 'wood', { tag: 'beam', group: g });
  // the ruined shrine against the west bank (its roof 5.4 m: a perch far from the tall wall)
  b.grounded(rectXZ(30.5, 129, 37.5, 141), y + 5.4, 'wood', { tag: 'ronin-shrine', group: g });
  // the collapsed hall: one standing wall pair (faces 3 m apart across z, 4.5 m tall, open at both ends)
  wall(b, rectXZ(50, 133.4, 57, 134.6), 4.5, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(50, 137.6, 57, 138.8), 4.5, 'stone', { tag: 'temple-wall', group: g });
  // broken low walls (1.2 m cover)
  wall(b, rectXZ(40, 142, 43, 142.6), 1.2, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(40, 124, 43, 124.6), 1.2, 'stone', { tag: 'temple-wall', group: g });
  // graves: staggered rows in the south-east, clear of the fight floor's middle and 3 m from the edges
  for (let row = 0; row < 2; row++) for (let i = 0; i < 4; i++) grave(b, 47 + i * 3 + row * 1.5, 123 + row * 4, true, g);
  // mist banks, blue lanterns, a ronin torii at the stair's head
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
  const gate = box3(44, y, 148.4, 48, y + 4.5, 149);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, 148.4);
  const boss = bossSpawn(b, 'hollowRonin', 3, 46, 138, Math.PI, y);
  ARENAS.push({
    stop: 'A3',
    fortId: 3,
    boss: 'hollowRonin',
    floorY: y,
    clearRadius: 6,
    chargeLanes: [],
    kickPairs: [{ lane: { x0: 50, z0: 134.6, x1: 57, z1: 137.6 }, axis: 'x' }],
    entry: [41, P.z0],
    exit: [46, 149],
    seal: sealBox(b, 'A3'),
  });
  return fortRecord(b, 3, "The Hollow Ronin's sunken shrine", court, y, [box3(39, y, P.z0, 43, y + 3, P.z0 + 0.6), gate], boss.id, gate, [box3(30, y - 1, 117, 62, y + 9, 149)]);
}

// ------------------------------------------------------------------------------------------------ A4
/** The temple gate plaza (two heavies' ground), the vine cliff, the court and the Shogun's great hall. */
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
  // two rows of square pillars (1.2 m: kick faces 3.8 m apart along each row), standable beams at 5 m along each row
  for (const xc of [-10.5, 10.5]) {
    for (const zc of [250, 255, 260, 265]) b.grounded(rectXZ(xc - 0.6, zc - 0.6, xc + 0.6, zc + 0.6), y + H, 'wood', { tag: 'temple-pillar', group: g });
    b.solid(box3(xc - 0.25, y + 4.5, 249.4, xc + 0.25, y + 5, 265.6), 'wood', { tag: 'temple-beam', group: g });
  }
  b.solid(box3(-10.25, y + 4.5, 257.25, 10.25, y + 5, 257.75), 'wood', { tag: 'temple-beam', group: g });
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
  });
  return fortRecord(b, 4, "The Shogun's great hall", court, y, [door], boss.id, door, [box3(hall.x0, y - 1, hall.z0, hall.x1, y + H + 0.6, hall.z1)]);
}

/** Every arena in order (resets ARENAS). */
export function buildArenas(b: LevelBuilder): Fort[] {
  ARENAS.length = 0;
  return [tollCamp(b), lanternCourt(b), sunkenShrine(b), hilltopTemple(b)];
}
export { ASCENT };

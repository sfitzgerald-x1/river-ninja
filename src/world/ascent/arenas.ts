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

/** The OPEN forts (no gate: the King's ruined fort, by the user's ruling) and their resume shrine's designated stands —
 *  the barracks' west room, inside the east gate: out of every archer post's sight (its walls cut each line), ≥ 2 m
 *  outside the King's court, beyond his seated henchmen's reach (the lead's ruling ii). */
export const OPEN_FORTS: readonly number[] = [1];
export const OPEN_FORT_SHRINE_SPOTS: Record<number, readonly { x: number; z: number }[]> = { 1: [{ x: -10.4, z: -158.9 }, { x: -10.9, z: -159.2 }, { x: -10, z: -158.6 }] };

/** THE KING'S BENCH FIXTURES (src/mechanics/bandit/ascent.ts, local + (0, 6, −140); the bandit coder's table): rect and
 *  top over the floor. The fort keeps each exactly (the stockade, the hall's deck and pier, the barricades). */
export const FORT_BENCH: readonly { what: string; x0: number; z0: number; x1: number; z1: number; h: number }[] = [
  { what: 'west palisade (south)', x0: -15, z0: -155, x1: -14.4, z1: -144, h: 3.5 },
  { what: 'west vault stretch', x0: -15, z0: -144, x1: -14.4, z1: -136, h: 3.2 },
  { what: 'west palisade (north)', x0: -15, z0: -136, x1: -14.4, z1: -125, h: 3.5 },
  { what: 'south palisade (west of the gap)', x0: -14.4, z0: -155, x1: -2.5, z1: -154.4, h: 3.5 },
  { what: 'south palisade (east of the gap)', x0: 2.5, z0: -155, x1: 6, z1: -154.4, h: 3.5 },
  { what: 'south vault stretch', x0: 6, z0: -155, x1: 10, z1: -154.4, h: 3.2 },
  { what: 'south palisade (east)', x0: 10, z0: -155, x1: 14.4, z1: -154.4, h: 3.5 },
  { what: 'the watch deck (the well-house base)', x0: 0, z0: -142.4, x1: 2.4, z1: -140, h: 3.5 },
  { what: 'the kick block (the hall pier)', x0: 5.4, z0: -142.4, x1: 6.6, z1: -140, h: 3.5 },
  { what: 'crate (−12, −151)', x0: -12, z0: -151, x1: -10, z1: -149, h: 2.2 },
  { what: 'crate (6, −149)', x0: 6, z0: -149, x1: 8.5, z1: -147, h: 1.6 },
  { what: 'crate (2, −131)', x0: 2, z0: -131, x1: 3.6, z1: -129.4, h: 1.2 },
  { what: 'crate (−14.4, −134)', x0: -14.4, z0: -134, x1: -12, z1: -132, h: 2 },
];
/** The fort's ways in and out for a walking body (the King's chase): the collapsed gatehouse's passage, the north breach. */
export const FORT_OPENINGS: readonly { name: string; x0: number; z0: number; x1: number; z1: number; axis: 'x' | 'z' }[] = [
  // (the passage's outer half drops to the river at the teeter bank: past x 16 the way on is the toll bridge, 3.2 m)
  { name: "the gatehouse's passage", x0: 13, z0: -147.5, x1: 15, z1: -142.5, axis: 'x' },
  { name: 'the north breach', x0: -6, z0: -123.2, x1: 2, z1: -114.8, axis: 'z' },
];
/** Each archer post's own way up from the court floor (driven with the real player: src/poc/world/fortRoutes.test.ts):
 *  [x, z, move] legs; the post (x, z, top over the floor). */
export type FortLeg = [number, number, 'walk' | 'jumpUp' | 'climb'];
export const FORT_ROUTES: readonly { name: string; post: { x: number; z: number; top: number }; legs: readonly FortLeg[] }[] = [
  { name: "the NE tower's broken stair", post: { x: 13.5, z: -120.5, top: 10 }, legs: [[5.5, -131.5, 'walk'], [9.1, -130.6, 'walk'], [9.1, -127.6, 'jumpUp'], [9.1, -124.8, 'jumpUp'], [9.1, -121.6, 'jumpUp'], [5.5, -119.3, 'jumpUp'], [8.4, -119.3, 'jumpUp'], [11.2, -119.6, 'jumpUp'], [13.5, -120.5, 'walk']] },
  { name: "the north breach's broken stair to the west walk", post: { x: -22, z: -134, top: 6 }, legs: [[-4, -129, 'walk'], [-6.7, -127, 'walk'], [-6.7, -124.7, 'jumpUp'], [-6.7, -122.9, 'jumpUp'], [-6.7, -121.1, 'jumpUp'], [-7.6, -119.3, 'jumpUp'], [-17, -119.3, 'walk'], [-20.5, -121.5, 'walk'], [-22.7, -126.5, 'walk'], [-22.7, -131, 'walk'], [-22, -134, 'walk']] },
  { name: "the vine on the gatehouse's south stub", post: { x: 15, z: -148.4, top: 7.5 }, legs: [[10, -149, 'walk'], [12.9, -150.2, 'walk'], [14.9, -150.2, 'climb'], [15, -148.4, 'walk']] },
  { name: 'the fallen SW tower section to the west walk', post: { x: -22, z: -134, top: 6 }, legs: [[-10, -127, 'walk'], [-16.6, -124.6, 'walk'], [-17.6, -132, 'walk'], [-17.6, -142.5, 'walk'], [-20, -144.6, 'walk'], [-20, -147.2, 'jumpUp'], [-20, -150.7, 'jumpUp'], [-20, -154.2, 'jumpUp'], [-20, -157.5, 'jumpUp'], [-22.7, -155, 'jumpUp'], [-22.7, -138, 'walk'], [-22, -134, 'walk']] },
];
/** PREPARED, NOT WIRED (the lead, pending the captain's answer on a shrine's activation zone): walking in through
 *  either box would arm the Fort shrine — the gatehouse's passage and the north breach's mouth. */
export const FORT_SHRINE_ACTIVATION: readonly { name: string; x0: number; z0: number; x1: number; z1: number }[] = [
  // (MEASURED with live enemies, the captain's Sol read of #289: the King engages at the courtyard's edge, x 14, coming in
  // by the gate, and by SIGHT — his dormant 22 m cone through the breach — at z −112.4 … −113.6 coming in by the breach;
  // each zone's far edge is ≥ 4 m beyond its engage line: the bridge x 18.5 … 22.5; the breach's approach, both
  // causeway sides, out to z −108)
  { name: 'the toll bridge before the gatehouse (4.5 m outside the court)', x0: 18.5, z0: -147.5, x1: 22.5, z1: -142.5 },
  { name: "the north breach's approach, both causeway sides (4.4 m beyond his sight line)", x0: -11, z0: -123.2, x1: 6.5, z1: -108 },
];
/** The court's sight rule (the lead's): of the court's 1 m grid at chest height, ≤ 10 % seen by all three posts, ≤ 15 %
 *  by none. */
/** THE THREE POST ARCHERS — OFF for now (the captain's decision: the fort lands without them while the combat coder's
 *  throttle is benched; they return with one line). The posts and their climbs are built either way;
 *  `buildAscent(seed, { postArchers: true })` builds them on (fort.test keeps them checked). */
export const FORT_POST_ARCHERS = false;
/** The King's starting henchmen (MIRRORED from the bandit module's `henchmen.start`: his fight is tuned on three). */
export const KING_HENCHMEN_START = 3;
export const FORT_COVER = { allMax: 10, noneMax: 15 } as const;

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
  /** The OPEN fort (A1, the King's ruined fort; the user: "you leave only by winning" does NOT apply here — he chases):
   *  no `Fort.gate`; its wall-walks and towers are ruled perches, checked by `fortProblems` instead of the soft caps. */
  open?: boolean;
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
  // THE RUINED FORT (greybox; the user: "a more fort style layout but with walls that have crumbled in certain regions";
  // the lead's b36f782e). A stone curtain round the King's tuned court, ruined in four named places, with the bandits'
  // timber stockade inside it standing exactly where his bench fixture's palisade, deck, kick block and crates stood
  // (src/mechanics/bandit/ascent.ts, local + (0, 6, −140)). No `Fort.gate`.
  const S = stop('A1');
  const P = S.pad!;
  const y = S.y;
  const g = 101;
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  const st = (x0: number, z0: number, x1: number, z1: number, h: number, tag = 'fort-wall', mat: SolidMaterial = 'stone') => b.grounded(rectXZ(x0, z0, x1, z1), Math.round((y + h) * 1000) / 1000, mat, { tag, group: g });
  const WALK = 6, PARA = 7;
  // --- the curtain: wall-walk at +6 behind a +7 outer parapet (2 m thick: 1.4 m walk + 0.6 m parapet)
  const curtain = (x0: number, z0: number, x1: number, z1: number, outer: 'x0' | 'x1' | 'z0' | 'z1') => {
    st(x0, z0, x1, z1, WALK);
    const q = { x0, z0, x1, z1 };
    if (outer === 'x0') q.x1 = x0 + 0.6; else if (outer === 'x1') q.x0 = x1 - 0.6; else if (outer === 'z0') q.z1 = z0 + 0.6; else q.z0 = z1 - 0.6;
    b.solid(box3(q.x0, y + WALK, q.z0, q.x1, y + PARA, q.z1), 'stone', { tag: 'fort-parapet', group: g });
  };
  curtain(-24, -156, -22, -124, 'x0'); // west
  st(-22, -135, -20.6, -133, WALK, 'fort-wall'); // the west wall-walk's landing (the archer's level 2 × 1.5 m stand)
  curtain(-18, -120, -6, -118, 'z1'); // north, west of the breach
  curtain(2, -120, 10, -118, 'z1'); // north, east of the breach
  curtain(-18, -162, 10, -160, 'z0'); // south (behind the barracks; no opening: the lead's ruling)
  // MERLONS (the strongest "fort" cue): 1 m boxes every 2 m on the outer parapets (+7 … +7.8) and round the tower tops
  // — none within 33 m of seal 1's line (−38, −101): nothing new to launch from near the hard line
  const nearSeal = (x: number, z: number) => Math.hypot(x + 38, z + 101) < 33 || z > -126;
  // MERLONS as ONE CAP PER STRETCH (+0.8 over the parapet or tower top; World Art draws the merlons on it), clipped
  // south of z −126: nothing new to launch from near seal 1's escarpment (the order check found a north merlon did)
  const merlons = (x0: number, z0: number, x1: number, z1: number, base: number) => {
    const zz1 = Math.min(z1, -126);
    if (zz1 - z0 < 0.5 || nearSeal((x0 + x1) / 2, (z0 + zz1) / 2)) return;
    b.solid(box3(x0, y + base, z0, x1, y + base + 0.8, zz1), 'stone', { tag: 'merlons', group: g });
  };
  merlons(-24, -156, -23.4, -124, PARA); // west parapet
  // (none on the north curtain or the NE tower's north side: ~10 m from A1's escarpment, a merlon top there is a
  // launch onto the shelf past seal 1 — the order check found it)
  merlons(-18, -162, 10, -161.4, PARA); // south
  merlons(10, -162, 16, -161.4, 9); merlons(15.4, -161.4, 16, -156, 9); merlons(10, -161.4, 10.6, -156, 9); merlons(10.6, -156.6, 15.4, -156, 9); // SE tower

  // (b) THE NORTH BREACH x −6 … 2: rubble spilling both ways (≤ 30°: 0.4 m risers on 0.8 m treads)
  for (let k = 0; k < 4; k++) {
    st(-6, -120 - 0.8 * (k + 1), 2, -120 - 0.8 * k, 1.6 - 0.4 * k, 'rubble');
    st(-6, -118 + 0.8 * k, 2, -118 + 0.8 * (k + 1), 1.6 - 0.4 * k, 'rubble');
  }
  st(-6, -120, 2, -118, 1.6, 'rubble');
  // --- the corner towers
  st(10, -124, 16, -118, 10, 'fort-tower'); // NE: the tower post (+10)
  st(10, -162, 16, -156, 9, 'fort-tower'); // SE (+9)
  st(-24, -124, -18, -118, 6, 'fort-tower'); // NW: wall height (seal 1's line is 26 m off)
  // (c) THE SW TOWER broken at half height; its upper half lies fallen along the west ward as one long section
  st(-24, -162, -18, -156, 4.5, 'fort-tower');
  st(-22, -156, -18, -152.5, 3.4, 'fallen-section'); // (its full width, lying north from the stump's foot, sinking)
  st(-22, -152.5, -18, -149, 2.3, 'fallen-section');
  st(-22, -149, -18, -145.5, 1.2, 'fallen-section');
  // (a) THE GATEHOUSE, arch collapsed: two flanking stubs of different heights astride the bridge's end, rubble between
  // south stub: the gatehouse post (+7.5), its vine INLAID on its inner (west) face (the archer's way up)
  vinedBlock(b, rectXZ(14, -152, 18, -147.5), y + 7.5, 'stone', { tag: 'gatehouse', group: g }, [{ side: '-x', a0: -150.4, a1: -150 }]);
  st(14, -142.5, 18, -138, 4, 'gatehouse'); // north stub
  // the fallen arch's SPRINGERS: a corbelled stub on each stub's passage face reaching 1 m toward the other
  b.solid(box3(14, y + 4, -147.5, 18, y + 5, -146.5), 'stone', { tag: 'arch-springer', group: g });
  b.solid(box3(14, y + 3, -143.5, 18, y + 4, -142.5), 'stone', { tag: 'arch-springer', group: g });
  // the arch's rubble heap in the passage (≤ 0.4 m: a body walks over it)
  // the passage's paving (flush with the bridge's deck: the terrain falls toward the bank under it), the arch's rubble on it
  b.solid(box3(14, y - 0.4, -147.5, 16, y + 0.02, -142.5), 'stone', { tag: 'paving', group: g });
  b.solid(box3(14.6, y + 0.02, -147.5, 15.9, y + 0.42, -146.5), 'stone', { tag: 'rubble', group: g });
  b.solid(box3(14.6, y + 0.02, -143.5, 15.9, y + 0.37, -142.5), 'stone', { tag: 'rubble', group: g });
  // (d) THE EAST BANK: a low jagged stretch on the lip, undermined (stepped +3.5 / +2.5, +2); open to the teeter elsewhere
  st(15, -138, 16.2, -136, 3.5, 'fort-wall');
  st(15, -136, 16.2, -134, 2.5, 'fort-wall');
  st(15, -129, 16.2, -124, 2, 'fort-wall');
  // --- the gutted barracks against the south curtain (walls +4.5, no roof; two door gaps ≥ 2.5 m in its north wall)
  st(-12, -160, -11.4, -157.2, 4.5, 'barracks');
  st(8, -160, 8.6, -157.2, 4.5, 'barracks');
  st(-12, -157.2, -2.5, -156.6, 4.5, 'barracks');
  st(2.5, -157.2, 8.6, -156.6, 4.5, 'barracks'); // its door x −2.5 … 2.5, in line with the stockade's south gap (the spur to the Fort shrine in its west room: no post sees in)
  // --- the wall-run route (the user's "places where wall-running is the obvious move"): the north curtain's inner face
  // between two buttresses (x −17.4 and −8), a straight 9.4 m run line over a 3 m sprint lane, to the BROKEN STAIR at
  // the breach's west lip: its lower flight is gone; the upper landing (+2.5) climbs by +1.2 steps to the wall-walk
  st(-18, -121, -17.4, -120, 6, 'buttress');
  st(-8, -121, -7.4, -120, 6, 'buttress');
  st(-7.4, -125.4, -6, -123.6, 1.5, 'stair'); // (1.5 m rises on ≈ 1.8 m treads: a body jumps up each with a run-up)
  st(-7.4, -123.6, -6, -121.8, 3, 'stair');
  st(-7.4, -121.8, -6, -120, 4.5, 'stair');
  // the NE tower's broken stair (the tower post's way up): steps against its west face (+1.2, +2.4, +3.6) onto the
  // north wall-walk (+6), then a landing on the walk (+8) and the tower's top (+10)
  st(8.2, -128.4, 10, -125.6, 1.5, 'stair'); // (1.5 m rises on 2.8 m treads, 1.8 m wide: a body jumps up each)
  st(8.2, -125.6, 10, -122.8, 3, 'stair');
  st(8.2, -122.8, 10, -120, 4.5, 'stair');
  b.solid(box3(7.6, y + WALK, -120, 10, y + 8, -118.6), 'stone', { tag: 'stair', group: g }); // the landing on the wall-walk (2.4 m long)
  // --- the bandits' timber stockade: the bench fixture's palisade lines (+3.5) with its two vault stretches (+3.2)
  const pal = (x0: number, z0: number, x1: number, z1: number, h = 3.5) => { st(x0, z0, x1, z1, h, 'palisade', 'wood'); line.push({ x0, z0, x1, z1 }); };
  pal(-15, -155, -14.4, -144); pal(-15, -144, -14.4, -136, 3.2); pal(-15, -136, -14.4, -125); // west
  pal(-14.4, -155, -2.5, -154.4); pal(2.5, -155, 6, -154.4); pal(6, -155, 10, -154.4, 3.2); pal(10, -155, 14.4, -154.4); // south (its old gate gap x −2.5 … 2.5 stays open)
  // THE OLD INNER HALL, one ruined building (a U open to the east): its NORTH wall runs along z −142.4 … −140 — the
  // bench fixture's two tuned blocks ARE its broken pieces: the well-house base (x 0 … 2.4, +3.5) and the surviving
  // NE corner pier (x 5.4 … 6.6, +3.5, the kick block), the 3 m between them the fallen bay (the kick pair's gap, open
  // at the ground); a door gap x −4 … 0; its WEST wall (x −9.3 … −8.7) meets it in a real corner; its SOUTH wall
  // crumbles eastward in three steps (+4.5 / +3 / +1.5), rubble at its foot
  st(-9.3, -142.4, -6.5, -140, 5.5, 'hall-wall'); // north wall, west of the door, crumbling toward it
  st(-6.5, -142.4, -4, -140, 4.5, 'hall-wall');
  st(-4, -142.2, 0, -140.2, 0.25, 'hall-sill'); // the door's threshold (walkable)
  decks.push(st(0, -142.4, 2.4, -140, 3.5, 'hall-wall').id); // the well-house base (bench: the watch deck)
  st(5.4, -142.4, 6.6, -140, 3.5, 'hall-pier'); // the corner pier (bench: the kick block — a kick face, not a deck)
  st(-9.3, -149, -8.7, -142.4, 5.5, 'hall-wall'); // west wall
  st(-8.7, -149, -6.5, -148.4, 4.5, 'hall-wall'); // south wall, crumbling east
  st(-6.5, -149, -4.5, -148.4, 3, 'hall-wall');
  st(-4.5, -149, -2.5, -148.4, 1.5, 'hall-wall');
  st(-4.5, -149.9, -3.3, -149, 0.4, 'rubble'); // rubble at the crumbled wall's outer foot
  st(-3.3, -149.7, -2.3, -149, 0.3, 'rubble');
  // the well itself: a stone ring beside the well-house base (0.8 m)
  // (south of the well-house base, out of the clear circle and the charge lanes; 0.9 m clear of the base)
  st(0.4, -145.2, 2, -144.95, 0.8, 'well'); st(0.4, -143.55, 2, -143.3, 0.8, 'well');
  st(0.4, -144.95, 0.65, -143.55, 0.8, 'well'); st(1.75, -144.95, 2, -143.55, 0.8, 'well');
  // the bandits' timber barricades (the bench crates: same footprints and heights)
  st(-12, -151, -10, -149, 2.2, 'barricade', 'wood');
  st(6, -149, 8.5, -147, 1.6, 'barricade', 'wood');
  st(2, -131, 3.6, -129.4, 1.2, 'barricade', 'wood');
  st(-14.4, -134, -12, -132, 2, 'barricade', 'wood');
  b.decorAt('campfire', -2, -146, { scale: 1 });
  b.decorAt('house', -6.5, -128.5, { yaw: 0.2, scale: 0.8, tag: 'bandit-tent' });
  b.decorAt('banner', 14.4, -147.9, { yaw: -Math.PI / 2 });
  { const bn = b.decor[b.decor.length - 1]; bn.pos.y = y + 7.5; } // (on the south stub's top, at its inner north-west corner)
  // the toll bridge (unchanged)
  // (the river beside the gatehouse: water x 18.3 … ≈ 26 under it; the far bank level with the deck from x 28)
  bridge(b, { axis: 'x', from: P.x1, to: 29, at: -145, width: 3.2, deckY: y + 0.02, group: 2001, pillarEvery: 4.3 });
  // (the bench court's: ±14.4 about (0, −140) — the box reaches the stockade's inner faces, so his charge ends IN the wall:
  // the stun, his main punish window; at ±14 it stopped 1.2 m short in a plain recovery — the bandit coder's bench)
  const court = rectXZ(-14.4, -154.4, 14.4, -125.6);
  const boss = bossSpawn(b, 'banditKing', 1, 4, -134, 0, y);
  const seal = SEALS.A1 ?? null;
  ARENAS.push({
    stop: 'A1',
    fortId: 1,
    boss: 'banditKing',
    floorY: y,
    clearRadius: 7, // what the King's bench court holds (src/mechanics/bandit/ascent.ts; the user's "build it as shown")
    chargeLanes: [
      { rect: { x0: -14.4, z0: -137.25, x1: 15, z1: -134.75 }, axis: 'x', end: -1 },
      { rect: { x0: 10.5, z0: -154.4, x1: 13, z1: -126 }, axis: 'z', end: -1 },
    ],
    kickPairs: [],
    entry: [P.x1, -145],
    exit: [-2, -127], // (where the road leaves the court for the north breach)
    seal,
    perimeter: line,
    decks,
    roofed: false,
    open: true,
  });
  return fortRecord(
    b,
    1,
    "The Bandit King's ruined fort",
    court,
    y,
    [box3(-6, y, -125.6, 6, y + 3, -125), box3(-15, y + 3.2, -144, -14.4, y + 5.2, -136), box3(6, y + 3.2, -155, 10, y + 5.2, -154.4)],
    boss.id,
    undefined,
    [box3(-24, y - 1, -162, 18, y + 11, -118)],
    seal ? [seal] : [],
    { x: -6, z: -133 },
  );
}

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

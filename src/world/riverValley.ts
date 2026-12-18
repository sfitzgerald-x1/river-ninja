// The game world: a 600 × 600 m river valley (301 × 301 heightfield, 2 m cells, origin at the centre).
// North = +Z. The river flows north → south through the middle; the player starts in the south village facing north.
// Compass: in this right-handed, +Y-up frame a player facing north (+Z) has −X on his right, so EAST = −X and WEST = +X.
//
//   1 South meadow & village   x −100…−10, z −290…−180   spawn, torii, houses with roofs, vault walls, grass, group 1
//   2 River & banks            the whole valley floor    winding river 10–16 m wide, two bridges, ford, stepping rocks, pools
//   3 East pine terraces       x −110…−45, z −150…−30    five shelves (risers 2–2.5 m, climbable), fallen-trunk slide, group 2
//   4 West bamboo cliffs       x 20…101,  z −30…165      12–16 m climbable cliff band, wall-run gallery + pit, 2 shafts, vines, group 3
//   5 Heron Gate               x 98…146,  z 88…136       outpost fort on the west bench (y 20), shogun 1, group 4 outside
//   6 North gorge & waterfall  z 145…222                 (relief only in v1) gorge walls, falls 13 → 36 m
//   7 High plateau             z 222…290                 (relief only in v1)
//   8 Kurokawa Keep            x 20…100, z 240…290       (v2)
import type { Backdrop, Level, River } from '../core/contract';
import { box3, clamp, Rng, smoothstep, type Box3 } from '../core/math';
import { LevelBuilder } from './builder';
import { bambooGrove, jitterGrid, nearSolid, tree, type BambooGrove, type GroveSpec } from './forest';
import { fort, fortPadRect, type FortOpts, type FortResult } from './fort';
import { BAMBOO, DECOR_ROCK_MAX_H, DECOR_SIZE, TREE, trunkHalfWidth } from './metrics';
import { fbm, ridged } from './noise';
import { bridge, crate, house, lowWall, VINE_WIDTH, vinedBlock } from './structures';
import { PAINT, rectXZ, TerrainComposer, type RectXZ } from './terrain';
import { deepWaterBoxes } from './water';
import type { RoofRow } from './roofs';
import { segRectDist, SITES, type LandformCtx, type LandformHook, type Site } from './sites';
import { ALLEY, CAMP, CRITICAL_PATH, FORK, MOAT, SPAWN, SPAWN_GROVE } from './criticalPath';
import { carveMoat, criticalPieces, criticalSquads } from './designed';

// ---------------------------------------------------------------------------------------------- layout tables
type Knots = [number, number][];
/** Piecewise-linear lookup. */
export function pw(k: Knots, t: number): number {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++)
    if (t <= k[i][0]) {
      const [a, va] = k[i - 1];
      const [b, vb] = k[i];
      return va + ((vb - va) * (t - a)) / (b - a);
    }
  return k[k.length - 1][1];
}

/** Valley floor height by z (the river falls from the plateau through the gorge to the south). */
const FLOOR: Knots = [
  [-300, 0],
  [-150, 1.5],
  [0, 4],
  [120, 7],
  [150, 9],
  [216, 13.6], // plunge pool: the surface is nearly flat up to the foot of the falls (on a terrain vertex row) …
  [220, 36], // … then rises 22 m in 4 m: the falls face is far too steep to stand on
  [300, 40],
];
/** Half-width of the flat floor around the valley axis. */
const FLOOR_W: Knots = [
  [-300, 95],
  [-180, 105],
  [-60, 85],
  [40, 80],
  [125, 68],
  [148, 24],
  [212, 22],
  [232, 100],
  [300, 110],
];
/** Horizontal run of the valley sides (shorter = steeper). */
const SIDE_RUN: Knots = [
  [-300, 62],
  [125, 62],
  [148, 16],
  [212, 16],
  [232, 55],
  [300, 55],
];
/** Ridge height above the floor. */
const RIDGE_H: Knots = [
  [-300, 58],
  [0, 66],
  [140, 72],
  [214, 50],
  [300, 48],
];

export const FLOOR_Y = (z: number) => pw(FLOOR, z);

/** River control points (north → south): x, z, width, centre water depth. */
const RIVER_CTRL: [number, number, number, number][] = [
  [4, 298, 10, 2.6], // north mouth: deep water between sheer walls (no way out of the valley)
  [-1, 282, 10, 2.6],
  [-2, 268, 11, 0.9],
  [2, 245, 11, 0.9],
  [0, 226, 10, 0.8],
  [0, 220, 10, 0.9], // lip of the falls
  [0, 216, 12, 2.2], // foot of the falls
  [0, 212, 13, 2.6], // plunge pool
  [-4, 198, 12, 2.3],
  [3, 180, 11, 1],
  [-3, 160, 11, 0.9],
  [4, 140, 12, 0.9],
  [12, 115, 13, 0.9],
  [14, 90, 14, 0.8],
  [8, 65, 14, 0.9],
  [0, 40, 15, 2.2], // pool
  [-6, 15, 14, 0.9],
  [-3, -5, 13, 0.9], // bridge 2
  [4, -30, 14, 0.8],
  [12, -55, 16, 0.35], // ford
  [14, -80, 15, 0.8],
  [8, -100, 15, 2.3], // pool
  [4, -125, 13, 1.1], // stepping rocks
  [10, -150, 14, 0.9],
  [22, -175, 15, 0.8],
  [34, -195, 15, 0.8],
  [42, -215, 14, 0.9], // bridge 1
  [46, -240, 15, 0.9],
  [40, -265, 15, 0.8],
  [37, -280, 14, 2.6], // south mouth: deep water between sheer walls
  [34, -300, 14, 2.6],
];

/** Regions for cameras / tests: name, focus point (x, z), rough rectangle. */
export const REGIONS: { id: number; name: string; focus: { x: number; z: number }; rect: RectXZ }[] = [
  { id: 1, name: 'South meadow & village', focus: { x: -55, z: -225 }, rect: rectXZ(-110, -292, -5, -175) },
  { id: 2, name: 'River & banks', focus: { x: 10, z: -110 }, rect: rectXZ(-30, -300, 60, 300) },
  { id: 3, name: 'East pine terraces', focus: { x: -78, z: -90 }, rect: rectXZ(-115, -155, -40, -25) },
  { id: 4, name: 'West bamboo cliffs', focus: { x: 60, z: 35 }, rect: rectXZ(15, -35, 105, 100) },
  { id: 5, name: 'Heron Gate', focus: { x: 122, z: 112 }, rect: rectXZ(86, 60, 158, 148) },
  { id: 6, name: 'North gorge & waterfall', focus: { x: 0, z: 185 }, rect: rectXZ(-40, 145, 40, 224) },
  { id: 7, name: 'High plateau', focus: { x: -55, z: 246 }, rect: rectXZ(-110, 222, 20, 292) },
  { id: 8, name: 'Kurokawa Keep', focus: { x: 76, z: 253 }, rect: rectXZ(20, 218, 114, 294) },
];

/**
 * How the player gets along a route leg (the leg ENDING at the point):
 * walk (steps ≤ 0.4 m, slopes ≤ 35°), vault (one obstacle ≤ 1.25 m), jumpUp (one ledge ≤ 3.6 m: jump + grab),
 * slide (headroom ≥ 1.15 m instead of 1.9), bridge (water crossed on a 'bridge' deck), climb (JUMP onto a climbable face
 * and hold toward it — climbs start from the air: ≥ 1.2 m of level run-up and jump headroom in front of the face),
 * gap (a pit crossed by `gap` move: ≤ 4.5 run, ≤ 7 sprint, ≤ 8 wall run, ≤ 11 sprint + double jump),
 * hop (one jump onto the next standable top — a stepping stone — ≤ 4 m away and within 1.2 m of the take-off height).
 */
export type RouteMove = 'walk' | 'vault' | 'jumpUp' | 'slide' | 'bridge' | 'climb' | 'gap' | 'hop';
export type GapMove = 'run' | 'sprint' | 'wallRun' | 'sprintDouble';
export interface RoutePoint {
  x: number;
  z: number;
  move?: RouteMove;
  gap?: GapMove;
  /** A 'gap' whose far side is a climbable lip above the take-off: the plan is to jump onto it (climbs start from the air). */
  lipClimb?: boolean;
  note?: string;
}
const P = (x: number, z: number, move: RouteMove = 'walk', note?: string, gap?: GapMove): RoutePoint => ({ x, z, move, ...(note ? { note } : {}), ...(gap ? { gap } : {}) });

/** The critical path's road variant through the beats (criticalPath.ts), spawn → the Heron Gate courtyard. */
const CRITICAL_ROAD: RoutePoint[] = [
  P(74, -207, 'walk', 'spawn: the bamboo clearing'),
  P(74, -203),
  P(69.5, -196, 'walk', 'the grove path'),
  P(77, -188),
  P(70, -180),
  P(76.5, -172),
  P(71, -165, 'walk', 'the sakura camp'),
  P(67, -158),
  P(66, -150),
  P(64, -142, 'walk', 'camp exit (checkpoint)'),
  P(48, -131, 'walk', 'the descent by the river'),
  P(31, -118),
  P(27, -100),
  P(33, -84),
  P(42, -76, 'walk', 'before the shrine (checkpoint)'),
  P(50, -70, 'walk', 'the alley mouth'),
  P(62, -70, 'walk', 'the shrine alley (3 m between plain 5 m walls)'),
  P(70, -70, 'walk', 'the shrine yard'),
  P(80, -66),
  P(86, -58, 'walk', 'up the ramp to the bench'),
  P(88, -44),
  P(92, -30),
  P(95, -22, 'walk', 'the fork (checkpoint)'),
];
/**
 * Main route: the critical path's ROAD from the spawn into the Heron Gate courtyard, then on north through the gorge
 * and the plateau to the Kurokawa Keep courtyard (checked by `checkMainRoute`). Kept free of trees; painted as path.
 */
export const MAIN_ROUTE: RoutePoint[] = [
  ...CRITICAL_ROAD,
  P(108, 10, 'walk', 'the road'),
  P(118, 32),
  P(122, 40, 'walk', 'the bridge head (heavy samurai)'),
  P(122, 66, 'bridge', 'the moat bridge'),
  P(122, 72, 'walk', 'between the gate fights (checkpoint)'),
  P(122, 82, 'walk', 'under the gate arch; the gate pair'),
  P(122, 90, 'walk', 'Heron Gate (under the lintel)'),
  P(122, 104, 'walk', 'Heron Gate courtyard (shogun 1)'),
  // --- on to the north: back out of the gate, across the bench, drop off the cliff band, cross the river
  P(122, 90, 'walk', 'out through the Heron Gate'),
  P(122, 78),
  P(92, 80),
  P(78, 126, 'walk', 'north end of the bench'),
  P(58, 129, 'walk', 'drop 12 m off the cliff band (no fall damage)'),
  P(30, 138),
  P(23, 140, 'walk', 'bridge 3 abutment'),
  P(-14, 140, 'bridge', 'bridge 3'),
  // --- region 6: the gorge, east bank
  P(-16, 152, 'walk', 'gorge mouth (checkpoint)'),
  P(-16, 166),
  P(-16, 175, 'vault', 'boulder bar (1 m)'),
  P(-16, 179),
  { ...P(-16, 190, 'gap', 'side chasm: sprint jump, jump onto the climbable lip if short', 'sprint'), lipClimb: true },
  P(-17, 196),
  P(-17, 202, 'jumpUp', 'rock shelf (≈ 2.6 m)'),
  P(-17, 210, 'walk', 'drop to the plunge-pool bank'),
  P(-16, 225, 'climb', 'climb beside the falls (≈ 23 m, climbable)'),
  // --- region 7: the high plateau
  P(-20, 230, 'walk', 'top of the falls (checkpoint)'),
  P(-45, 240, 'walk', 'tall grass, plateau squad'),
  P(-68, 247, 'walk', 'shrine and torii'),
  P(-45, 257),
  P(-16, 254, 'walk', 'last chance (checkpoint)'),
  P(15, 254, 'bridge', 'bridge 4 over the upper river'),
  P(26, 253.5, 'walk', 'ramp up to the keep'),
  // --- region 8: Kurokawa Keep
  P(40, 253, 'walk', 'outside the gate (checkpoint)'),
  P(47.25, 253, 'walk', 'Kurokawa gate (under the lintel)'),
  P(64, 253, 'walk', 'Kurokawa courtyard (shogun 2)'),
];

/** The critical path's STEALTH variant: from the fork over the stepping stones, up the vine, along the wall into the barracks yard. */
export const STEALTH_ROUTE: RoutePoint[] = [
  ...CRITICAL_ROAD,
  P(116, 10),
  P(134, 30),
  P(143.4, 47.6, 'walk', 'the moat bank'),
  P(143.6, 51, 'hop', 'stone 1'),
  P(145.4, 53.4, 'hop', 'stone 2'),
  P(143.7, 55.8, 'hop', 'stone 3'),
  P(145.3, 58.2, 'hop', 'stone 4'),
  P(145.6, 61.5, 'hop', 'the north bank'),
  P(143.5, 74, 'walk', 'grass up to the south-west tower'),
  P(141, 82),
  P(141.2, 86.5, 'walk', 'the foot of the vine'),
  P(143.5, 86.5, 'climb', 'the vine up the sheer tower face (12 m)'),
  P(143.5, 90.5, 'walk', 'the tower walkway (round the roof)'),
  P(145.3, 90.5),
  P(145.3, 92.5, 'walk', 'down onto the west wall top'),
  P(143.5, 94.5, 'walk', 'the wall-walk'),
  P(143.5, 100, 'walk', 'above the barracks yard'),
  P(141.7, 104, 'walk', 'drop into the barracks yard'),
  P(141.7, 122),
  P(134, 122, 'walk', 'round the barracks into the courtyard'),
  P(126, 112, 'walk', 'behind the shogun'),
];

/** The rest of the valley's way in (exploration): the village, the pine terraces, bridge 2, the cliff band, the bench — joining the road. */
export const EXPLORE_ROUTE: RoutePoint[] = [
  P(-55, -268, 'walk', 'start'),
  P(-55, -252, 'vault', 'village vault wall (1 m)'),
  P(-55, -222),
  P(-55, -186, 'walk', 'north village gate (gap in the wall)'),
  P(-64, -166),
  P(-78, -150, 'walk', 'terrace shelf 1'),
  P(-78, -124, 'jumpUp', 'riser 2.0 m'),
  P(-78, -100, 'jumpUp', 'riser 2.5 m'),
  P(-78, -93),
  P(-78, -86, 'slide', 'fallen trunk: 1.2 m slide gap'),
  P(-78, -76, 'jumpUp', 'riser 2.0 m'),
  P(-78, -52, 'jumpUp', 'riser 2.5 m'),
  P(-78, -40, 'walk', 'shelf 5'),
  P(-60, -28),
  P(-36, -14),
  P(-19, -5, 'walk', 'bridge 2 abutment'),
  P(13, -5, 'bridge', 'bridge 2'),
  P(24, -5),
  P(45, -6),
  P(61, -8, 'walk', 'foot of the cliff band'),
  P(76, -8, 'climb', 'climb the cliff band (14 m, climbable)'),
  P(104, 8, 'walk', 'along the bench, round the east end of the gallery slot'),
  P(106, 32),
  P(118, 32, 'walk', 'joins the road'),
];

/** The optional wall-run gallery through the cliff band (checked by `checkMainRoute` as a declared feature). */
export const GALLERY_ROUTE: RoutePoint[] = [P(66, 20, 'walk', 'gallery mouth'), P(76, 20), P(86.5, 20, 'gap', 'pit: wall run', 'wallRun'), P(96, 20)];

/** x/z polyline of a route. */
export const routeLine = (r: RoutePoint[]): [number, number][] => r.map((p) => [p.x, p.z]);
const MAIN_LINE = routeLine(MAIN_ROUTE);
const ROUTE_LINES = [MAIN_LINE, routeLine(STEALTH_ROUTE), routeLine(EXPLORE_ROUTE)];

/** Flat spots (3 × 3 m pads) for the start and checkpoints: within 2.5 m of the main route (or the explore route). */
export const CHECKPOINTS: [number, number][] = [
  // the critical path: the camp exit, before the shrine, the fork, between the gate fights
  ...CRITICAL_PATH.filter((b) => b.checkpoint).map((b) => b.checkpoint!),
  // inside Heron Gate
  [124, 100],
  // the explore route: the village, the terraces, bridge 2, the cliff foot, the bench
  [-55, -262],
  [-78, -44],
  [22, -5],
  [80, -7],
  [107.5, 30],
  [-16, 152], // gorge mouth
  [-20, 230], // top of the falls
  [-16, 254], // last chance, before the upper bridge
  [40, 253], // outside the Kurokawa gate
];
const START: [number, number] = SPAWN.at;
/** Every checkpoint lies within this distance of the main route (activation radius 3 m). */
export const CHECKPOINT_ROUTE_RADIUS = 2.5;

/** Distance (x/z) from a point to a polyline. */
export function polyDist(poly: [number, number][], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[i + 1];
    const ex = bx - ax;
    const ez = bz - az;
    const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
}

/** Catmull-Rom densified river centreline with interpolated widths / depths. */
function riverLine(): { river: River; depths: number[] } {
  const P = RIVER_CTRL;
  const points: { x: number; y: number }[] = [];
  const widths: number[] = [];
  const depths: number[] = [];
  const sub = 4;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[Math.min(P.length - 1, i + 2)];
    for (let s = 0; s < sub; s++) {
      const t = s / sub;
      const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      points.push({ x: Math.round(cr(p0[0], p1[0], p2[0], p3[0]) * 100) / 100, y: Math.round(cr(p0[1], p1[1], p2[1], p3[1]) * 100) / 100 });
      widths.push(Math.round((p1[2] + (p2[2] - p1[2]) * t) * 100) / 100);
      depths.push(p1[3] + (p2[3] - p1[3]) * t);
    }
  }
  const last = P[P.length - 1];
  points.push({ x: last[0], y: last[1] });
  widths.push(last[2]);
  depths.push(last[3]);
  const surfaceY = points.map((p) => Math.round((FLOOR_Y(p.y) - 1) * 1000) / 1000);
  return { river: { points, widths, surfaceY, flow: 1.4 }, depths };
}

/** River centre x at z (from the control points, linear). */
const RIVER_X: Knots = RIVER_CTRL.map((c) => [c[1], c[0]] as [number, number]).reverse();
function riverX(z: number): number {
  return pw(RIVER_X, z);
}

// ---------------------------------------------------------------------------------------------- terrain
const BOUNDS = box3(-294, -40, -294, 294, 220, 294);
const TERRACES = {
  x0: -110,
  x1: -45,
  bounds: [-150, -126, -102, -78, -54, -30],
  heights: [3.5, 5.5, 8, 10, 12.5],
};
const VILLAGE = { rect: rectXZ(-96, -256, -14, -184), y: 1 };
const BENCH = { rect: rectXZ(72, -30, 178, 165), y: 20 };
const SLOT = { x0: 64, x1: 101, z0: 16, z1: 24, floor: 4.6, pit: [80, 84] as [number, number], pitY: 1 };
/** Wall-jump shafts in the cliff band: open to the river side, 3 m inner width, x = a point inside each. */
export const SHAFTS = [
  { x: 67, z0: 40, z1: 43 },
  { x: 67, z0: 70, z1: 73 },
];
const BRIDGES = [
  { z: -215, from: 29, to: 56, deckY: 1.25 },
  { z: -5, from: -17, to: 12, deckY: 4.55 },
  { z: 140, from: -13, to: 22, deckY: 8.95 },
  { z: 254, from: -13, to: 14, deckY: 38.3 },
];
/** Region 6 set pieces (east bank of the gorge, x < 0). */
const GORGE = {
  vault: rectXZ(-21, 169.6, -10, 170.4),
  pit: rectXZ(-26, 181.5, -9, 186.5),
  pitExit: rectXZ(-24, 186.6, -9.5, 188.4),
  shelf: rectXZ(-24, 198, -12, 205),
  shelfRise: 2.9,
  climb: rectXZ(-22, 213.5, -9.5, 221),
  /** Wall-run walls standing in the river (optional line over the water). */
  walls: [rectXZ(-0.4, 158, 0.4, 170), rectXZ(1.6, 174, 2.4, 186)],
};
/** fort.ts gallery: 4 m deep, roof slab g + 4.6 … g + 5.05. */
const GALLERY_DEPTH = 4;
const GALLERY_ROOF_TOP = 5.05;
/** North edge of Kurokawa's terrain pad (its towers end at z 286). */
const KEEP_NORTH_PAD = 288;
const KEEP: FortOpts = {
  id: 2,
  name: 'Kurokawa',
  centre: { x: 76, z: 253 },
  size: { x: 59, z: 59 },
  groundY: 42,
  wallHeight: 9,
  towers: { size: 7, extra: 5 },
  towerRoof: 'walkable',
  gate: { side: '-x', width: 5, height: 4.5 },
  wallWalks: ['+z', '-z'],
  gallery: '+x',
  // designed vine routes: the south-east tower's east (−x) face, guarded from the gatehouse roof; the north-west
  // tower's west (+x) face, a blind-side route at the back of the keep
  towerVines: [
    { corner: ['x0', 'z0'], side: '-x' },
    { corner: ['x1', 'z1'], side: '+x' },
  ],
  boss: { id: 901, groupId: 51, yaw: -Math.PI / 2 },
};
/** Stretches where deep water is a hazard (costs a pip): the gorge, the plunge pool and both river mouths. Elsewhere deep water is swum. */
export const RIVER_HAZARD = (_x: number, z: number): boolean => (z > 140 && z < 224) || Math.abs(z) > 262;
const HERON: FortOpts = {
  id: 1,
  name: 'Heron Gate',
  centre: { x: 122, z: 112 },
  size: { x: 48, z: 48 },
  groundY: 20,
  wallHeight: 8,
  towers: { size: 6, extra: 4 },
  gate: { side: '-z', width: 4.5, height: 4.2 },
  towerRoof: 'walkable',
  wallWalks: ['+x', '-x'],
  gallery: '+z',
  // the critical-path fort: SHEER walls; the one designed vine is the stepping-stone line's, up the south-west tower's
  // east face south of the wall (in full view of the gatehouse archer); a stair inside leads to the east wall-walk
  sheer: true,
  towerVines: [{ corner: ['x1', 'z0'], side: '-x', at: 86.5 }],
  boss: { id: 900, groupId: 50, yaw: Math.PI },
};

function composeTerrain(seed: number, hook?: LandformHook): { tc: TerrainComposer; river: River; depths: number[]; ctx: LandformCtx | null; moat: River } {
  const tc = new TerrainComposer(-300, -300, 2, 301, 301);
  const ns = seed * 1013 + 7;
  // --- base relief: flat floor, valley sides rising to ridges, side valleys, spurs, rim
  tc.fill((x, z) => {
    const axis = riverX(z) * 0.5;
    const eastSide = x < axis;
    let W = pw(FLOOR_W, z);
    let R = pw(RIDGE_H, z) + (eastSide ? -6 : 8);
    // side valleys (ridge notches + wider floor) and spurs (narrower floor)
    if (eastSide) {
      const sv = Math.exp(-(((z - 70) / 24) ** 2));
      R *= 1 - 0.6 * sv;
      W += 30 * sv;
      W -= 22 * Math.exp(-(((z - 115) / 18) ** 2)); // spur
      W += 18 * Math.exp(-(((z + 215) / 20) ** 2)); // village bay
    } else {
      const sv = Math.exp(-(((z + 150) / 22) ** 2));
      R *= 1 - 0.55 * sv;
      W += 26 * sv;
      W -= 20 * Math.exp(-(((z + 105) / 16) ** 2)); // spur
    }
    R *= 0.85 + 0.3 * ridged(x * 0.6, z, ns, 140);
    const run = pw(SIDE_RUN, z);
    const d = Math.abs(x - axis) - W;
    const floor = FLOOR_Y(z) + 0.35 * fbm(x, z, ns + 1, 22, 3);
    let h = floor;
    if (d > 0) {
      const u = d / run;
      const shape = u < 1 ? smoothstep(0, 1, u) ** 0.9 : 1 + (u - 1) * 0.35;
      h = floor + R * shape + 5 * fbm(x, z, ns + 2, 45, 4) * smoothstep(0, 12, d);
    }
    // rim: too steep to leave
    const rimX = Math.abs(x);
    h += 70 * smoothstep(262, 298, rimX);
    h += 75 * smoothstep(270, 298, z);
    h += 45 * smoothstep(278, 299, -z);
    return h;
  });

  // --- village pad and south meadow
  tc.pad(VILLAGE.rect, VILLAGE.y, 12);
  // --- east terraces: five shelves stepping up northward (hard edges between shelves; risers are boxes)
  const T = TERRACES;
  for (let k = 0; k < T.heights.length; k++) {
    const r = rectXZ(T.x0, T.bounds[k], T.x1, T.bounds[k + 1]);
    tc.pad(r, T.heights[k], { nz: k === 0 ? 16 : 0, pz: k === T.heights.length - 1 ? 22 : 0, px: 26, nx: 16 });
  }
  // --- west bench (cliff band to the east, ramp to the south) and the gallery slot cut into it
  tc.pad(BENCH.rect, BENCH.y, { nz: 46, pz: 26, px: 30, nx: 4 });
  tc.pad(rectXZ(SLOT.x0, SLOT.z0, SLOT.x1, SLOT.z1), SLOT.floor, { nx: 4 });
  tc.pad(rectXZ(SLOT.pit[0], SLOT.z0, SLOT.pit[1], SLOT.z1), SLOT.pitY, 0);
  for (const s of SHAFTS) tc.pad(rectXZ(60, s.z0, 68, s.z1), FLOOR_Y((s.z0 + s.z1) / 2) + 0.2, { nx: 4 });
  // --- fort pads (Heron Gate already sits on the bench; Kurokawa on a raised shelf of the plateau, ramp to the river)
  tc.pad(fortPadRect(HERON), HERON.groundY, 6);
  // north side: the pad stops 2 m behind the towers (z 288) with no blend, so the valley rim rises as a sheer terrain
  // wall right behind the keep (z 288 … 290) — the player cannot walk round the keep to the world's edge
  const keepPad = fortPadRect(KEEP, 4);
  tc.pad(rectXZ(keepPad.x0, keepPad.z0, keepPad.x1, KEEP_NORTH_PAD), KEEP.groundY, { nx: 20, px: 8, pz: 0, nz: 8 });
  // --- gorge: a chasm across the east bank (sprint jump, climbable north lip)
  tc.pad(GORGE.pit, FLOOR_Y(184) - 3, 0);
  // --- bridge abutments
  const { river, depths } = riverLine();
  for (const b of BRIDGES) {
    tc.pad(rectXZ(b.from - 7, b.z - 3, b.from + 1, b.z + 3), b.deckY + 0.02, 5);
    tc.pad(rectXZ(b.to - 1, b.z - 3, b.to + 7, b.z + 3), b.deckY + 0.02, 5);
  }
  // --- flat spots under the start and the checkpoints
  for (const [x, z] of [START, ...CHECKPOINTS]) tc.pad(rectXZ(x - 1.5, z - 1.5, x + 1.5, z + 1.5), Math.round(tc.sample(x, z) * 100) / 100, 3);
  // --- the terrain-variety pass (landforms.ts), after every pad and before the river is carved
  const ctx: LandformCtx | null = hook ? { rng: new Rng(seed * 104729 + 9), sites: valleySites(), river, bounds: BOUNDS } : null;
  if (hook?.shapeTerrain && ctx) hook.shapeTerrain(tc, ctx);
  // --- river; at both mouths the banks return to the sheer rim (the water leaves through a slot canyon)
  const before = tc.heights.slice();
  tc.carveRiver(river, { depths, bankReach: 14 });
  // keep only the deep middle of the channel (≥ 1.6 m of water) between sheer walls: no wading strip along the edge
  tc.apply((_x, z, h, i) => (Math.abs(z) > 266 && tc.riverDist[i] > (z > 0 ? 3 : 4.2) && before[i] > h ? before[i] : h));
  // --- the moat in front of Heron Gate (a still water body; the road crosses it on a bridge)
  const moat = carveMoat(tc, HERON.groundY);
  return { tc, river, depths, ctx, moat };
}

function paintTerrain(tc: TerrainComposer, river: River): void {
  const hwMax = Math.max(...river.widths) / 2;
  for (let i = 0; i < tc.heights.length; i++) {
    const c = i % tc.cols;
    const z = tc.vz((i - c) / tc.cols);
    const slope = tc.slopeAt(i);
    let p: number = PAINT.grass;
    if (slope > 35) p = PAINT.rock;
    else if (slope > 22) p = PAINT.earth;
    if (tc.riverDist[i] < hwMax + 2 && tc.heights[i] < FLOOR_Y(z) + 0.2) p = PAINT.shore;
    tc.paint[i] = p;
  }
  // the main route as path: only vertices near each route leg
  for (const line of ROUTE_LINES)
  for (let k = 0; k < line.length - 1; k++) {
    const [ax, az] = line[k];
    const [bx, bz] = line[k + 1];
    const leg: [number, number][] = [line[k], line[k + 1]];
    tc.forEachIn(rectXZ(Math.min(ax, bx) - 2, Math.min(az, bz) - 2, Math.max(ax, bx) + 2, Math.max(az, bz) + 2), (i, x, z) => {
      if (polyDist(leg, x, z) < 1.8 && tc.slopeAt(i) < 35) tc.paint[i] = PAINT.path;
    });
  }
  for (const rect of [VILLAGE.rect, fortPadRect(HERON, 2), fortPadRect(KEEP, 2)]) tc.forEachIn(rect, (i) => (tc.paint[i] = PAINT.earth));
}

// ---------------------------------------------------------------------------------------------- build
export interface ValleyOptions {
  /** The terrain-variety pass (src/world/landforms.ts). Default: none — today's valley, bit for bit. */
  landforms?: LandformHook;
}
/** Solids each level's landform hook placed (for `landformsRespectSites`). */
export const HOOK_SOLIDS = new WeakMap<Level, number[]>();

export function buildRiverValley(seed = 1, opts: ValleyOptions = {}): Level {
  const hook = opts.landforms;
  const { tc, river, ctx, moat } = composeTerrain(seed, hook);
  paintTerrain(tc, river);
  const b = new LevelBuilder(VALLEY_NAME, tc.toData());
  b.river(river);
  b.river(moat);
  const rng = new Rng(seed * 7919 + 17);

  deepPools(b, river, BOUNDS);
  village(b);
  riverCrossings(b, river);
  terraces(b);
  westCliffs(b);
  const heron = fort(b, HERON);
  heronGateSurroundings(b, heron.gateOutside);
  gorge(b, river);
  plateau(b);
  const keep = fort(b, KEEP);
  keepSurroundings(b, keep);
  // --- the critical path: its set pieces, then its squads (actor ids from CRITICAL_ID0, classes from the data)
  criticalPieces(b);
  b.nextNinjaId(CRITICAL_ID0);
  criticalSquads(b);
  b.playerStart(START[0], START[1], SPAWN.yaw);
  for (const [x, z] of CHECKPOINTS) b.checkpoint(x, z);
  forests(b, tc, river, rng);
  // --- the landform pass places its rocks now: every structure and trunk is in place, no zones yet
  const hookSolids: number[] = [];
  if (hook?.placeRocks && ctx) {
    const n0 = b.solids.length;
    hook.placeRocks(b, ctx);
    for (const sd of b.solids.slice(n0)) hookSolids.push(sd.id);
  }
  thickets(b, tc, river);
  assignClasses(b);
  watchGuardedVines(b);


  b.zone('killVolume', box3(-320, -90, -320, 320, -30, 320), 'below-world');
  const backdrop: Backdrop = {
    paper: '#f2eee4',
    ink: '#151515',
    wash: '#5d7b9b',
    accent: '#f08a4b',
    sunDir: { x: 0.12, y: 0.34, z: 0.93 },
    fog: 0.004,
    seed,
  };
  const level = b.build(BOUNDS, backdrop);
  GROVES.set(level, GROVES_OF.get(b) ?? []);
  if (hook) HOOK_SOLIDS.set(level, hookSolids);
  return level;
}

let sitesMemo: Site[] | null = null;
/**
 * The valley's keep-out sites for the landform pass (also published as sites.ts `SITES`): every pad, the main-route
 * corridor (± 4 m), patrol lanes (± 2 m), spawn posts (3 m), vine feet (3 m), rooftop access (crates, houses) and river
 * crossings. Seed-independent: spawns, vines, crates and bridges are read from a reference build without a hook.
 */
export function valleySites(): Site[] {
  if (sitesMemo) return sitesMemo;
  const sites: Site[] = [];
  const pad = (name: string, rect: RectXZ, margin = 2) => sites.push({ kind: 'pad', name, rect, margin });
  pad('village', VILLAGE.rect);
  pad('terraces', rectXZ(TERRACES.x0, TERRACES.bounds[0], TERRACES.x1, TERRACES.bounds[TERRACES.bounds.length - 1]));
  pad('bench', BENCH.rect);
  pad('gallery slot', rectXZ(SLOT.x0, SLOT.z0, SLOT.x1, SLOT.z1));
  for (const sh of SHAFTS) pad('shaft', rectXZ(60, sh.z0, 68, sh.z1));
  pad('Heron Gate', fortPadRect(HERON));
  pad('Kurokawa Keep', fortPadRect(KEEP, 4));
  pad('gorge pit', GORGE.pit);
  pad('gorge shelf', GORGE.shelf);
  pad('falls climb', GORGE.climb);
  for (const br of BRIDGES) {
    pad('abutment', rectXZ(br.from - 7, br.z - 3, br.from + 1, br.z + 3));
    pad('abutment', rectXZ(br.to - 1, br.z - 3, br.to + 7, br.z + 3));
    sites.push({ kind: 'crossing', name: `bridge at z ${br.z}`, rect: rectXZ(br.from, br.z - 3, br.to, br.z + 3), margin: 3 });
  }
  pad('start', rectXZ(START[0] - 1.5, START[1] - 1.5, START[0] + 1.5, START[1] + 1.5), 1);
  for (const [x, z] of CHECKPOINTS) pad('checkpoint', rectXZ(x - 1.5, z - 1.5, x + 1.5, z + 1.5), 1);
  sites.push({ kind: 'route', name: 'main route', line: routeLine(MAIN_ROUTE), margin: 4 });
  sites.push({ kind: 'route', name: 'stealth route', line: routeLine(STEALTH_ROUTE), margin: 4 });
  sites.push({ kind: 'route', name: 'explore route', line: routeLine(EXPLORE_ROUTE), margin: 4 });
  // the critical path's set pieces: the spawn and camp clearings, the shrine alley and yard, the moat, the view
  // corridor from the fork to Heron Gate (terrain there may not rise into the sight line)
  pad('spawn clearing', rectXZ(SPAWN.at[0] - 4, SPAWN.at[1] - 4, SPAWN.at[0] + 4, SPAWN.at[1] + 4));
  pad('sakura camp', rectXZ(CAMP.centre[0] - CAMP.r, CAMP.centre[1] - CAMP.r, CAMP.centre[0] + CAMP.r, CAMP.centre[1] + CAMP.r));
  pad('shrine alley', rectXZ(ALLEY.x0, ALLEY.zSouth - ALLEY.wallT, ALLEY.yard.x1, ALLEY.zNorth + ALLEY.wallT));
  pad('shrine yard', rectXZ(ALLEY.yard.x0, ALLEY.yard.z0, ALLEY.yard.x1, ALLEY.yard.z1));
  sites.push({ kind: 'crossing', name: 'the moat', rect: rectXZ(MOAT.x0 - 3, MOAT.z - MOAT.width / 2 - 4, MOAT.x1 + 3, MOAT.z + MOAT.width / 2 + 4), margin: 1 });
  sites.push({ kind: 'view', name: 'the fork → Heron Gate', line: [FORK, [HERON.centre.x, HERON.centre.z - HERON.size.z / 2]], margin: 10 });
  sites.push({ kind: 'route', name: 'gallery', line: routeLine(GALLERY_ROUTE), margin: 4 });
  const ref = buildRiverValley(1);
  for (const e of ref.spawns.enemies) {
    sites.push({ kind: 'post', name: `${e.kind} ${e.id}`, line: [[e.pos.x, e.pos.z]], margin: 3 });
    if (e.patrol && e.patrol.length > 1) sites.push({ kind: 'lane', name: `patrol of ${e.id}`, line: [...e.patrol, e.patrol[0]].map((p) => [p.x, p.z] as [number, number]), margin: 2 });
  }
  for (const sd of ref.solids) {
    const r = rectXZ(sd.box.min.x, sd.box.min.z, sd.box.max.x, sd.box.max.z);
    if (sd.tag === 'vine') sites.push({ kind: 'vine', name: `vine ${sd.id}`, rect: r, margin: 3 });
    else if (sd.tag === 'crate' || sd.tag === 'house') sites.push({ kind: 'roof-access', name: `${sd.tag} ${sd.id}`, rect: r, margin: 2 });
  }
  // fords and stepping rocks across the river
  for (const z of [-125, -55]) sites.push({ kind: 'crossing', name: `ford at z ${z}`, line: [[riverX(z) - 14, z], [riverX(z) + 14, z]], margin: 4 });
  SITES.length = 0;
  SITES.push(...sites);
  sitesMemo = sites;
  return sites;
}

/** 'deepWater' hazard volumes following the local water surface (see water.ts `deepWaterBoxes`). */
function deepPools(b: LevelBuilder, river: River, bounds: Box3): void {
  for (const box of deepWaterBoxes(river, b.hf, bounds, RIVER_HAZARD)) b.zone('deepWater', box, (box.min.z + box.max.z) / 2 > 200 && (box.min.z + box.max.z) / 2 < 224 ? 'plunge-pool' : 'rapids');
}

// ---------------------------------------------------------------------------------------------- region 1
/** Name of the valley level (the validator applies the valley's declared layouts — roof rows — to it). */
export const VALLEY_NAME = 'Kurokawa River Valley';
/**
 * The village roof chains, south to north (house groups, see `village`): leaps both ways between single-storey roofs,
 * breezeway → storehouse by a ledge grab and back by a drop, storehouse → next roof by a drop-leap only.
 */
export const ROOF_ROWS: RoofRow[] = [
  { name: 'west row', groups: [1000, 1002, 1004, 1006, 1008], links: ['both', 'both', 'forward', 'both'] },
  { name: 'east row', groups: [1001, 1003, 1005, 1007, 1009], links: ['both', 'both', 'forward', 'both'] },
];

function village(b: LevelBuilder): void {
  const y = VILLAGE.y;
  // Two rows of houses facing a 24 m street (x −66 … −42), verandas over the street (shadow). Rooftop playground:
  //  - each row is a roof chain: 4 m gaps between the flush gable ends (a leap), eaves 3.5 m above the ground there —
  //    the gable ends are flush with the wall (an overhang's underside stops the hang: measured with the real player);
  //  - the middle house of each row is a 6 m storehouse (roof 7.5 m): reached from its south neighbour, whose roof
  //    runs on as a covered breezeway to the storehouse wall (eave 3 m above it = ledge grab), and left by a 3 m drop
  //    and a leap to the north neighbour;
  //  - crates against the end walls of each row are hop-up steps (crate 1.2 → flush edge 2.3 above it).
  let g = 1000;
  for (let i = 0; i < 5; i++) {
    const z = -243 + i * 11;
    const tall = i === 2 ? { wallH: 6 } : {};
    const bw = i === 1 ? { breezeway: { side: '+z' as const, to: -243 + 2 * 11 - 3.5 } } : {};
    const flush: ('+z' | '-z')[] = ['+z', '-z'];
    house(b, { cx: -71, cz: z, w: 8, d: 7, floorY: y, veranda: '+x', flush, group: g++, ...tall, ...bw });
    house(b, { cx: -37.5, cz: z, w: 8, d: 7, floorY: y, veranda: '-x', flush, group: g++, ...tall, ...bw });
  }
  // crates to reach the roofs (crate 1.2 → roof 3.5 = ledge grab)
  crate(b, -69, -247.1);
  crate(b, -69, -194.9);
  crate(b, -36.5, -247.1);
  crate(b, -36.5, -194.9);
  // a larger farmhouse and a storehouse on the meadow
  house(b, { cx: -86, cz: -270, w: 10, d: 7, flush: ['+z', '-z'], group: g++ });
  house(b, { cx: -20, cz: -196, w: 6, d: 6, floorY: y, flush: ['+z', '-z'], group: g++ });
  // vault walls: across the south entrance and the north edge (gap for the street)
  lowWall(b, rectXZ(-64, -252.5, -46, -251.7), 1);
  lowWall(b, rectXZ(-95, -185.5, -66, -184.7), 1.1);
  lowWall(b, rectXZ(-42, -185.5, -15, -184.7), 1.1);
  // decor: torii at the south entrance, lanterns along the street, banners, fences, blossoms
  b.decorAt('torii', -55, -257, { yaw: 0, scale: 1 });
  for (let i = 0; i < 5; i++) {
    b.decorAt('lantern', -64.6, -241 + i * 11, { yaw: Math.PI / 2 });
    b.decorAt('lantern', -43.6, -236 + i * 11, { yaw: -Math.PI / 2 });
  }
  b.decorAt('stoneLantern', -60, -256, {});
  b.decorAt('stoneLantern', -50, -256, {});
  b.decorAt('banner', -66, -190, { yaw: 0.2 });
  b.decorAt('banner', -42, -190, { yaw: -0.2 });
  for (let i = 0; i < 6; i++) b.decorAt('fence', -100 + i * 4.4, -262, { yaw: Math.PI / 2 });
  for (let i = 0; i < 4; i++) b.decorAt('fence', -30 + i * 4.4, -262, { yaw: Math.PI / 2 });
  // meadow grass (stealth) — around the stationary guard at the north edge and on the meadow
  b.grass(rectXZ(-63, -178, -47, -168), 1.2, 'meadow');
  b.grass(rectXZ(-36, -282, -18, -266), 1.2, 'meadow');
  b.grass(rectXZ(-100, -246, -78, -230), 1.2, 'meadow');
  // group 1: two patrols round the street (passing under the west-row eaves = perches) + a post at the north gate
  b.squad(1, [
    { x: -62, z: -243, yaw: 0, patrol: [[-62, -243], [-62, -199], [-44.6, -199], [-44.6, -243]] },
    { x: -44.6, z: -199, yaw: Math.PI, patrol: [[-44.6, -199], [-44.6, -243], [-62, -243], [-62, -199]] },
    { x: -55, z: -180, yaw: Math.PI },
  ]);
}

// ---------------------------------------------------------------------------------------------- region 2
function riverCrossings(b: LevelBuilder, river: River): void {
  for (const [i, br] of BRIDGES.entries()) bridge(b, { axis: 'x', from: br.from, to: br.to, at: br.z, deckY: br.deckY, group: 2000 + i });
  // stepping rocks across the river at z −125 (gaps ≤ 1.3 m, tops 0.4 m above the water)
  const sY = FLOOR_Y(-125) - 1;
  for (let i = 0; i < 9; i++) {
    const x = -6 + i * 2.7;
    const z = -125 + (i % 2 ? 0.7 : -0.7);
    b.grounded(rectXZ(x - 0.75, z - 0.75, x + 0.75, z + 0.75), sY + 0.4, 'rock', { tag: 'rock' }, 0.5);
  }
  // reeds, boats, mist along the river
  b.decorAt('boat', 45, -230, { yaw: 0.3, y: FLOOR_Y(-230) - 1 });
  b.decorAt('boat', -3, 30, { yaw: -0.2, y: FLOOR_Y(30) - 1 });
  const step = Math.floor(river.points.length / 10);
  for (let i = 2; i < river.points.length - 2; i += step) {
    const p = river.points[i];
    b.decorAt('mist', p.x, p.y, { scale: 1.4, y: river.surfaceY[i] + 1, yaw: (i * 0.37) % Math.PI });
  }
}

// ---------------------------------------------------------------------------------------------- region 3
function terraces(b: LevelBuilder): void {
  const T = TERRACES;
  // riser boxes: top flush with the upper shelf, south face on the lower shelf
  for (let k = 1; k < T.heights.length; k++) {
    const zb = T.bounds[k];
    b.grounded(rectXZ(T.x0, zb - 2.4, T.x1, zb + 0.2), T.heights[k], 'earth', { tag: 'terrace', climbable: true });
  }
  // fallen trunk on shelf 3 (y 8): 1.2 m slide gap under it, resting on two boulders
  const sy = T.heights[2];
  b.grounded(rectXZ(-86, -91, -84, -88), sy + 1.8, 'rock', { tag: 'rock' });
  b.grounded(rectXZ(-70, -91, -68, -88), sy + 1.8, 'rock', { tag: 'rock' });
  b.solid(box3(-84, sy + 1.2, -90, -70, sy + 1.8, -89.2), 'wood', { tag: 'log' });
  // vaultable rocks on shelf 4
  b.grounded(rectXZ(-96, -70, -93, -67), T.heights[3] + 1.1, 'rock', { tag: 'rock' });
  b.grounded(rectXZ(-62, -66, -59, -63), T.heights[3] + 1.1, 'rock', { tag: 'rock' });
  // grass behind the stationary guard on shelf 2 (he faces west, so the grass is to his east)
  b.grass(rectXZ(-72, -121, -54, -111), 1.2, 'terrace');
  b.grass(rectXZ(-104, -76, -88, -60), 1.2, 'terrace');
  // group 2 on shelf 2 (y 5.5): a patrol hugging the riser (the shelf above is a 2.5 m perch), one more patrol, a post
  b.squad(2, [
    { x: -100, z: -105.6, yaw: Math.PI / 2, patrol: [[-100, -105.6], [-56, -105.6]] },
    { x: -96, z: -114, yaw: Math.PI / 2, patrol: [[-96, -114], [-76, -114], [-76, -120], [-96, -120]] },
    { x: -52, z: -116, yaw: Math.PI / 2 },
  ]);
  b.decorAt('stoneLantern', -48, -104, {});
  b.decorAt('stoneLantern', -48, -56, {});
  b.decorAt('pagoda', -150, -60, { scale: 1, yaw: 0.4 });
}

// ---------------------------------------------------------------------------------------------- region 4
function westCliffs(b: LevelBuilder): void {
  const top = BENCH.y;
  const back = 74;
  const rng = new Rng(4242);
  // cliff band: contiguous segments from z −30 to 165, east face jittered, cut by the gallery slot and two shafts
  const cuts: [number, number][] = [[SLOT.z0 - 2.4, SLOT.z1 + 2.4], ...SHAFTS.map((s) => [s.z0, s.z1] as [number, number])];
  const flank = (z0: number, z1: number) => SHAFTS.some((s) => Math.abs(z1 - s.z0) < 0.01 || Math.abs(z0 - s.z1) < 0.01);
  const faces: { z0: number; z1: number; face: number; climb: boolean }[] = [];
  let z = -30;
  while (z < 165) {
    let z1 = Math.min(165, z + rng.range(9, 15));
    for (const [c0, c1] of cuts) {
      if (z < c0 && z1 > c0) z1 = c0;
      if (z >= c0 && z < c1) {
        z = c1;
        z1 = Math.min(165, z + rng.range(9, 15));
        for (const [d0] of cuts) if (z < d0 && z1 > d0) z1 = d0;
      }
    }
    if (z1 - z < 0.5) {
      z = z1;
      continue;
    }
    const face = 64.5 + rng.range(-1.5, 1.5);
    const climb = !flank(z, z1);
    faces.push({ z0: z, z1, face, climb });
    z = z1;
  }
  // vines on the two longest non-climbable shaft flanks: a FLUSH 0.4 m single strand in the middle of the rock face (the
  // segment is partitioned so the vine is the face there — nothing projects, the climb ends at the band's top)
  const vined = new Set([...faces.filter((f) => !f.climb)].sort((a, c) => c.z1 - c.z0 - (a.z1 - a.z0) || a.z0 - c.z0).slice(0, 2));
  for (const f of faces) {
    const r = rectXZ(f.face, f.z0, back, f.z1);
    const zc = (f.z0 + f.z1) / 2;
    if (vined.has(f)) vinedBlock(b, r, top, 'rock', { tag: 'cliff', climbable: false }, [{ side: '-x', a0: zc - VINE_WIDTH / 2, a1: zc + VINE_WIDTH / 2 }]);
    else b.grounded(r, top, 'rock', { tag: 'cliff', climbable: f.climb });
  }
  // shafts: closed at the back (3 m inner width between the flanking, non-climbable segments)
  for (const s of SHAFTS) b.grounded(rectXZ(68, s.z0, back, s.z1), top, 'rock', { tag: 'cliff' });
  // gallery slot: two tall non-climbable rock walls (wall-run along them over the pit), pit exit, climbable end wall
  b.grounded(rectXZ(64, SLOT.z0 - 2.4, SLOT.x1 + 0.4, SLOT.z0), top, 'rock', { tag: 'cliff' });
  b.grounded(rectXZ(64, SLOT.z1, SLOT.x1 + 0.4, SLOT.z1 + 2.4), top, 'rock', { tag: 'cliff' });
  // the pit exit: a sheer 3.6 m rock step (a ledge grab from a jump) with ONE flush vine strand on its pit face as the
  // climb — it ends in a mantle onto the step's top
  const pitMid = (SLOT.z0 + SLOT.z1) / 2;
  vinedBlock(b, rectXZ(SLOT.pit[1] - 0.4, SLOT.z0, SLOT.pit[1] + 1.4, SLOT.z1), SLOT.floor, 'rock', { tag: 'ledge', climbable: false }, [{ side: '-x', a0: pitMid - VINE_WIDTH / 2, a1: pitMid + VINE_WIDTH / 2 }]);
  b.grounded(rectXZ(SLOT.x1 - 2, SLOT.z0, SLOT.x1 + 0.4, SLOT.z1), top, 'rock', { tag: 'cliff', climbable: true });
  // perch ledge on the band above the group-3 patrol
  const pf = faces.find((f) => f.climb && f.z0 <= 52 && f.z1 >= 58) ?? faces.find((f) => f.climb && f.z0 > 45)!;
  const pz = (Math.max(pf.z0, 48) + Math.min(pf.z1, 62)) / 2;
  const floorY = b.th(pf.face - 3, pz);
  b.solid(box3(pf.face - 1.6, floorY + 4, pz - 2, pf.face + 0.5, floorY + 4.4, pz + 2), 'rock', { tag: 'ledge' });
  // grass behind the post that watches the slot mouth (he faces east; grass to his west)
  b.grass(rectXZ(42, 6, 54, 14), 1.2, 'bank');
  b.grass(rectXZ(26, 44, 36, 58), 1.2, 'bank');
  // group 3: patrol under the ledge, a loop on the bank, two posts
  const px = pf.face - 2.2;
  b.squad(3, [
    { x: px, z: pz - 6, yaw: 0, patrol: [[px, pz - 6], [px, pz + 6]] },
    { x: 38, z: 30, yaw: 0, patrol: [[38, 30], [50, 30], [50, 62], [38, 62]] },
    { x: 40, z: 10, yaw: -Math.PI / 2 },
    { x: 46, z: 46, yaw: Math.PI },
  ]);
}

// ---------------------------------------------------------------------------------------------- region 5
/**
 * The shogun's ambush perch: a 1 m beam at gallery-roof height (≈ 5 m over his feet) running from the roofed gallery
 * BEHIND his post to `endGap` m short of it, with one pillar under it. The player climbs the outer wall, drops onto the
 * gallery roof and walks the beam; from its end the plunge line to him clears the beam (head line ≥ 0.5 m from the
 * edge while the player stands within ≈ 0.6 m of it). Returns the standing spot (feet) 0.3 m back from the beam's end.
 */
export function ambushBeam(b: LevelBuilder, fortId: number, post: { x: number; z: number }, from: number, axis: 'x' | 'z', dir: 1 | -1, topY: number, endGap = 1.5): { x: number; y: number; z: number } {
  const end = (axis === 'x' ? post.x : post.z) + dir * endGap;
  const lo = Math.min(end, from);
  const hi = Math.max(end, from);
  const across = axis === 'x' ? post.z : post.x;
  const box = axis === 'x' ? box3(lo, topY - 0.25, across - 0.5, hi, topY, across + 0.5) : box3(across - 0.5, topY - 0.25, lo, across + 0.5, topY, hi);
  b.solid(box, 'wood', { tag: 'beam', group: fortId });
  const pz = end + dir * 3;
  const pr = axis === 'x' ? rectXZ(pz - 0.3, across - 0.3, pz + 0.3, across + 0.3) : rectXZ(across - 0.3, pz - 0.3, across + 0.3, pz + 0.3);
  b.grounded(pr, topY - 0.25, 'wood', { tag: 'pillar', group: fortId, shape: 'cylinder' }, 0.6);
  const stand = end + dir * 0.3;
  return axis === 'x' ? { x: stand, y: topY + 0.02, z: across } : { x: across, y: topY + 0.02, z: stand };
}

/**
 * The fort vines an archer guards (each climb is seen and shot along ≥ 90 % of its length — checked with the real
 * climbing body and arrow paths in src/poc/world/vines.test.ts): fort, archer, the vine's centre (x, z). Every other
 * fort vine is a BLIND-SIDE route (unguarded by design for now; v3a decides the final set).
 */
/** The critical-path squads take actor ids from 200 (the rest of the valley keeps 100–122). */
export const CRITICAL_ID0 = 200;
/** The gatehouse archer of the gate pair (criticalPath beat 6, group 13). */
export const GATEHOUSE_ARCHER = CRITICAL_ID0 + CRITICAL_PATH.slice(0, 6).reduce((a, b) => a + b.squads.reduce((c, q) => c + q.members.length, 0), 0) + 3 + 2;
export const GUARDED_VINES: { fortId: number; archerId: number; at: { x: number; z: number } }[] = [
  { fortId: 1, archerId: GATEHOUSE_ARCHER, at: { x: 143.08, z: 86.5 } }, // south-west tower, east face: the stepping-stone line
  { fortId: 2, archerId: 118, at: { x: 43.08, z: 223.5 } }, // south-east tower, east face (seen from the gatehouse roof)
];
/** The declared BLIND-SIDE fort vines (unguarded by design): fort, the vine's centre (x, z). */
export const BLIND_VINES: { fortId: number; at: { x: number; z: number } }[] = [
  { fortId: 2, at: { x: 108.92, z: 282.5 } }, // north-west tower, west face: the back of the keep (squad 7's stealth route)
];

/**
 * Archers watch the vines they guard (EnemySpawn.watch): the foot of the strand, a point 4 m out along its approach and
 * its mid-height point — so an unaware archer picks a climber up on the approach, before the climb.
 */
function watchGuardedVines(b: LevelBuilder): void {
  for (const gv of GUARDED_VINES) {
    const a = b.enemies.find((e) => e.id === gv.archerId);
    const v = b.solids.find((s) => s.material === 'vine' && Math.hypot((s.box.min.x + s.box.max.x) / 2 - gv.at.x, (s.box.min.z + s.box.max.z) / 2 - gv.at.z) < 0.5);
    if (!a || !v) continue;
    const thinX = v.box.max.x - v.box.min.x <= v.box.max.z - v.box.min.z;
    const mx = (v.box.min.x + v.box.max.x) / 2;
    const mz = (v.box.min.z + v.box.max.z) / 2;
    // the free face: the side with no other solid right behind it
    const probe = (x: number, z: number) => b.query(box3(x - 0.01, v.box.max.y - 1.01, z - 0.01, x + 0.01, v.box.max.y - 0.99, z + 0.01)).some((o) => o.id !== v.id);
    const n = thinX ? (probe(v.box.min.x - 0.05, mz) ? { x: 1, z: 0 } : { x: -1, z: 0 }) : probe(mx, v.box.min.z - 0.05) ? { x: 0, z: 1 } : { x: 0, z: -1 };
    const face = { x: n.x > 0 ? v.box.max.x : n.x < 0 ? v.box.min.x : mx, z: n.z > 0 ? v.box.max.z : n.z < 0 ? v.box.min.z : mz };
    const pt = (out: number, h: number) => {
      const x = Math.round((face.x + n.x * out) * 1000) / 1000;
      const z = Math.round((face.z + n.z * out) * 1000) / 1000;
      return { x, y: Math.round((b.th(x, z) + h) * 1000) / 1000, z };
    };
    const foot = pt(0.6, 1);
    const mid = { ...pt(0.4, 0), y: Math.round(((b.th(foot.x, foot.z) + v.box.max.y) / 2) * 1000) / 1000 };
    a.watch = [...(a.watch ?? []), foot, pt(4, 1), mid];
  }
}

/** Where the player stands to plunge on each fort's shogun (filled by buildRiverValley; read by the level-health tests). */
export const AMBUSH_PERCHES: Record<number, { x: number; y: number; z: number }> = {};

function heronGateSurroundings(b: LevelBuilder, gate: { x: number; z: number }): void {
  // ambush perch: a beam from the north gallery roof (behind him — he faces the gate in the south) to just behind his post
  AMBUSH_PERCHES[HERON.id] = ambushBeam(b, HERON.id, HERON.centre, HERON.centre.z + HERON.size.z / 2 - 1.5 - GALLERY_DEPTH, 'z', 1, HERON.groundY + GALLERY_ROOF_TOP);
  // the gate's guards are the critical path's (criticalPath.ts beat 6: the bridge heavy + 2 blades, the gate pair + the
  // gatehouse archer) — placed with the other critical squads
  b.decorAt('banner', gate.x - 3.2, gate.z - 0.8, { yaw: Math.PI });
  b.decorAt('banner', gate.x + 3.2, gate.z - 0.8, { yaw: Math.PI });
  b.decorAt('stoneLantern', gate.x - 7, gate.z - 6, {});
  b.decorAt('stoneLantern', gate.x + 7, gate.z - 6, {});
  // a stone stair inside, along the east wall, up to the east wall-walk (the fort's way up from its own courtyard)
  const walkY = HERON.groundY + HERON.wallHeight - 1.1;
  const sx0 = HERON.centre.x - HERON.size.x / 2 + 1.5 + 2;
  for (let i = 0; i < 17; i++) {
    const top = HERON.groundY + Math.min(walkY - HERON.groundY, (i + 1) * 0.4);
    const z0 = 112 + i * 0.55;
    b.grounded(rectXZ(sx0, z0, sx0 + 1.6, z0 + 0.55), top, 'stone', { tag: 'stair', group: HERON.id });
  }
  // courtyard: lanterns and blossoms in the corners
  for (const [dx, dz] of [
    [-16, -16],
    [16, -16],
  ])
    b.decorAt('stoneLantern', HERON.centre.x + dx, HERON.centre.z + dz, {});
}

// ---------------------------------------------------------------------------------------------- region 6
function gorge(b: LevelBuilder, river: River): void {
  const G = GORGE;
  // boulder bar to vault, the chasm's climbable north lip, the rock shelf (a perch over the pool-bank patrol)
  b.grounded(G.vault, b.th(-16, 170) + 1, 'rock', { tag: 'rock' });
  b.grounded(G.pitExit, b.th(-16, 188.9), 'rock', { tag: 'ledge', climbable: true });
  b.grounded(G.shelf, FLOOR_Y((G.shelf.z0 + G.shelf.z1) / 2) + G.shelfRise, 'rock', { tag: 'ledge', climbable: true });
  // the climb beside the falls: one climbable face from the pool bank to the plateau
  const top = b.terrainRange(rectXZ(G.climb.x0, G.climb.z1, G.climb.x1, G.climb.z1 + 1)).max;
  b.grounded(G.climb, top, 'rock', { tag: 'cliff', climbable: true });
  // wall-run walls standing in the river (optional fast line over the rapids)
  for (const w of G.walls) {
    const sY = Math.max(...[w.z0, w.z1].map((z) => FLOOR_Y(z) - 1));
    b.grounded(w, sY + 2.6, 'rock', { tag: 'wall' });
  }
  b.grass(rectXZ(-23, 194.5, -13, 197.5), 1.2, 'gorge');
  b.grass(rectXZ(-24, 155, -14, 163), 1.2, 'gorge');
  // group 6: a patrol on the pool bank under the shelf, one between the boulders and the chasm, a post below the shelf
  b.squad(6, [
    { x: -15, z: 199, yaw: Math.PI }, // the squad's archer: on the rock shelf, over the chasm path and the pool bank
    { x: -20, z: 177, yaw: -Math.PI / 2, patrol: [[-20, 177], [-11, 177]] },
    { x: -13, z: 193.5, yaw: Math.PI },
  ]);
  b.decorAt('mist', 0, 214, { scale: 1.6, y: FLOOR_Y(214) + 2, yaw: 0 });
  b.decorAt('mist', 2, 196, { scale: 1.2, y: FLOOR_Y(196) + 1, yaw: 1.2 });
  b.decorAt('stoneLantern', -20, 150, {});
  void river;
}

// ---------------------------------------------------------------------------------------------- region 7
function plateau(b: LevelBuilder): void {
  // shrine with a veranda (shadow), torii on the ridge path, lanterns and banners: the landmark seen from the falls
  house(b, { cx: -82, cz: 262, w: 7, d: 6, veranda: '-z', flush: ['+x', '-x'], group: 1100 });
  b.decorAt('torii', -70, 252, { yaw: 0, scale: 1.2 });
  b.decorAt('stoneLantern', -74, 256, {});
  b.decorAt('stoneLantern', -66, 256, {});
  b.decorAt('banner', -86, 256, { yaw: 0.3 });
  b.decorAt('pagoda', -120, 285, { yaw: 0.6, scale: 1.1 });
  // tall grass across the ridge path (the plateau squad walks through it)
  b.grass(rectXZ(-62, 236, -36, 252), 1.2, 'plateau');
  b.grass(rectXZ(-34, 258, -22, 266), 1.2, 'plateau');
  // group 5: two crossing patrols in the grass, a shrine guard, a patrol on the far side of the path
  b.squad(5, [
    { x: -60, z: 238, yaw: 0.8, patrol: [[-60, 238], [-40, 250]] },
    { x: -36.5, z: 238, yaw: 0, patrol: [[-36.5, 238], [-36.5, 251]] }, // east-edge lane: never meets 117's diagonal
    { x: -72, z: 249, yaw: Math.PI },
    { x: -48, z: 262, yaw: Math.PI / 2, patrol: [[-48, 262], [-28, 262]] },
  ]);
}

// ---------------------------------------------------------------------------------------------- region 8
function keepSurroundings(b: LevelBuilder, k: FortResult): void {
  const g = KEEP.groundY;
  const H = g + KEEP.wallHeight;
  const c = k.inner;
  // ambush perch: a beam from the +x gallery roof (behind him — he faces the gate on the −x side) to just behind his post
  AMBUSH_PERCHES[KEEP.id] = ambushBeam(b, KEEP.id, KEEP.centre, c.x1 - GALLERY_DEPTH, 'x', 1, g + GALLERY_ROOF_TOP);
  // inner dais at the far (+x) end: two 0.35 m steps; cover crates near the corners
  const dx = c.x1 - 16;
  const kz = KEEP.centre.z;
  b.grounded(rectXZ(dx, kz - 6, dx + 9, kz + 6), g + 0.35, 'stone', { tag: 'ledge', group: KEEP.id });
  b.grounded(rectXZ(dx + 2.5, kz - 3.5, dx + 8, kz + 3.5), g + 0.7, 'stone', { tag: 'ledge', group: KEEP.id });
  for (const [x, z] of [
    [c.x0 + 6, c.z0 + 6],
    [c.x0 + 6, c.z1 - 6],
    [c.x1 - 18, c.z0 + 6],
    [c.x1 - 18, c.z1 - 6],
  ]) {
    const top = crate(b, x, z);
    if (x < 60) crate(b, x, z, 1, top);
  }
  b.decorAt('banner', k.gateOutside.x - 1, k.gateOutside.z - 4, { yaw: -Math.PI / 2 });
  b.decorAt('banner', k.gateOutside.x - 1, k.gateOutside.z + 4, { yaw: -Math.PI / 2 });
  b.decorAt('stoneLantern', k.gateOutside.x - 6, k.gateOutside.z - 6, {});
  b.decorAt('stoneLantern', k.gateOutside.x - 6, k.gateOutside.z + 6, {});
  b.decorAt('torii', 30, KEEP.centre.z, { yaw: Math.PI / 2, scale: 1.2 });
  // group 7: the wall garrison on the wall-walks (tower tops above their turning points are perches)
  const walkY = H - 1.1;
  const top = (x: number, z: number) => ({ x, z, y: walkY });
  void top;
  b.squad(7, [
    { x: c.x0 + 4, z: c.z1 - 1, yaw: Math.PI / 2, patrol: [[c.x0 + 4, c.z1 - 1], [c.x1 - 12, c.z1 - 1]] },
    // the squad's archer: on the gatehouse roof, covering the ramp and the south-east tower's east-face vine
    { x: c.x0 - 2.7, z: KEEP.centre.z - 2.5, yaw: -Math.PI / 2 },
    { x: c.x1 - 3.5, z: c.z1 - 1, yaw: Math.PI }, // at the wall-walk's end, under the north-east tower's walkway (perch)
  ]);
  // group 8: the courtyard watch along the walls (the wall-walks 7.9 m above are perches) and a post inside the gate
  b.squad(8, [
    { x: c.x0 + 8, z: c.z0 + 4.5, yaw: Math.PI / 2, patrol: [[c.x0 + 8, c.z0 + 4.5], [c.x1 - 20, c.z0 + 4.5]] },
    { x: c.x1 - 20, z: c.z1 - 4.5, yaw: -Math.PI / 2, patrol: [[c.x1 - 20, c.z1 - 4.5], [c.x0 + 8, c.z1 - 4.5]] },
    { x: c.x0 + 6, z: KEEP.centre.z, yaw: Math.PI / 2 },
  ]);
}

// ---------------------------------------------------------------------------------------------- thickets
/** Bamboo clumps closer than this (x/z) belong to the same grove. */
const GROVE_LINK = 5;
/** First clump `group` of the bamboo canes (each clump's canes share one); grove i uses BAMBOO_GROUP0 + GROVE_GROUP_SPAN × i … */
export const BAMBOO_GROUP0 = 30000;
export const GROVE_GROUP_SPAN = 1000;
/** The authored grove a cane belongs to (by its clump group), or −1. */
export const groveOf = (group: number | undefined): number => (group !== undefined && group >= BAMBOO_GROUP0 ? Math.floor((group - BAMBOO_GROUP0) / GROVE_GROUP_SPAN) : -1);
/** Largest decor-rock scale (DECOR_SIZE.rock.h × scale ≤ DECOR_ROCK_MAX_H). */
const DECOR_ROCK_MAX_SCALE = Math.floor((DECOR_ROCK_MAX_H / DECOR_SIZE.rock.h) * 1000) / 1000;
/**
 * The bamboo groves (ellipses: centre, radii x / z): the SPAWN grove the critical path starts in (its winding path and
 * clearings carved), the phantom's grove between the sides of squad 3's patrol loop, the bank grove north of the
 * cliff band's shafts.
 */
export const BAMBOO_GROVES: GroveSpec[] = [
  {
    ...SPAWN_GROVE,
    // the critical path winds through it (beats 0–2); the spawn clearing and the camp clearing
    paths: [CRITICAL_PATH.slice(0, 3).flatMap((bt, i) => (i ? bt.path.slice(1) : bt.path))],
    pathWidth: CRITICAL_PATH[1].width,
    clearings: [
      { x: SPAWN.at[0], z: SPAWN.at[1], r: SPAWN.clearingR },
      { x: CAMP.centre[0], z: CAMP.centre[1], r: CAMP.r },
    ],
  },
  { name: 'phantom grove', cx: 44, cz: 46, rx: 4.6, rz: 12 },
  { name: 'bank grove', cx: 30, cz: 108, rx: 7, rz: 10 },
];
/** The groves each built level grew (paths, clearings, clumps) — for tests and the POC. */
export const GROVES = new WeakMap<Level, BambooGrove[]>();
const GROVES_OF = new WeakMap<LevelBuilder, BambooGrove[]>();

/** A grove that must be a thicket (BAMBOO): ≥ thicketCanes canes over ≥ thicketMin × thicketMin m, one per thicketArea m². */
export const isThicketGrove = (g: { x0: number; z0: number; x1: number; z1: number; n: number }): boolean =>
  g.x1 - g.x0 >= BAMBOO.thicketMin && g.z1 - g.z0 >= BAMBOO.thicketMin && g.n >= BAMBOO.thicketCanes && g.n * BAMBOO.thicketArea >= (g.x1 - g.x0) * (g.z1 - g.z0);
/** Bamboo groves of the decor: single-link clusters (GROVE_LINK) of bamboo canes; n = canes. */
export function bambooGroves(decor: { kind: string; pos: { x: number; y: number; z: number }; scale?: number }[]): { x0: number; z0: number; x1: number; z1: number; n: number; canes: { x: number; z: number }[] }[] {
  const bam = decor.filter((d) => d.kind === 'bamboo');
  const parent = bam.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const cell = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / GROVE_LINK)},${Math.floor(z / GROVE_LINK)}`;
  bam.forEach((d, i) => cell.set(key(d.pos.x, d.pos.z), [...(cell.get(key(d.pos.x, d.pos.z)) ?? []), i]));
  for (let i = 0; i < bam.length; i++) {
    const cx = Math.floor(bam[i].pos.x / GROVE_LINK);
    const cz = Math.floor(bam[i].pos.z / GROVE_LINK);
    for (let a = -1; a <= 1; a++)
      for (let c = -1; c <= 1; c++)
        for (const j of cell.get(`${cx + a},${cz + c}`) ?? []) if (j > i && Math.hypot(bam[i].pos.x - bam[j].pos.x, bam[i].pos.z - bam[j].pos.z) <= GROVE_LINK) parent[find(i)] = find(j);
  }
  const groups = new Map<number, typeof bam>();
  for (let i = 0; i < bam.length; i++) groups.set(find(i), [...(groups.get(find(i)) ?? []), bam[i]]);
  return [...groups.values()].map((g) => ({
    x0: Math.min(...g.map((d) => d.pos.x)),
    z0: Math.min(...g.map((d) => d.pos.z)),
    x1: Math.max(...g.map((d) => d.pos.x)),
    z1: Math.max(...g.map((d) => d.pos.z)),
    n: g.length,
    canes: g.map((d) => ({ x: d.pos.x, z: d.pos.z })),
  }));
}

/**
 * 'thicket' zones (inside them the player is hidden) laid over each thicket grove as local PATCHES: 4 × 4 m cells
 * holding canes (2 × 2 m where the ground under a 4 m cell varies by more than 1 m), ground-following (bottom 0.3 m
 * under the lowest ground, top 4 m over the highest — ≤ BAMBOO.zoneMaxAboveGround over the lowest), merged along rows.
 * Patches keep off patrol legs (1 m), the main route (1.5 m), water and every other structure; posts may stand inside
 * (a guard waiting in the bamboo). A 'grass' zone a thicket covers by more than half is removed.
 */
function thickets(b: LevelBuilder, tc: TerrainComposer, river: River): void {
  const vidx = (x: number, z: number) => Math.round((z - tc.originZ) / tc.cellSize) * tc.cols + Math.round((x - tc.originX) / tc.cellSize);
  const hwMax = Math.max(...river.widths) / 2;
  const legs: [number, number][][] = b.enemies.filter((e) => e.patrol && e.patrol.length > 1).map((e) => [...e.patrol!, e.patrol![0]].map((p) => [p.x, p.z] as [number, number]));
  /** Exact distance from a polyline to a rectangle (0 when they touch). */
  const rectDist = (line: [number, number][], r: RectXZ) => {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) best = Math.min(best, segRectDist(line[i][0], line[i][1], line[i + 1][0], line[i + 1][1], r));
    return best;
  };
  const ok = (r: RectXZ) => {
    if (legs.some((l) => rectDist(l, r) < 1)) return false;
    if (b.query(box3(r.x0 - 0.3, -1e4, r.z0 - 0.3, r.x1 + 0.3, 1e4, r.z1 + 0.3)).some((s) => !(s.tag === 'trunk' && s.material === 'bamboo'))) return false;
    for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1], [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2]])
      if (tc.riverDist[vidx(x, z)] < hwMax + 1) return false;
    return true;
  };
  // per AUTHORED grove (its clumps' canes — never a re-clustering of the decor, which can split a grove)
  for (const grove of GROVES_OF.get(b) ?? []) {
    const canes = grove.clumps.flatMap((c) => c.canes);
    if (!canes.length) continue;
    const g = { x0: Math.min(...canes.map((c) => c.x)), z0: Math.min(...canes.map((c) => c.z)), x1: Math.max(...canes.map((c) => c.x)), z1: Math.max(...canes.map((c) => c.z)), n: canes.length };
    if (!isThicketGrove(g)) continue;
    const near = (x: number, z: number, r: number) => canes.filter((c) => Math.hypot(c.x - x, c.z - z) <= r).length;
    const canesIn = (r: RectXZ) => canes.filter((c) => c.x >= r.x0 && c.x < r.x1 && c.z >= r.z0 && c.z < r.z1).length;
    const inClearing = (x: number, z: number) => grove.clearings.some((c) => Math.hypot(x - c.x, z - c.z) < c.r);
    const pathCell = (r: RectXZ) => {
      // a cell the grove's own paths run through between nearby clumps (concealed too — only clearings stay open)
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      return !inClearing(cx, cz) && grove.paths.some((p) => rectDist(p, r) < 0.01) && near(cx, cz, 3) >= 2;
    };
    const patches: { r: RectXZ; lo: number; hi: number }[] = [];
    const consider = (c: RectXZ) => {
      // a cell that touches a lane / route / structure is trimmed from one side (≤ 1.5 m) until it keeps clear
      let r: RectXZ | null = ok(c) ? c : null;
      for (let d = 0.5; !r && d <= 1.5; d += 0.5)
        for (const t of [rectXZ(c.x0 + d, c.z0, c.x1, c.z1), rectXZ(c.x0, c.z0, c.x1 - d, c.z1), rectXZ(c.x0, c.z0 + d, c.x1, c.z1), rectXZ(c.x0, c.z0, c.x1, c.z1 - d)])
          if (!r && ok(t)) r = t;
      if (!r) return false;
      const t = b.terrainRange(r);
      const big = r.x1 - r.x0 > 2 && r.z1 - r.z0 > 2;
      if (t.max - t.min > 1 || (canesIn(r) < (big ? 2 : 1) && !pathCell(r))) return false;
      patches.push({ r, lo: t.min, hi: t.max });
      return true;
    };
    for (let z = Math.floor(g.z0) - 0.5; z < g.z1 + 0.5; z += 4)
      for (let x = Math.floor(g.x0) - 0.5; x < g.x1 + 0.5; x += 4) {
        const r4 = rectXZ(x, z, x + 4, z + 4);
        const t4 = b.terrainRange(r4);
        // a 4 m cell, or its 2 m quarters where its ground varies by > 1 m, it touches a lane / structure, or it holds a
        // clearing (clearings stay open)
        const whole = t4.max - t4.min <= 1 && ok(r4) && !grove.clearings.some((c) => Math.hypot(Math.max(r4.x0 - c.x, 0, c.x - r4.x1), Math.max(r4.z0 - c.z, 0, c.z - r4.z1)) < c.r);
        const cells = whole ? [r4] : [rectXZ(x, z, x + 2, z + 2), rectXZ(x + 2, z, x + 4, z + 2), rectXZ(x, z + 2, x + 2, z + 4), rectXZ(x + 2, z + 2, x + 4, z + 4)];
        for (const c of cells) if (!(cells.length > 1 && inClearing((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2))) consider(c);
      }
    // a guard posted inside the grove (no patrol) stands IN a patch: reserve one round his post if none covers him
    for (const e of b.enemies) {
      if (e.patrol || e.pos.x < g.x0 || e.pos.x > g.x1 || e.pos.z < g.z0 || e.pos.z > g.z1) continue;
      const body = rectXZ(e.pos.x - 0.35, e.pos.z - 0.35, e.pos.x + 0.35, e.pos.z + 0.35);
      const covered = () => patches.some((p) => p.r.x0 < body.x1 && p.r.x1 > body.x0 && p.r.z0 < body.z1 && p.r.z1 > body.z0);
      for (const half of [2, 1.5, 1]) if (!covered()) consider(rectXZ(e.pos.x - half, e.pos.z - half, e.pos.x + half, e.pos.z + half));
    }
    // merge neighbours along each row while the merged ground varies by ≤ 1 m
    patches.sort((p, q) => p.r.z0 - q.r.z0 || p.r.z1 - q.r.z1 || p.r.x0 - q.r.x0);
    const merged: typeof patches = [];
    for (const p of patches) {
      const m = merged[merged.length - 1];
      if (m && m.r.z0 === p.r.z0 && m.r.z1 === p.r.z1 && Math.abs(m.r.x1 - p.r.x0) < 1e-9 && Math.max(m.hi, p.hi) - Math.min(m.lo, p.lo) <= 1) {
        m.r = rectXZ(m.r.x0, m.r.z0, p.r.x1, m.r.z1);
        m.lo = Math.min(m.lo, p.lo);
        m.hi = Math.max(m.hi, p.hi);
      } else merged.push({ ...p });
    }
    for (const p of merged) {
      const zone = box3(p.r.x0, p.lo - 0.3, p.r.z0, p.r.x1, p.hi + 4, p.r.z1);
      for (let i = b.zones.length - 1; i >= 0; i--) {
        const z = b.zones[i];
        if (z.kind !== 'grass') continue;
        const ox = Math.min(z.box.max.x, zone.max.x) - Math.max(z.box.min.x, zone.min.x);
        const oz = Math.min(z.box.max.z, zone.max.z) - Math.max(z.box.min.z, zone.min.z);
        if (ox > 0 && oz > 0 && ox * oz > 0.5 * (z.box.max.x - z.box.min.x) * (z.box.max.z - z.box.min.z)) b.zones.splice(i, 1);
      }
      b.zone('thicket', zone, 'bamboo');
    }
  }
}

// ---------------------------------------------------------------------------------------------- enemy classes
/**
 * Ninja classes (contract EnemySpawn.class; until they are built every class behaves as today's ninja):
 *  - one 'archer' per squad (two in squads of 5+): the squad's highest member, posts before patrols, then lowest id;
 *  - three 'phantom's: one in the village (101), one inside the bamboo thicket round squad 3's post (109), one at
 *    Kurokawa Keep (125);
 *  - everyone else 'blade'.
 */
export const PHANTOM_IDS = { village: 101, grove: 109, keep: 121 } as const;
function assignClasses(b: LevelBuilder): void {
  // the critical path's squads carry their own classes (criticalPath.ts)
  const ninjas = b.enemies.filter((e) => e.kind === 'ninja' && e.id < CRITICAL_ID0);
  for (const e of ninjas) e.class = 'blade';
  const groups = new Map<number, typeof ninjas>();
  for (const e of ninjas) groups.set(e.groupId, [...(groups.get(e.groupId) ?? []), e]);
  const phantoms = new Set<number>(Object.values(PHANTOM_IDS));
  for (const e of ninjas) if (phantoms.has(e.id)) e.class = 'phantom';
  for (const g of groups.values()) {
    // highest first — heights within 0.1 m count as equal (terrain jitter between seeds), then stationary posts first
    const ranked = g.filter((e) => !phantoms.has(e.id)).sort((a, c) => (Math.abs(c.pos.y - a.pos.y) > 0.1 ? c.pos.y - a.pos.y : 0) || Number(!!a.patrol) - Number(!!c.patrol) || a.id - c.id);
    for (const a of ranked.slice(0, g.length >= 5 ? 2 : 1)) a.class = 'archer';
  }
}

// ---------------------------------------------------------------------------------------------- forests
/** Autumn maple groves: centre x, z, radius, candidates. */
export const MAPLE_GROVES: [number, number, number, number][] = [
  [-80, 268, 15, 48], // round the plateau shrine
  [-92, -212, 12, 36], // the village's west edge
  [-100, -80, 13, 36], // the upper pine terraces
  [22, 238, 10, 28], // the keep approach (south of the ramp)
  [42, -150, 11, 28], // river bend, east bank
  [-24, 100, 11, 28], // river bend, west bank
  [-30, -40, 10, 26], // below bridge 2
];
/** Steepest terrain (degrees) each tree kind grows on. */
export const TREE_MAX_SLOPE = { pine: 44, bamboo: 40, blossom: 30, maple: 35 } as const;
function forests(b: LevelBuilder, tc: TerrainComposer, river: River, rng: Rng): void {
  const hwMax = Math.max(...river.widths) / 2;
  const fortR = fortPadRect(HERON, 2);
  const keepOut: RectXZ[] = [
    rectXZ(VILLAGE.rect.x0 - 2, VILLAGE.rect.z0 - 2, VILLAGE.rect.x1 + 2, VILLAGE.rect.z1 + 2),
    fortR,
    fortPadRect(KEEP, 1),
    rectXZ(58, -32, 102, 167), // cliff band + slot
    rectXZ(GORGE.climb.x0 - 2, GORGE.climb.z0 - 3, GORGE.climb.x1 + 2, GORGE.climb.z1 + 3),
    ...BRIDGES.flatMap((br) => [rectXZ(br.from - 9, br.z - 5, br.to + 9, br.z + 5)]),
  ];
  /** Is x/z (grown by `pad`, e.g. a trunk's half-width) inside a keep-out rectangle? */
  const inKeepOut = (x: number, z: number, pad = 0) => keepOut.some((r) => x + pad >= r.x0 && x - pad <= r.x1 && z + pad >= r.z0 && z - pad <= r.z1);
  const vidx = (x: number, z: number) => Math.round((z - tc.originZ) / tc.cellSize) * tc.cols + Math.round((x - tc.originX) / tc.cellSize);
  const inside = (x: number, z: number) => Math.abs(x) < 292 && Math.abs(z) < 292;
  // keep trees off patrol lines, guard posts, checkpoints and the start
  const lanes: [number, number][][] = [];
  for (const e of b.enemies) {
    lanes.push([
      [e.pos.x, e.pos.z],
      [e.pos.x + 0.01, e.pos.z],
    ]);
    if (e.patrol) lanes.push([...e.patrol, e.patrol[0]].map((p) => [p.x, p.z] as [number, number]));
  }
  for (const c of [...b.checkpoints.map((c) => c.pos), b.player]) lanes.push([[c.x, c.z], [c.x + 0.01, c.z]]);
  const onLane = (x: number, z: number, r: number) => lanes.some((l) => polyDist(l, x, z) < r);

  /**
   * Plant a tree (decor + trunk collider) at x/z, or — when that spot is crowded (route, patrol lane, spawn, checkpoint,
   * another solid within TREE.minGap) — at up to `tries` re-rolled spots within `jitter` m. False if none fits.
   */
  const plant = (kind: 'pine' | 'bamboo' | 'blossom' | 'maple', x0: number, z0: number, scale: number, tries = 4, jitter = 2.5): boolean => {
    const pad = trunkHalfWidth(kind, Math.round(scale * 1000) / 1000);
    for (let t = 0; t < tries; t++) {
      // every candidate (the first and each re-roll) passes every rule, on the rounded position the tree will have
      const x = Math.round((t ? x0 + rng.range(-jitter, jitter) : x0) * 1000) / 1000;
      const z = Math.round((t ? z0 + rng.range(-jitter, jitter) : z0) * 1000) / 1000;
      if (!inside(x, z) || inKeepOut(x, z, pad) || tc.riverDist[vidx(x, z)] < hwMax + 3) continue;
      if (b.hf.slopeDeg(x, z) > TREE_MAX_SLOPE[kind] || inGrove(x, z, pad)) continue;
      if (ROUTE_LINES.some((l) => polyDist(l, x, z) < 3) || onLane(x, z, 3)) continue;
      if (tree(b, kind, x, z, scale, rng.range(0, Math.PI * 2))) return true;
    }
    return false;
  };

  // first (before any other tree takes the ground) the bamboo groves: walkable, naturally spaced clumps of 1–3 thin
  // canes with two meandering paths each (forest.ts bambooGrove); the phantom's grove round squad 3's post (46, 46)
  const groves: BambooGrove[] = [];
  for (const [gi, spec] of BAMBOO_GROVES.entries()) {
    const allowed = (x: number, z: number, R: number) =>
      inside(x, z) &&
      !inKeepOut(x, z, R) &&
      tc.riverDist[vidx(x, z)] >= hwMax + 3 &&
      b.hf.slopeDeg(x, z) <= TREE_MAX_SLOPE.bamboo &&
      ROUTE_LINES.every((l) => polyDist(l, x, z) >= 0.9 + R) &&
      !onLane(x, z, TREE.laneClear + R);
    // each grove's clumps take groups from BAMBOO_GROUP0 + 1000 × its index: the authored grove is readable from the data
    groves.push(bambooGrove(b, spec, rng, allowed, BAMBOO_GROUP0 + GROVE_GROUP_SPAN * gi));
  }
  GROVES_OF.set(b, groves);
  // later trees keep out of the groves (their paths and clearings stay open)
  const inGrove = (x: number, z: number, pad: number) => BAMBOO_GROVES.some((g) => ((x - g.cx) / (g.rx + 2 + pad)) ** 2 + ((z - g.cz) / (g.rz + 2 + pad)) ** 2 <= 1);
  // autumn maple GROVES (before the pines take the ground): the shrine, the village's west edge, the terraces, the keep
  // approach and three river bends
  for (const [cx, cz, r, n] of MAPLE_GROVES)
    for (let k = 0; k < n; k++) {
      const a = rng.range(0, Math.PI * 2);
      const d = r * Math.sqrt(rng.next());
      plant('maple', cx + Math.cos(a) * d, cz + Math.sin(a) * d, rng.range(0.7, 1.1), 4, 1.5);
    }
  // pines everywhere on the valley sides: denser on north-facing and upper slopes, sparse on the floor
  jitterGrid(rectXZ(-292, -292, 292, 292), 7, rng, (x, z) => {
    if (!inside(x, z) || inKeepOut(x, z)) return;
    const i = vidx(x, z);
    if (tc.riverDist[i] < hwMax + 3) return;
    const slope = b.hf.slopeDeg(x, z);
    if (slope > 44) return;
    const elev = tc.heights[i] - FLOOR_Y(z);
    const n = b.hf.normal(x, z);
    const north = clamp(n.z * 3, 0, 1); // faces +Z
    const westBamboo = x > 20 && z > -90 && z < 165 && elev < 30;
    let p = elev < 1.5 ? 0.07 : 0.35 + 0.3 * north + 0.3 * smoothstep(4, 40, elev);
    if (westBamboo) p *= 0.35;
    if (z > 222) p *= 0.8;
    if (rng.next() < p) plant('pine', x, z, rng.range(0.8, 1.6));
  });
  // blossoms around the village and the fort, and a few on the terraces
  const blossomAt = (cx: number, cz: number, r: number, n: number) => {
    for (let k = 0; k < n; k++) {
      const a = rng.range(0, Math.PI * 2);
      const d = rng.range(r * 0.6, r);
      const x = cx + Math.cos(a) * d;
      const z = cz + Math.sin(a) * d;
      if (!inside(x, z) || inKeepOut(x, z) || tc.riverDist[vidx(x, z)] < hwMax + 3 || b.hf.slopeDeg(x, z) > 30) continue;
      plant('blossom', x, z, rng.range(0.5, 0.8));
    }
  };
  blossomAt(-55, -220, 60, 40);
  blossomAt(122, 112, 46, 18);
  blossomAt(-78, -90, 40, 10);
  // grass tufts on the floor and inside grass zones; reeds along both banks; rocks on scree
  jitterGrid(rectXZ(-292, -292, 292, 292), 6, rng, (x, z) => {
    if (!inside(x, z)) return;
    const i = vidx(x, z);
    const elev = tc.heights[i] - FLOOR_Y(z);
    const slope = b.hf.slopeDeg(x, z);
    if (tc.riverDist[i] < hwMax + 1 || slope > 30 || nearSolid(b, x, z, 0.8)) return;
    if (rng.next() < (elev < 3 ? 0.16 : 0.05)) b.decorAt('grass', x, z, { scale: rng.range(0.8, 1.4), yaw: rng.range(0, 6.28), tag: rng.chance(0.25) ? 'bush' : undefined });
  });
  for (const zn of b.zones.filter((zz) => zz.kind === 'grass')) {
    const r = rectXZ(zn.box.min.x, zn.box.min.z, zn.box.max.x, zn.box.max.z);
    jitterGrid(r, 3, rng, (x, z) => {
      if (!nearSolid(b, x, z, 0.5)) b.decorAt('grass', x, z, { scale: rng.range(1, 1.4), yaw: rng.range(0, 6.28) });
    });
  }
  for (let i = 0; i < river.points.length - 1; i++) {
    const a = river.points[i];
    const c = river.points[i + 1];
    const len = Math.hypot(c.x - a.x, c.y - a.y);
    const nx = -(c.y - a.y) / len;
    const nz = (c.x - a.x) / len;
    for (let s = 0; s < len; s += 3) {
      for (const side of [-1, 1]) {
        if (!rng.chance(0.45)) continue;
        const hw = river.widths[i] / 2;
        const off = hw + rng.range(-1, 1.5);
        const x = a.x + ((c.x - a.x) * s) / len + nx * side * off;
        const z = a.y + ((c.y - a.y) * s) / len + nz * side * off;
        if (!inside(x, z) || inKeepOut(x, z) || nearSolid(b, x, z, 0.8)) continue;
        b.decorAt('reeds', x, z, { scale: rng.range(0.8, 1.3), yaw: rng.range(0, 6.28) });
      }
    }
  }
  jitterGrid(rectXZ(-292, -292, 292, 292), 10, rng, (x, z) => {
    if (!inside(x, z) || inKeepOut(x, z)) return;
    const slope = b.hf.slopeDeg(x, z);
    // decor rocks have no collider: pebbles ≤ DECOR_ROCK_MAX_H (bigger rocks are solids — the landform pass places them)
    if (slope > 36 && rng.chance(0.35) && !nearSolid(b, x, z, 1)) b.decorAt('rock', x, z, { scale: Math.min(rng.range(0.8, 2.5), DECOR_ROCK_MAX_SCALE), yaw: rng.range(0, 6.28) });
  });
  // a few distant hillside farmhouses (decor only, off the play space)
  for (const [x, z] of [
    [-170, -230],
    [175, -200],
    [-160, 40],
  ] as [number, number][])
    b.decorAt('house', x, z, { yaw: rng.range(0, 6.28) });
}

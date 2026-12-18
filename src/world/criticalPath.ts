// THE CRITICAL PATH (docs/mechanics/plan.md §10.1, §10.4): one deliberate route from the spawn in the bamboo to the
// Heron Gate courtyard, readable from the first step. Pure DATA: the assembly (riverValley.ts) derives the geometry,
// spawns, zones, sites and the main route from it; the POC draws the route map from it. The path is the same on every
// seed (seeds vary the dressing: cane scatter, pines, grass tufts, rocks).
// Axes: north = +Z, and with +Y up east = −X, west = +X.
import type { NinjaClass } from '../core/contract';

export type XZ = [number, number];

/** A squad member placed by the critical path (class explicit; `sit` = resting by the fire). */
export interface BeatMember {
  x: number;
  z: number;
  yaw: number;
  cls: NinjaClass;
  patrol?: XZ[];
  sit?: boolean;
  /** Standing on a structure (its top), not the terrain: the spawn's y is the support under it. */
  onTop?: boolean;
  /** An archer's watched route points (x, z, height above the ground): EnemySpawn.watch. */
  watch?: [number, number, number][];
}
export interface BeatSquad {
  groupId: number;
  name: string;
  members: BeatMember[];
}

export interface Beat {
  id: number;
  name: string;
  /** The footpath of this beat (x/z polyline, painted path); consecutive beats share their end / start point. */
  path: XZ[];
  /** Footpath width (m). */
  width: number;
  squads: BeatSquad[];
  /** How a careful player gets past (the stealth answer) and how a bold one does (the fight answer). */
  stealth: string;
  fight: string;
  /** Checkpoint for this beat (on the path). */
  checkpoint?: XZ;
}

/** Heading (yaw, 0 = +Z) from a to b. */
const face = (a: XZ, b: XZ) => Math.round(Math.atan2(b[0] - a[0], b[1] - a[1]) * 1000) / 1000;

// ---------------------------------------------------------------------------------------------- set pieces
/** The spawn: a clearing inside the big bamboo grove of the south-west floor; the player faces down the path. */
export const SPAWN = { at: [74, -207] as XZ, yaw: 0, clearingR: 3 };
/** The big bamboo grove the critical path starts in (an ellipse: centre, radii x / z). */
export const SPAWN_GROVE = { name: 'spawn grove', cx: 73, cz: -184, rx: 20, rz: 28 };
/** The sakura camp: a clearing at the grove's north end, the big sakura, the fire, the sitters. */
export const CAMP = {
  centre: [71, -154] as XZ,
  r: 10,
  fire: [70, -155.5] as XZ,
  /** The big sakura (blossom decor at SAKURA.scale): trunk centre; its branch reaches north over the sitters. */
  sakura: [72.6, -161.4] as XZ,
};
export const SAKURA = {
  scale: 1.9,
  /** Trunk half-width (a thick round trunk) and the fork height above the ground (the trunk solid's top). */
  half: 0.6,
  fork: 4.6,
  /** The big branch: from the trunk's north face along +z, 1 m wide, 0.5 m thick, its top at the fork. */
  branchLen: 4.2,
  branchW: 1,
};
/** The descent: a rock outcrop and a timber watch platform over the river path (archer posts). */
export const DESCENT = {
  outcrop: { x0: 41, z0: -110, x1: 47, z1: -103, top: 4.2 },
  /** Its flank: a boulder step on the far (west) side, out of the path's sight. */
  outcropStep: { x0: 47, z0: -107.5, x1: 49, z1: -105.5, top: 1.3 },
  platform: { cx: 46, cz: -86, half: 2, top: 4.4 },
  platformStep: { x0: 48.9, z0: -88.4, x1: 50.5, z1: -86.8, top: 1.3 },
};
/** The ambush ALLEY (close quarters): a lane between two plain shrine walls into the ruined shrine's yard. */
export const ALLEY = {
  /** Lane along +x between the walls (x0 → x1), walls' inner faces at z0 and z1 (3 m apart). */
  x0: 52,
  x1: 62,
  zSouth: -71.5,
  zNorth: -68.5,
  wallT: 1.2,
  wallH: 5,
  /** The ruined shrine's yard beyond the lane (east = −x … west = +x): low garden walls round it, torii, maples. */
  yard: { x0: 62, z0: -78, x1: 74, z1: -62 },
};
/** The fork: a stone lantern and a signpost; Heron Gate in view from here across the bench and the moat. */
export const FORK = [95, -22] as XZ;
/**
 * The moat across Heron Gate's approach (a still, swimmable water body ≈ 2 m deep): along x at z; the road crosses it
 * on a 3 m bridge — the first gate encounter (one heavy on the bridge head) is ≥ 32 m down the road from the second
 * (two heavies before the gate).
 */
export const MOAT = { x0: 96, x1: 152, z: 54, width: 9, surfaceDrop: 1, depth: 2, bridgeX: 122, bridgeZ0: 44, bridgeZ1: 64 };
/** The stepping-stone line across the moat (flat tops 0.35 m above the water, 1.3 m square, 1.4–1.8 m gaps). */
export const STONES: XZ[] = [
  [143.6, 51],
  [145.4, 53.4],
  [143.7, 55.8],
  [145.3, 58.2],
];
/** The gate arch: two posts and a beam 4.6 m over the road, 10 m before the gate — the drop-in line onto the gate pair. */
export const GATE_ARCH = { z: 74, x0: 118.6, x1: 125.4, top: 24.6, beamW: 0.9, crates: [127.2, 74] as XZ };
/** The barracks in the outer ward: along the inside of the west wall, a 3.5 m yard between it and the wall. */
export const BARRACKS = { x0: 136.5, x1: 141, z0: 96, z1: 120, wallH: 5.4 };

// ---------------------------------------------------------------------------------------------- the beats
export const CRITICAL_PATH: Beat[] = [
  {
    id: 0,
    name: 'Spawn — the bamboo clearing',
    path: [SPAWN.at, [74, -203]],
    width: 1.8,
    squads: [],
    stealth: 'inside a thicket: hidden from the first step; no enemy has a line to the clearing',
    fight: '—',
  },
  {
    id: 1,
    name: 'The grove path',
    path: [
      [74, -203],
      [69.5, -196],
      [77, -188],
      [70, -180],
      [76.5, -172],
      [71, -165],
    ],
    width: 1.8,
    squads: [],
    stealth: 'the path bends every 8–10 m between the canes (no long sight lines); the thicket hides you either side',
    fight: '—',
  },
  {
    id: 2,
    name: 'The sakura camp',
    path: [
      [71, -165],
      [67, -158],
      [66, -150],
      [64, -142],
    ],
    width: 1.8,
    squads: [
      {
        groupId: 9,
        name: 'the fire',
        members: [
          // three blades resting by the fire, all on its south side, facing it (their backs to the grove and the tree)
          { x: 68.4, z: -157, yaw: face([68.4, -157], CAMP.fire), cls: 'blade', sit: true },
          { x: 70.4, z: -157.8, yaw: face([70.4, -157.8], CAMP.fire), cls: 'blade', sit: true },
          { x: 72.2, z: -156.6, yaw: face([72.2, -156.6], CAMP.fire), cls: 'blade', sit: true },
        ],
      },
    ],
    stealth: 'sneak out of the thicket through the grass behind the sitters (assassinate from behind), or climb the sakura from the grove side and plunge from its branch',
    fight: 'walk in: three blades get up round the fire',
    checkpoint: [64.5, -143.5],
  },
  {
    id: 3,
    name: 'The descent by the river',
    path: [
      [64, -142],
      [48, -131],
      [31, -118],
      [27, -100],
      [33, -84],
      [42, -76],
    ],
    width: 1.8,
    squads: [
      {
        groupId: 10,
        name: 'the river watch',
        members: [
          { x: 44, z: -106.5, yaw: face([44, -106.5], [28, -104]), cls: 'archer', onTop: true, watch: [[36, -122, 1], [29.5, -112, 1], [27, -102, 1], [29, -92, 1]] },
          { x: 46, z: -86, yaw: face([46, -86], [31, -92]), cls: 'archer', onTop: true, watch: [[27.5, -100, 1], [30, -90, 1], [34, -83, 1], [41, -77, 1]] },
          { x: 27.5, z: -109, yaw: 0, cls: 'blade', patrol: [[27.5, -109], [28.5, -93]] },
          { x: 35, z: -84, yaw: Math.PI, cls: 'blade' },
        ],
      },
    ],
    stealth: 'grass and boulders along the bank; flank the outcrop and the platform from the west (boulder steps) and take the archers from behind',
    fight: 'dodge or cut the arrows, close on the blades, climb to the archers',
  },
  {
    id: 4,
    name: 'The ambush — the shrine alley',
    path: [
      [42, -76],
      [50, -70],
      [62, -70],
      [70, -70],
      [80, -66],
    ],
    width: 1.8,
    squads: [
      {
        groupId: 11,
        name: 'the shrine',
        members: [
          { x: 57.5, z: -70, yaw: -Math.PI / 2, cls: 'blade' },
          { x: 68, z: -73.5, yaw: -Math.PI / 2, cls: 'phantom' },
          { x: 66.5, z: -65.5, yaw: -2.2, cls: 'blade' },
        ],
      },
    ],
    stealth: 'kick up the alley mouth (needs wall kicks) or climb round, run the wall tops and drop onto the blade in the lane / the yard',
    fight: 'walk the lane: the blade turns, the phantom opens its portal behind you',
    checkpoint: [44, -74.5],
  },
  {
    id: 5,
    name: 'The approach and the fork',
    path: [
      [80, -66],
      [86, -58],
      [88, -44],
      [92, -30],
      FORK,
    ],
    width: 2,
    squads: [],
    stealth: 'Heron Gate in view across the bench and the moat from the fork: LEFT the road to the gate, RIGHT the stepping stones',
    fight: '—',
    checkpoint: [93.5, -24],
  },
  {
    id: 6,
    name: 'The road — front assault',
    path: [FORK, [108, 10], [118, 32], [122, 40], [122, 66], [122, 72], [122, 82], [122, 90], [122, 104]],
    width: 2,
    squads: [
      {
        groupId: 4,
        name: 'the bridge',
        members: [
          { x: 122, z: 41.5, yaw: Math.PI, cls: 'heavy' },
          { x: 113, z: 30, yaw: Math.PI, cls: 'blade' }, // a sentry watching the road from the fork, grass behind him
          { x: 131, z: 33, yaw: -Math.PI / 2, cls: 'blade', patrol: [[131, 33], [126, 22]] },
        ],
      },
      {
        groupId: 13,
        name: 'the gate',
        members: [
          { x: 119.4, z: 82.5, yaw: Math.PI, cls: 'heavy' },
          { x: 124.6, z: 82.5, yaw: Math.PI, cls: 'heavy' },
          { x: 124.6, z: 87.3, yaw: face([124.6, 87.3], [142, 80]), cls: 'archer', onTop: true },
        ],
      },
    ],
    stealth: '— (the road is the fight); from the gate arch (crates beside the road) a drop attack opens the gate fight',
    fight: 'the bridge: one heavy duels you on a 3 m bridge (two blades on the approach); 32 m on, two heavies before the gate (the gatehouse archer shoots); the gate closes behind you',
    checkpoint: [124, 68],
  },
  {
    id: 7,
    name: 'The stepping stones — over the wall',
    path: [FORK, [116, 10], [134, 30], [143.4, 47.6], ...STONES, [145.6, 61.5], [143.5, 74], [141, 82], [141.2, 86.5]],
    width: 1.6,
    squads: [
      {
        groupId: 12,
        name: 'the wall watch',
        members: [
          { x: 138.8, z: 118, yaw: -Math.PI / 2, cls: 'archer', onTop: true }, // on the barracks roof, over the courtyard
          { x: 142.8, z: 108, yaw: Math.PI, cls: 'blade', patrol: [[142.8, 108], [142.8, 98]] },
          { x: 142.8, z: 116, yaw: 0, cls: 'blade' },
        ],
      },
    ],
    stealth: 'stones across the moat, tall grass up to the south-west tower, ONE vine up its sheer face (the gatehouse archer watches the stones and the vine), the tower top, the wall-walk above the barracks yard — drop on the yard blades or take the wall archer',
    fight: 'shoot the gatehouse archer off its roof first, then climb',
  },
];

/** Every squad of the critical path. */
export const CRITICAL_SQUADS = CRITICAL_PATH.flatMap((b) => b.squads);

/** The road variant (spawn → courtyard through the gate) as one polyline. */
export const ROAD_LINE: XZ[] = [...CRITICAL_PATH.slice(0, 6).flatMap((b, i) => (i ? b.path.slice(1) : b.path)), ...CRITICAL_PATH[6].path.slice(1)];
/** The stealth variant (spawn → the tower vine). */
export const STEALTH_LINE: XZ[] = [...CRITICAL_PATH.slice(0, 6).flatMap((b, i) => (i ? b.path.slice(1) : b.path)), ...CRITICAL_PATH[7].path.slice(1)];

/**
 * CLOSE QUARTERS (plan §10.4): walled spaces with facing PLAIN walls 2.5–4 m apart and a high line ≤ 6.5 m above the
 * floor to kick up to and drop from. `lane` is the floor between the two faces (they stand on its long sides);
 * `axis` the lane's long axis. Validated by `closeQuartersProblems`; the real-player kick-up / drop check waits for
 * wall kicks in the motor.
 */
export interface CloseQuarters {
  name: string;
  lane: { x0: number; z0: number; x1: number; z1: number };
  axis: 'x' | 'z';
}
export const CLOSE_QUARTERS: CloseQuarters[] = [
  { name: 'the shrine alley', lane: { x0: ALLEY.x0, z0: ALLEY.zSouth, x1: ALLEY.x1, z1: ALLEY.zNorth }, axis: 'x' },
  { name: 'the barracks yard', lane: { x0: BARRACKS.x1, z0: BARRACKS.z0, x1: 144.5, z1: BARRACKS.z1 }, axis: 'z' },
];

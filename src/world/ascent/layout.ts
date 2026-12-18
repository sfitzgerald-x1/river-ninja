// THE ASCENT — the layout table (DATA ONLY: no builder imports). One run up a rising valley, south → north: the spawn
// grove, the sakura camp, four boss arenas in order (the Bandit King's toll camp at the river, the Dragon Empress's
// lantern court by the mirror pond, the Hollow Ronin's sunken shrine, the Shogun's hilltop temple), joined by designed
// paths. The world builder (buildAscent) and the terrain coder's relief both read this table.
//
// Frame: meters, +Y up, north = +Z. As everywhere in the game, yaw 0 faces +Z and −X is EAST (a player facing north has
// −X on his right); the route map mirrors x so east reads to the right.

export type StopKind = 'spawn' | 'camp' | 'arena' | 'path' | 'pond' | 'gate' | 'temple';
export type BossId = 'banditKing' | 'dragonEmpress' | 'hollowRonin' | 'shogun';
export type PlannedClass = 'bandit' | 'blade' | 'archer' | 'phantom' | 'heavy';

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface AscentStop {
  id: string;
  name: string;
  kind: StopKind;
  centre: [number, number];
  /** Walking height at the stop (m). */
  y: number;
  /** A flat pad at y ± 0.2 (the fight floor of an arena, the clearing of a camp). */
  pad?: Rect;
  /** More flat ground at y beside the pad (a pavilion terrace, a cliff-top ledge, the grove floor). */
  annex?: Rect[];
  boss?: BossId;
}

export interface AscentPath {
  id: string;
  name: string;
  /** Clear walking width (m). */
  width: number;
  /** Built as stone steps (risers ≤ 0.2 m) where it climbs. */
  stairs?: boolean;
  /** Torii over it every `torii` m (0 / undefined: none). */
  torii?: number;
  /** The walked centre line with its height: x, y, z. */
  points: [number, number, number][];
}

/** A planned enemy group: where it stands and who is in it (the builder places the posts). */
export interface AscentGroup {
  id: number;
  stop: string;
  name: string;
  at: [number, number];
  members: PlannedClass[];
  /** Sitting round a fire (EnemySpawn.rest 'sit'). */
  sit?: boolean;
  /** The arena's boss guard / henchmen (fight alongside the boss). */
  arena?: boolean;
}

/** A close-quarters space: two facing plain walls 2.5–4 m apart, a high line above (wall kicks → drop-in). */
export interface AscentCloseQuarters {
  name: string;
  stop: string;
  /** The lane between the faces; `axis` is its long axis. */
  lane: Rect;
  axis: 'x' | 'z';
  wallHeight: number;
}

export interface AscentLayout {
  bounds: Rect;
  stops: AscentStop[];
  paths: AscentPath[];
  river: {
    /** x, surfaceY, z — from the spring to the south edge. */
    points: [number, number, number][];
    width: number;
    /** Waterfalls: a near-vertical step — points[at + 1] lies 1.5 m downstream of points[at], `drop` lower. */
    falls: { at: number; drop: number }[];
  };
  pond: {
    centre: [number, number];
    rx: number;
    rz: number;
    surfaceY: number;
    depth: number;
    island: { centre: [number, number]; r: number; topY: number };
    /** Where the pond spills over its lip into the lower river (a river point index). */
    spill: number;
  };
  groups: AscentGroup[];
  closeQuarters: AscentCloseQuarters[];
  /** Shrine bells: one per mini-boss arena, on its floor near the exit (Fort.shrine: where the bell appears when he falls). */
  bells: { stop: string; at: [number, number] }[];
}

const r = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

/** THE OPENING (layout v0.8, cut 1A-2): the player starts on a RISE just inside the closed gate and looks down the
 *  road's straight first leg and on, over the bamboo tops, to the great sakura's crown and the fire's smoke in the
 *  glade ≈ 163 m away; the road walks 178 m to the fire, winding through the bamboo of a tight valley. */
export const SPAWN_AXIS = { from: [62, -425] as [number, number], to: [52, -262] as [number, number] };
/** The closed gate behind the spawn, 8 m back: it spans the valley mouth (x 56…68) with the river's grated water arch
 *  beside it (x 68…71) — a level boundary, not a fort gate; the road starts at its doors. */
export const SPAWN_GATE = { x0: 56, x1: 68, z0: -435, z1: -433, top: 10.6, arch: { x0: 68, x1: 71 } } as const;
/** The road's three river crossings (cut 1A-2), by road distance from the spawn: a plank bridge, stepping stones just
 *  before the glade, a paved ford (ambush 2). */
export const CROSSINGS = {
  bridge: { s: 62, x: 59.19, z: -363.56 },
  stones: { s: 155, x: 52.67, z: -277.8 },
  ford: { s: 225, x: 63.47, z: -210.63 },
} as const;
/** The road from the gate to where the valley opens at the river (z −163): the straight, downhill first leg (55 m) from
 *  the spawn's rise, one smooth S-bend (± 11 m) through the bamboo, the glade (past the fire on its +X side), and on. */
function grovePath(): [number, number, number][] {
  return [
    [62.19, 10, -432.9],
    [62, 10, -425],
    [60.32, 6.44, -397.55],
    [58.63, 3, -370.1],
    [58.7, 3.02, -366.59], [59.19, 3.03, -363.56], [60.01, 3.04, -360.5], [61.07, 3.05, -357.43], [62.23, 3.07, -354.35],
    [63.36, 3.08, -351.28], [64.34, 3.09, -348.21], [65.03, 3.11, -345.16], [65.33, 3.12, -342.14], [65.16, 3.13, -339.15],
    [64.5, 3.14, -336.18], [63.35, 3.15, -333.25], [61.75, 3.17, -330.34], [59.78, 3.18, -327.45], [57.56, 3.2, -324.58],
    [55.23, 3.21, -321.72], [52.93, 3.23, -318.86], [50.8, 3.24, -315.98], [48.97, 3.26, -313.09], [47.53, 3.27, -310.17],
    [46.57, 3.28, -307.22], [46.11, 3.29, -304.25], [46.14, 3.3, -301.24], [46.6, 3.32, -298.2], [47.42, 3.33, -295.15],
    [48.48, 3.35, -292.08], [49.64, 3.36, -289], [50.77, 3.37, -285.93], [51.74, 3.39, -282.86], [52.44, 3.4, -279.81],
    [52.78, 3.41, -276.79],
    [58, 3.45, -268], [59.5, 3.48, -261], [58, 3.53, -254],
    [60, 3.71, -240], [66, 3.96, -222], [62, 4.2, -204], [52, 4.42, -190], [44, 4.63, -176], [42, 4.8, -163],
  ];
}
const GROVE_END = grovePath()[grovePath().length - 1];

export const ASCENT: AscentLayout = {
  bounds: r(-150, -460, 150, 305),
  stops: [
    { id: 'spawn', name: 'The bamboo road', kind: 'spawn', centre: [SPAWN_AXIS.from[0], SPAWN_AXIS.from[1]], y: 10, pad: r(59, -428, 65, -422) },
    // the camp's centre IS its fire: the spawn's view axis (the terrain's `viewAxis`) runs spawn centre → camp centre
    { id: 'camp', name: 'The sakura glade', kind: 'camp', centre: [SPAWN_AXIS.to[0], SPAWN_AXIS.to[1]], y: 3.45, pad: r(40, -274, 64, -250) },
    {
      id: 'A1',
      name: "The Bandit King's toll camp",
      kind: 'arena',
      centre: [0, -140],
      y: 6,
      pad: r(-16, -156, 16, -124),
      // the reinforcements' pockets outside the two vault gaps
      annex: [r(-20, -143, -16, -138), r(-3.5, -160, 2.5, -156)],
      boss: 'banditKing',
    },
    { id: 'stairs', name: 'The gate stairs and the shrine alley', kind: 'path', centre: [-38, -95], y: 14, pad: r(-41, -92, -35, -78) },
    { id: 'pond', name: 'The mirror pond', kind: 'pond', centre: [-30, -38], y: 21 },
    { id: 'A2', name: "The Dragon Empress's lantern court", kind: 'arena', centre: [-20, 15], y: 24, pad: r(-37, 0, -3, 30), annex: [r(-37, 30, -15, 42)], boss: 'dragonEmpress' },
    { id: 'gates', name: 'The thousand gates', kind: 'path', centre: [12, 60], y: 30 },
    { id: 'A3', name: "The Hollow Ronin's sunken shrine", kind: 'arena', centre: [46, 133], y: 46, pad: r(30, 117, 62, 149), boss: 'hollowRonin' },
    { id: 'gate', name: 'The great stair and the temple gate', kind: 'gate', centre: [43, 216], y: 62, pad: r(34, 205, 52, 227) },
    { id: 'A4', name: "The Shogun's hilltop temple", kind: 'temple', centre: [0, 244], y: 72, pad: r(-22, 216, 22, 272), annex: [r(22, 216, 30, 226)], boss: 'shogun' },
  ],
  paths: [
    {
      id: 'grove',
      name: 'the bamboo road',
      width: 3.6,
      points: grovePath(),
    },
    {
      id: 'toll-road',
      name: 'the toll road and its bridge',
      width: 3.6,
      points: [
        GROVE_END,
        [38, 5, -156],
        [34, 6, -145],
        [16, 6, -145],
      ],
    },
    { id: 'A1-floor', name: 'through the toll camp', width: 3, points: [[16, 6, -145], [0, 6, -140], [0, 6, -124]] },
    {
      id: 'gate-stairs',
      name: 'the torii-gated stairs',
      width: 3,
      stairs: true,
      torii: 6,
      points: [
        [0, 6, -124],
        [-20, 6, -118],
        [-38, 6, -118], // v0.6: ≥ 5 m straight along the stair cut's axis before its foot (the seal stands there)
        [-38, 6, -114],
        [-38, 14, -92],
      ],
    },
    { id: 'alley', name: 'the shrine alley', width: 3, points: [[-38, 14, -92], [-38, 14, -78]] },
    { id: 'pond-stairs', name: 'the stairs to the pond', width: 3, stairs: true, torii: 5, points: [[-38, 14, -78], [-38, 21, -62]] },
    {
      id: 'pond-crossing',
      name: 'the arched bridge, the island, the stepping stones',
      width: 2.4,
      points: [
        [-38, 21, -62],
        [-30, 21, -62],
        [-30, 21.5, -47],
        [-30, 22, -38],
        [-30, 21, -31.5],
        [-30, 20.35, -28.5],
        [-30, 20.35, -25.3],
        [-30, 20.35, -22.1],
        [-30, 20.35, -18.9],
        [-30, 21, -15.5],
      ],
    },
    { id: 'court-stairs', name: 'the court stairs', width: 3, stairs: true, torii: 0, points: [[-30, 21, -15.5], [-30, 24, -2]] },
    { id: 'A2-floor', name: 'across the lantern court', width: 3, points: [[-30, 24, -2], [-20, 24, 15], [-11, 24, 30]] },
    {
      id: 'thousand-gates',
      name: 'the thousand gates',
      width: 2.6,
      torii: 3.5,
      points: [
        [-11, 24, 30],
        [-6, 26, 45],
        [5, 29, 58],
        [22, 32, 70],
        [41, 36, 86],
      ],
    },
    { id: 'ravine', name: 'the slot ravine', width: 3, points: [[41, 36, 86], [41, 36, 95.5]] },
    { id: 'shrine-stairs', name: 'the shrine stairs (out of the cut)', width: 3, stairs: true, torii: 0, points: [[41, 36, 95.5], [41, 46, 117]] },
    { id: 'A3-floor', name: 'through the sunken shrine', width: 3, points: [[41, 46, 117], [46, 46, 133], [46, 46, 149]] },
    {
      id: 'great-stair',
      name: 'the great stair',
      width: 4,
      stairs: true,
      points: [
        [46, 46, 149],
        [40, 47, 160],
        [40, 47, 166],
        [40, 62, 205],
      ],
    },
    { id: 'temple-gate', name: 'through the temple gate', width: 4, points: [[40, 62, 205], [40, 62, 214], [48, 62, 224], [48, 62, 230]] },
    { id: 'upper-stair', name: 'the upper stair', width: 4, stairs: true, points: [[48, 62, 230], [26, 72, 230]] },
    { id: 'A4-floor', name: 'the temple court and the great hall', width: 4, points: [[26, 72, 230], [0, 72, 230], [0, 72, 246], [0, 72, 258]] },
  ],
  river: {
    width: 10,
    points: [
      [70, 65, 236], // the spring below the hilltop (≤ 10° to the first fall's lip)
      [76, 60, 200],
      [76.4, 55.7, 198.6], // fall 4.3
      [80, 55.5, 165], // ≥ 8.5 m over the A3 shelf above its containment fall (v0.5)
      [80.3, 44, 163.5], // fall 11.5 (the great stair's lower band)
      [84, 44, 132], // past the sunken shrine
      [78, 43, 106],
      [77.4, 34, 104.6], // fall 9 (A3 → A2 upper band)
      [72, 34, 92], // a level leg above the A2 containment fall (v0.5)
      [56, 34, 66],
      [52, 34, 58],
      [51.2, 23.5, 56.7], // fall 10.5 (A3 → A2 lower band)
      [46, 23, 46],
      [32, 22.5, 22],
      [12, 20.5, -20],
      [-2, 20, -38], // into the mirror pond (still water, surface 20)
      [-12, 20, -56], // the spill over the pond's lip
      [-11.4, 8, -57.4], // fall 12
      [0, 7, -78],
      [19, 6, -105],
      [26, 4.5, -140], // under the toll camp's bridge (deck 6 + 0.4)
      // (layout v0.8, the terrain coder's course: the river runs INSIDE the bamboo valley beside the road, 5 m wide,
      // and crosses it three times)
      [28, 4.4, -152], [32, 4.3, -166], [37, 4.15, -180], [45, 4.0, -193], [54, 3.8, -203],
      [63.47, 3.5, -210.63], // (iii) the ford: the road dips over the paving
      [70, 3.4, -216], [73, 3.3, -228], [72, 3.2, -242], [70, 3.1, -256], [69, 3.0, -266], // +X of the road, outside the glade
      [66, 2.9, -272], [62, 2.8, -279],
      [52.67, 2.7, -277.8], // (ii) the stepping stones
      [44, 2.6, -282], [38, 2.5, -292], [36, 2.4, -302], [38, 2.3, -314], [44, 2.2, -326], [52, 2.1, -337], [56, 2.0, -348], [56.5, 1.9, -357],
      [59.19, 1.75, -363.56], // (i) the plank bridge (deck 3.0)
      [64, 1.6, -370], [67, 1.4, -385], [68.5, 1.2, -400], [69.5, 0.9, -418],
      [69.5, 0.6, -434], // the gate's grated water arch (x 68…71)
      [69.5, 0.4, -447], [69.5, 0.3, -460], // a closed culvert to the level's edge
    ],
    falls: [
      { at: 1, drop: 4.3 },
      { at: 3, drop: 11.5 },
      { at: 6, drop: 9 },
      { at: 10, drop: 10.5 },
      { at: 16, drop: 12 },
    ],
  },
  pond: { centre: [-30, -38], rx: 30, rz: 22, surfaceY: 20, depth: 2, island: { centre: [-30, -38], r: 9, topY: 22 }, spill: 16 },
  groups: [
    // the grove's lone scouts: unaware, looking down the path (the first one is in the opening frame, 24 m ahead)
    { id: 14, stop: 'spawn', name: 'the first scout and the first ambush', at: [66, -370], members: ['bandit', 'bandit', 'bandit'] },
    { id: 16, stop: 'spawn', name: 'the road patrol', at: [50, -310], members: ['bandit', 'bandit'] },
    { id: 1, stop: 'camp', name: 'round the fire', at: [52, -262], members: ['bandit', 'bandit', 'bandit', 'bandit'], sit: true },
    { id: 17, stop: 'camp', name: 'the ford ambush', at: [54, -218], members: ['bandit', 'bandit', 'bandit'] },
    { id: 2, stop: 'A1', name: 'the bridge toll', at: [38, -152], members: ['bandit', 'bandit', 'archer'] },
    { id: 10, stop: 'A1', name: "the Bandit King's henchmen", at: [0, -140], members: ['bandit', 'bandit', 'bandit', 'bandit'], arena: true },
    { id: 13, stop: 'stairs', name: 'the stair-foot watch', at: [-24, -118], members: ['bandit', 'bandit'] },
    { id: 3, stop: 'stairs', name: 'the shrine alley', at: [-38, -85], members: ['bandit', 'bandit', 'bandit'] },
    { id: 4, stop: 'stairs', name: 'the terrace archers', at: [-28, -100], members: ['archer', 'archer'] },
    { id: 11, stop: 'A2', name: "the Empress's guard", at: [-20, 22], members: ['heavy', 'heavy'], arena: true },
    { id: 5, stop: 'gates', name: 'the avenue watch', at: [10, 60], members: ['blade', 'blade', 'blade', 'archer'] },
    { id: 6, stop: 'gates', name: 'the ravine', at: [41, 92], members: ['phantom', 'blade', 'blade'] },
    { id: 12, stop: 'A3', name: "the Ronin's hollow ones", at: [46, 133], members: ['phantom', 'phantom', 'phantom'], arena: true },
    { id: 7, stop: 'gate', name: 'the great stair', at: [41, 162], members: ['blade', 'blade'] },
    { id: 8, stop: 'gate', name: 'the temple gate', at: [42, 216], members: ['blade', 'heavy', 'heavy', 'archer'] },
  ],
  closeQuarters: [
    { name: 'the shrine alley', stop: 'stairs', lane: r(-39.5, -92, -36.5, -78), axis: 'z', wallHeight: 5 },
    { name: 'the slot ravine', stop: 'gates', lane: r(39, 86, 43, 100), axis: 'z', wallHeight: 6 },
    { name: 'the toll camp kick screens', stop: 'A1', lane: r(-10, -151, -7, -144), axis: 'z', wallHeight: 8 },
    { name: 'the lantern court', stop: 'A2', lane: r(-32, 7, -30, 10), axis: 'x', wallHeight: 8 },
    { name: 'the great hall pillars', stop: 'A4', lane: r(-12, 250, -9, 266), axis: 'z', wallHeight: 6 },
  ],
  bells: [
    { stop: 'A1', at: [0, -128.5] },
    { stop: 'A2', at: [-11.5, 26.6] },
    { stop: 'A3', at: [46.5, 144.5] },
  ],
};

/** A stop by id (throws when missing). */
export function stop(id: string): AscentStop {
  const s = ASCENT.stops.find((st) => st.id === id);
  if (!s) throw new Error(`no ascent stop ${id}`);
  return s;
}

/** Length of a path's centre line in x/z and its rise (m). */
export function pathLength(p: AscentPath): { length: number; rise: number } {
  let length = 0;
  for (let i = 1; i < p.points.length; i++) length += Math.hypot(p.points[i][0] - p.points[i - 1][0], p.points[i][2] - p.points[i - 1][2]);
  return { length, rise: p.points[p.points.length - 1][1] - p.points[0][1] };
}

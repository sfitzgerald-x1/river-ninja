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
    /** Waterfalls: at points[at] the surface drops by `drop` to points[at + 1]. */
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
  /** Shrine bells: one per mini-boss arena, where its boss stands (struck when he falls). */
  bells: { stop: string; at: [number, number] }[];
}

const r = (x0: number, z0: number, x1: number, z1: number): Rect => ({ x0, z0, x1, z1 });

export const ASCENT: AscentLayout = {
  bounds: r(-150, -300, 150, 305),
  stops: [
    { id: 'spawn', name: 'The spawn grove', kind: 'spawn', centre: [60, -250], y: 2, pad: r(57, -253, 63, -247) },
    { id: 'camp', name: 'The sakura camp', kind: 'camp', centre: [40, -195], y: 3, pad: r(30, -205, 50, -185) },
    { id: 'A1', name: "The Bandit King's toll camp", kind: 'arena', centre: [0, -140], y: 6, pad: r(-16, -156, 16, -124), boss: 'banditKing' },
    { id: 'stairs', name: 'The gate stairs and the shrine alley', kind: 'path', centre: [-38, -95], y: 14 },
    { id: 'pond', name: 'The mirror pond', kind: 'pond', centre: [-30, -40], y: 21 },
    { id: 'A2', name: "The Dragon Empress's lantern court", kind: 'arena', centre: [-20, 15], y: 24, pad: r(-37, 0, -3, 30), boss: 'dragonEmpress' },
    { id: 'gates', name: 'The thousand gates', kind: 'path', centre: [20, 70], y: 32 },
    { id: 'A3', name: "The Hollow Ronin's sunken shrine", kind: 'arena', centre: [60, 125], y: 46, pad: r(44, 109, 76, 141), boss: 'hollowRonin' },
    { id: 'gate', name: 'The great stair and the temple gate', kind: 'gate', centre: [27, 212], y: 62, pad: r(18, 205, 36, 219) },
    { id: 'A4', name: "The Shogun's hilltop temple", kind: 'temple', centre: [0, 256], y: 72, pad: r(-22, 228, 22, 284), boss: 'shogun' },
  ],
  paths: [
    {
      id: 'grove',
      name: 'the grove path',
      width: 2.4,
      points: [
        [60, 2, -250],
        [56, 2, -242],
        [63, 2.2, -233],
        [55, 2.4, -224],
        [61, 2.6, -215],
        [52, 2.8, -207],
        [44, 3, -200],
        [40, 3, -195],
      ],
    },
    {
      id: 'toll-road',
      name: 'the toll road and its bridge',
      width: 3,
      torii: 0,
      points: [
        [40, 3, -195],
        [42, 4, -172],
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
        [-38, 6, -112],
        [-38, 14, -90],
      ],
    },
    { id: 'alley', name: 'the shrine alley', width: 3, points: [[-38, 14, -90], [-38, 14, -76]] },
    { id: 'pond-stairs', name: 'the stairs to the pond', width: 3, stairs: true, torii: 7, points: [[-38, 14, -76], [-44, 21, -62]] },
    {
      id: 'pond-crossing',
      name: 'the arched bridge, the island, the stepping stones',
      width: 2.4,
      points: [
        [-44, 21, -62],
        [-30, 21, -63],
        [-30, 21.5, -49],
        [-30, 22, -40],
        [-30, 22, -31],
        [-30, 20.35, -28],
        [-30, 20.35, -25.5],
        [-30, 20.35, -23],
        [-30, 20.35, -20.5],
        [-30, 21, -17],
      ],
    },
    { id: 'court-stairs', name: 'the court stairs', width: 3, stairs: true, torii: 0, points: [[-30, 21, -17], [-22, 24, -1]] },
    { id: 'A2-floor', name: 'across the lantern court', width: 3, points: [[-22, 24, -1], [-20, 24, 15], [-20, 24, 30]] },
    {
      id: 'thousand-gates',
      name: 'the thousand gates',
      width: 2.6,
      stairs: true,
      torii: 3.5,
      points: [
        [-20, 24, 30],
        [-12, 26, 45],
        [5, 29, 58],
        [22, 32, 70],
        [36, 36, 86],
      ],
    },
    { id: 'ravine', name: 'the slot ravine', width: 3, points: [[36, 36, 86], [41, 38, 93], [46, 40, 100]] },
    { id: 'shrine-stairs', name: 'the shrine stairs', width: 3, stairs: true, torii: 0, points: [[46, 40, 100], [56, 46, 109]] },
    { id: 'A3-floor', name: 'through the sunken shrine', width: 3, points: [[56, 46, 109], [60, 46, 125], [60, 46, 141]] },
    {
      id: 'great-stair',
      name: 'the great stair',
      width: 4,
      stairs: true,
      points: [
        [60, 46, 141],
        [48, 47, 157],
        [40, 47, 166],
        [30, 62, 205],
      ],
    },
    { id: 'temple-gate', name: 'through the temple gate', width: 4, points: [[30, 62, 205], [27, 62, 212], [22, 62, 218]] },
    { id: 'upper-stair', name: 'the upper stair', width: 4, stairs: true, points: [[22, 62, 218], [8, 72, 232]] },
    { id: 'A4-floor', name: 'the temple court and the great hall', width: 4, points: [[8, 72, 232], [0, 72, 245], [0, 72, 256], [0, 72, 268]] },
  ],
  river: {
    width: 10,
    points: [
      [70, 66, 236], // the spring below the hilltop
      [80, 60, 200],
      [86, 50, 162],
      [84, 46, 132], // the cascade past the sunken shrine
      [75, 38, 100],
      [55, 30, 62],
      [32, 25, 22],
      [12, 20, -20],
      [-2, 20, -38], // into the mirror pond (still water, surface 20)
      [-12, 20, -58], // the spill over the pond's lip
      [0, 8, -75],
      [15, 7, -105],
      [26, 5, -140], // under the toll camp's bridge
      [20, 3, -190],
      [12, 1.5, -240],
      [5, 0.5, -305],
    ],
    falls: [
      { at: 1, drop: 6 },
      { at: 2, drop: 3 },
      { at: 9, drop: 12 },
    ],
  },
  pond: { centre: [-30, -40], rx: 30, rz: 22, surfaceY: 20, depth: 2, island: { centre: [-30, -40], r: 9, topY: 22 }, spill: 9 },
  groups: [
    { id: 1, stop: 'camp', name: 'round the fire', at: [40, -192], members: ['bandit', 'bandit', 'bandit', 'bandit'], sit: true },
    { id: 2, stop: 'A1', name: 'the bridge toll', at: [36, -150], members: ['bandit', 'bandit', 'archer'] },
    { id: 10, stop: 'A1', name: "the Bandit King's henchmen", at: [0, -140], members: ['bandit', 'bandit', 'bandit', 'bandit'], arena: true },
    { id: 3, stop: 'stairs', name: 'the shrine alley', at: [-38, -83], members: ['bandit', 'bandit', 'bandit'] },
    { id: 4, stop: 'stairs', name: 'the terrace archers', at: [-30, -100], members: ['archer', 'archer'] },
    { id: 11, stop: 'A2', name: "the Empress's guard", at: [-20, 22], members: ['heavy', 'heavy'], arena: true },
    { id: 5, stop: 'gates', name: 'the avenue watch', at: [10, 60], members: ['blade', 'blade', 'blade', 'archer'] },
    { id: 6, stop: 'gates', name: 'the ravine', at: [42, 95], members: ['phantom', 'blade', 'blade'] },
    { id: 12, stop: 'A3', name: "the Ronin's hollow ones", at: [60, 125], members: ['phantom', 'phantom', 'phantom'], arena: true },
    { id: 7, stop: 'gate', name: 'the great stair', at: [40, 180], members: ['blade', 'blade', 'blade'] },
    { id: 8, stop: 'gate', name: 'the temple gate', at: [27, 212], members: ['heavy', 'heavy', 'archer'] },
  ],
  closeQuarters: [
    { name: 'the shrine alley', stop: 'stairs', lane: r(-39.5, -90, -36.5, -76), axis: 'z', wallHeight: 5 },
    { name: 'the slot ravine', stop: 'gates', lane: r(39, 88, 43, 100), axis: 'z', wallHeight: 5.5 },
    { name: 'the toll camp crate wall', stop: 'A1', lane: r(-14, -153, -11, -141), axis: 'z', wallHeight: 4.5 },
    { name: 'the lantern court', stop: 'A2', lane: r(-34, 4, -31, 26), axis: 'z', wallHeight: 4.5 },
    { name: 'the great hall pillars', stop: 'A4', lane: r(-12, 262, -9, 280), axis: 'z', wallHeight: 6 },
  ],
  bells: [
    { stop: 'A1', at: [0, -146] },
    { stop: 'A2', at: [-20, 20] },
    { stop: 'A3', at: [60, 130] },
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

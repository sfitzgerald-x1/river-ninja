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
  /** A group of its own that belongs to a fort without joining its boss's squad: `EnemySpawn.fortId`. It lives and dies with the fort
   *  (`fortGroups`, src/game/runSave.ts): back with every return while the boss stands, gone for good when he falls. The King's fort archers
   *  also obey his hold (`bossHoldsAlliesAt`); the bandits of the stair-foot watch do not know it and fight as any others. */
  fort?: number;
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
export const SPAWN_GATE = { x0: 56, x1: 68, z0: -435, z1: -433, top: 12.1, arch: { x0: 68, x1: 71 } } as const; // (top: 22.1 m — 1.5 m over the reach rule's margin from the toe)
/** The road's three river crossings (cut 1A-2), by road distance from the spawn: a plank bridge, stepping stones just
 *  before the glade, a paved ford (ambush 2). */
export const CROSSINGS = {
  bridge: { s: 61, x: 58.23, z: -363.56 },
  stones: { s: 155, x: 53.35, z: -277.8 },
  ford: { s: 223, x: 62.4, z: -210 },
} as const;
/** ROUNDED PATHS (the user: "the paths … are too angular on the turns"): a path's centreline is a Catmull-Rom spline
 *  through its control points, sampled ≤ 2 m along curves (≤ 6 m on straights), so no turn shows a corner; heights are
 *  interpolated linearly per control segment. The ends are the control ends (paths still chain). */
export function spline(ctrl: [number, number, number][], before?: [number, number, number], after?: [number, number, number]): [number, number, number][] {
  const q = (v: number) => Math.round(v * 100) / 100;
  // `before`: the previous path's second-to-last control, so a path that continues another starts on its tangent
  const P = (i: number) => (i < 0 && before ? before : i >= ctrl.length && after ? after : ctrl[Math.max(0, Math.min(ctrl.length - 1, i))]);
  const out: [number, number, number][] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = P(i - 1);
    const p1 = P(i);
    const p2 = P(i + 1);
    const p3 = P(i + 2);
    const L = Math.hypot(p2[0] - p1[0], p2[2] - p1[2]);
    // straight (the neighbours continue the line): fewer samples
    const turn = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
      const h1 = Math.atan2(b[0] - a[0], b[2] - a[2]);
      const h2 = Math.atan2(c[0] - b[0], c[2] - b[2]);
      const d = Math.abs(h2 - h1);
      return Math.min(d, 2 * Math.PI - d);
    };
    const straight = ((i === 0 && !before) || turn(p0, p1, p2) < 0.01) && ((i + 2 >= ctrl.length && !after) || turn(p1, p2, p3) < 0.01);
    const n = Math.max(1, Math.ceil(L / (straight ? 5.5 : 1.6)));
    for (let s = 0; s < n; s++) {
      const t = s / n;
      const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
      out.push([q(cr(p0[0], p1[0], p2[0], p3[0])), q(p1[1] + (p2[1] - p1[1]) * t), q(cr(p0[2], p1[2], p2[2], p3[2]))]);
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}
/** The control splines the meandered paths wander about (the validator measures the wander against them). */
export const PATH_BASE: Record<string, [number, number, number][]> = {};
/** The arc intervals (m along the base spline) where a path's wander is held at zero (fixed features). */
export const PATH_FIXED: Record<string, [number, number][]> = {};

/** A NATURAL MEANDER on a sampled centreline (the user: "I want it to meander a bit so it looks natural"): a lateral
 *  wander of ≈ ±1 m (three sines of incommensurate wavelengths 9.7 / 15.3 / 23.1 m, phases from the path's id: the same
 *  on every seed, so the terrain benches one centreline), faded to zero over 6 m before every fixed feature (the ends,
 *  `fixed` arc intervals: a bridge deck, a crossing), damped where it would bend tighter than `minR`, then resampled
 *  ≤ 2 m. */
export function meander(id: string, pts: [number, number, number][], minR: number, fixed: [number, number][] = [], densify = false): [number, number, number][] {
  // (sampled ≤ 1.6 m before the wander, so the wandered line keeps ≤ 2 m between points)
  const dense0: [number, number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [a, c] = [pts[i - 1], pts[i]];
    const n = densify ? Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[2] - a[2]) / 1.6)) : 1;
    for (let j = 1; j < n; j++) dense0.push([Math.round((a[0] + ((c[0] - a[0]) * j) / n) * 100) / 100, Math.round((a[1] + ((c[1] - a[1]) * j) / n) * 100) / 100, Math.round((a[2] + ((c[2] - a[2]) * j) / n) * 100) / 100]);
    dense0.push(c);
  }
  pts = dense0;
  PATH_BASE[id] = pts;
  if (pts.length < 3) return pts;
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const ph = [0, 1, 2].map((i) => (((h >>> (i * 9)) & 511) / 511) * Math.PI * 2);
  const s: number[] = [0];
  for (let k = 1; k < pts.length; k++) s.push(s[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]));
  const L = s[s.length - 1];
  const intervals: [number, number][] = [[-1, 0], [L, L + 1], ...fixed];
  const fade = (x: number) => Math.min(1, ...intervals.map(([a, b]) => (x < a ? (a - x) / 6 : x > b ? (x - b) / 6 : 0)));
  // wavelengths scale with the radius rule (a sine of amplitude A, wavelength λ bends at radius λ² / (4π² A)): 17 / 23 /
  // 31 m on a road (minR 8), ≈ 13 / 18 / 24 m on a narrow path (minR 5)
  const kw = Math.sqrt(minR / 8);
  const wave = (x: number) => 0.5 * Math.sin((2 * Math.PI * x) / (17.3 * kw) + ph[0]) + 0.45 * Math.sin((2 * Math.PI * x) / (23.1 * kw) + ph[1]) + 0.4 * Math.sin((2 * Math.PI * x) / (31.4 * kw) + ph[2]);
  const normal = (k: number) => {
    const a = pts[Math.max(0, k - 1)];
    const b = pts[Math.min(pts.length - 1, k + 1)];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    return [(b[2] - a[2]) / l, -(b[0] - a[0]) / l];
  };
  let amp = pts.map((_, k) => fade(s[k]));
  const q = (v: number) => Math.round(v * 100) / 100;
  const build = () =>
    pts.map((p, k) => {
      const [nx, nz] = normal(k);
      const o = wave(s[k]) * amp[k];
      return [q(p[0] + nx * o), p[1], q(p[2] + nz * o)] as [number, number, number];
    });
  let out = build();
  // damp the wander where the bend would be tighter than minR (a few passes, spreading the damping to neighbours)
  for (let pass = 0; pass < 16; pass++) {
    let bad = false;
    const next = amp.slice();
    for (let k = 1; k + 1 < out.length; k++) {
      const [a, b, c] = [out[k - 1], out[k], out[k + 1]];
      const h1 = Math.atan2(b[0] - a[0], b[2] - a[2]);
      const h2 = Math.atan2(c[0] - b[0], c[2] - b[2]);
      let d = Math.abs(h2 - h1);
      if (d > Math.PI) d = 2 * Math.PI - d;
      const seg = (Math.hypot(b[0] - a[0], b[2] - a[2]) + Math.hypot(c[0] - b[0], c[2] - b[2])) / 2;
      const R = d < 1e-9 ? Infinity : seg / d;
      if (R < minR || d > (14.5 * Math.PI) / 180) bad = true;
      if (R < minR || d > (14.5 * Math.PI) / 180) for (let j = Math.max(0, k - 2); j <= Math.min(out.length - 1, k + 2); j++) next[j] = Math.min(next[j], amp[j] * 0.8);
    }
    if (!bad) break;
    amp = next;
    out = build();
  }
  PATH_FIXED[id] = intervals.filter(([a, b]) => b > 0 && a < L);
  return out;
}

/** The road from the gate to where the valley opens at the river (z −163), as spline controls: the straight, downhill
 *  first leg from the spawn's rise through the plank bridge, one S-bend through the bamboo, the glade (past the fire on its
 *  +X side), and on, winding, to the reveal. */
const GROVE_CTRL: [number, number, number][] = [
  [62.19, 10, -432.9], [62, 10, -425], [60.32, 6.44, -397.55], [58.63, 3, -370.1], [58.23, 3.03, -363.56], [57.85, 3.05, -357],
  [58.9, 3.07, -350.5], [62, 3.1, -344.5], [63.6, 3.12, -338.5], [62.6, 3.15, -332.5], [59.5, 3.18, -327], [55, 3.2, -321.5],
  [50.6, 3.24, -315.5], [47.6, 3.27, -309], [46.6, 3.3, -302], [47.4, 3.33, -295.5], [49.4, 3.36, -289], [51.6, 3.39, -283],
  [53.6, 3.41, -277], [56.6, 3.45, -269.5], [58.2, 3.48, -261.5], [58.4, 3.53, -253.5], [59.6, 3.71, -240], [62.6, 3.96, -226],
  [62.4, 4.2, -210], [57.4, 4.42, -196], [49.6, 4.63, -182], [43.6, 4.7, -171.5], [42, 4.8, -163],
];
function grovePath(): [number, number, number][] {
  // (its end runs on into the toll road's first control: one tangent across the join)
  const sp = spline(GROVE_CTRL, undefined, [42.6, 5.1, -157.5]);
  // fixed: the plank bridge's straight deck (the road over it, z −370 … −357) and the stepping stones' and the ford's
  // crossing points (± 3 m): the wander fades out before them
  const arc: number[] = [0];
  for (let k = 1; k < sp.length; k++) arc.push(arc[k - 1] + Math.hypot(sp[k][0] - sp[k - 1][0], sp[k][2] - sp[k - 1][2]));
  const sAt = (z: number) => arc[sp.findIndex((p) => p[2] >= z)];
  const fixed: [number, number][] = [
    // the spawn frame's straight stretch — the road at the feet to just past the first scout (24 m), whom the spawn
    // camera must see clear of the canes — and the plank bridge's straight deck with its approach; the first leg between
    // wanders like the rest (cut 1A-2b: "all paths should have a bit of this meandering")
    [0, 30],
    [sAt(-374), sAt(-357)],
    [sAt(-280.8), sAt(-274.8)],
    [sAt(-213), sAt(-207)],
  ];
  return meander('grove', sp, 8.5, fixed, true);
}
const GROVE_END = grovePath()[grovePath().length - 1];
// the toll road continues the grove road's tangent and swings west onto the toll bridge's axis (z −145) by its end at
// x 35.5 (radius ≥ 8.7 m)
const TOLL_BASE = spline([GROVE_END, [42.6, 5.1, -157.5], [41.6, 5.5, -151.8], [38.5, 5.85, -147.2], [33.5, 6, -145], [26, 6, -145], [16, 6, -145]], GROVE_CTRL[GROVE_CTRL.length - 2]);
/** Arc length along a sampled path where it first reaches x ≤ `x`. */
function arcAtX(pts: [number, number, number][], x: number): number {
  let s = 0;
  for (let k = 1; k < pts.length; k++) {
    s += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]);
    if (pts[k][0] <= x) return s;
  }
  return s;
}


/** THE SEASONS BY LEG (the user: "in the first level, sakuras should be all we see, as it is springish weather — when we
 *  ascend its a sakura forest giving way to a summer forrest. Then, on the 3rd leg, maple with orange and red as the
 *  trees are turning, finally just bamboo and snow when approaching the shogun"). Each leg lists its paths and the tree
 *  decor allowed in it ({ kind, tag? }: no tag = any untagged tree of that kind). A tree belongs to the leg of the path
 *  nearest to it. */
export interface LegTree {
  kind: string;
  tag?: string;
}
export interface Leg {
  id: string;
  season: 'spring' | 'spring-summer' | 'autumn' | 'winter';
  paths: string[];
  trees: LegTree[];
}
export const LEGS: Leg[] = [
  { id: 'leg 1: the bamboo road', season: 'spring', paths: ['grove', 'toll-road', 'A1-floor', 'fort-shrine', 'A1-court'], trees: [{ kind: 'bamboo' }, { kind: 'bamboo', tag: 'cane' }, { kind: 'bamboo', tag: 'young' }, { kind: 'blossom' }, { kind: 'blossom', tag: 'great-tree' }] },
  { id: 'leg 2: sakura into summer', season: 'spring-summer', paths: ['gate-stairs', 'alley', 'pond-stairs', 'pond-crossing', 'court-stairs', 'A2-floor'], trees: [{ kind: 'blossom' }, { kind: 'blossom', tag: 'great-tree' }, { kind: 'maple', tag: 'summer' }, { kind: 'pine', tag: 'cedar' }] },
  { id: 'leg 3: the turning maples', season: 'autumn', paths: ['thousand-gates', 'ravine', 'shrine-stairs', 'A3-floor'], trees: [{ kind: 'maple' }, { kind: 'maple', tag: 'shrub' }] },
  { id: 'leg 4: bamboo in the snow', season: 'winter', paths: ['great-stair', 'temple-gate', 'upper-stair', 'A4-floor'], trees: [{ kind: 'bamboo' }, { kind: 'bamboo', tag: 'cane' }] },
];
/** The snow (Backdrop.snow): it starts at the end of leg 3 (the sunken shrine's shelf) and is full on the great stair
 *  before the temple forecourt (world heights, m). */
export const SNOW = { line: 47, full: 61 } as const; // (the terrain coder's heights: the shrine at 46, the gate plaza at 62)
/** The leg a point belongs to: the leg of the nearest layout path. */
export function legAt(x: number, z: number, layout: AscentLayout = ASCENT): Leg | null {
  let best: { d: number; leg: Leg | null } = { d: Infinity, leg: null };
  for (const leg of LEGS)
    for (const id of leg.paths) {
      const p = layout.paths.find((q) => q.id === id);
      if (!p) continue;
      for (let k = 1; k < p.points.length; k++) {
        const [ax, , az] = p.points[k - 1];
        const [bx, , bz] = p.points[k];
        const dx = bx - ax;
        const dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
        if (d < best.d) best = { d, leg };
      }
    }
  return best.leg;
}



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
      // (the wander fades out on the bridge deck: x 16 … 34)
      points: meander('toll-road', TOLL_BASE, 8, [[arcAtX(TOLL_BASE, 37), Infinity]]),
    },
    // through the fort (held: every bend is the court's own): in at the gatehouse and north along the court's east side
    { id: 'A1-floor', name: "through the King's ruined fort", width: 3, points: meander('A1-floor', spline([[16, 6, -145], [14.32, 6, -144.78], [12.75, 6, -144.13], [11.4, 6, -143.1], [10.37, 6, -141.75], [9.72, 6, -140.18], [9.5, 6, -138.5]]), 5, [[0, 1000]]) },
    // the spur to the Fort shrine (the lead's ruling, option A): from the court's east side through the stockade's south gap
    // and the barracks' door to the shrine in its west room — out and back (the player touches the shrine on his way in)
    { id: 'fort-shrine', name: 'the spur to the Fort shrine', width: 2, points: [[9.5, 6, -138.5], [10, 6, -143], [10.5, 6, -151], [3, 6, -153], [0, 6, -154.6], [0, 6, -157.9], [-4, 6, -158.4], [-9.4, 6, -158.6], [-4, 6, -158.4], [0, 6, -157.9], [0, 6, -154.6], [3, 6, -153], [10.5, 6, -151], [10, 6, -143], [9.5, 6, -138.5]] },
    { id: 'A1-court', name: "across the King's court to the north breach", width: 3, points: meander('A1-court', spline([[9.5, 6, -138.5], [9.5, 6, -136], [9.5, 6, -133.5], [9.28, 6, -131.82], [8.63, 6, -130.25], [7.6, 6, -128.9], [6.25, 6, -127.87], [4.68, 6, -127.22], [3.0, 6, -127.0], [0.5, 6, -127], [-2, 6, -127]]), 5, [[0, 1000]]) },
    {
      id: 'gate-stairs',
      name: 'the torii-gated stairs',
      width: 3,
      stairs: true,
      torii: 6,
      points: [
        // out through the fort's north breach, along the north ditch's outer berm, round the west ditch onto the stair
        // cut's axis (the terrain coder's FORT_BLUFF line): ≥ 5.5 m straight on that axis before its foot (the seal)
        [-2, 6, -127],
        [-2, 6, -110],
        [-33, 6, -110],
        [-38, 6, -119.5],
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
    { id: 'A2-floor', name: 'across the lantern court', width: 3, points: spline([[-30, 24, -2], [-20, 24, 15], [-11, 24, 30]], undefined, [-6, 26, 45]) /* (rounded, no wander: it threads the court's pillars) */ },
    {
      id: 'thousand-gates',
      name: 'the thousand gates',
      width: 2.6,
      torii: 3.5,
      // (not respline'd yet: the avenue's ramps, the A2 exit's seal and the terrain's stair cut follow these points —
      // it snakes with the next cut, agreed with the terrain coder)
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
    { id: 'A3-floor', name: 'through the sunken shrine', width: 3, points: meander('A3-floor', spline([[41, 46, 117], [46, 46, 133], [46, 46, 149]]), 5, [], true) },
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
    { id: 'temple-gate', name: 'through the temple gate', width: 4, points: meander('temple-gate', spline([[40, 62, 205], [40, 62, 209], [41, 62, 213.5], [43.4, 62, 218], [46.4, 62, 222.4], [47.8, 62, 226.6], [48, 62, 230]]), 8, [], true) },
    { id: 'upper-stair', name: 'the upper stair', width: 4, stairs: true, points: [[48, 62, 230], [26, 72, 230]] },
    { id: 'A4-floor', name: 'the temple court and the great hall', width: 4, points: meander('A4-floor', spline([[26, 72, 230], [12, 72, 230], [5.9, 72, 231.6], [1.6, 72, 235.9], [0, 72, 242], [0, 72, 258]]), 8, [], true) },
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
      [19.22, 3.4, -106.48], // the A1 cascade (2.6 m, declared: the terrain coder's — the riffle's curved course made kerbs)
      // (the terrain coder's wading reach, 590bc8b: after the A1 riffle the river runs 0.35 m deep along the camp pad's
      // east edge — surface 3.4 under the floor at 6: a 2.6 m bank, no deep water — then down the bamboo valley)
      [21.5, 3.4, -122], [21.5, 3.4, -137.2], [21.5, 3.4, -138.2], [21.5, 3.4, -142.7], [21.5, 3.4, -143.2], [21.5, 3.4, -146.8], [21.5, 3.4, -147.3], [21.5, 3.4, -152], [20, 3.4, -155], [20, 3.39, -158], // (the A1 wading reach; the bridge at z −145)
      [29, 3.35, -166], [31.5, 3.3, -180], [45, 3.25, -193], [54, 3.2, -203],
      [62.4, 3.15, -210], // (iii) the ford: the road dips over the paving
      [70, 3.1, -216], [73, 3.05, -228], [72, 3.0, -242], [70, 2.97, -256], [70, 2.94, -266], // +X of the road, outside the glade
      [69, 2.9, -275], [62, 2.8, -282],
      [53.35, 2.7, -277.8], // (ii) the stepping stones
      [44, 2.6, -282], [38, 2.5, -292], [36, 2.4, -302], [38, 2.3, -314], [44, 2.2, -326], [46, 2.1, -340], [48, 2.0, -352], [52, 1.85, -361.5], // (1A-2b, the terrain coder's course: it crosses the road square, west → east)
      [58.23, 1.75, -363.56], // (i) the plank bridge (deck 3.0)
      [64, 1.65, -365.5], [68, 1.5, -373], [68.5, 1.4, -385], [71.5, 1.2, -400], [72, 0.9, -418],
      [69.5, 0.6, -434], // the gate's grated water arch (x 68…71)
      [69.5, 0.4, -447], [69.5, 0.3, -460], // a closed culvert to the level's edge
    ],
    falls: [
      { at: 1, drop: 4.3 },
      { at: 3, drop: 11.5 },
      { at: 6, drop: 9 },
      { at: 10, drop: 10.5 },
      { at: 16, drop: 12 },
      { at: 19, drop: 2.6 }, // the A1 cascade
    ],
  },
  pond: { centre: [-30, -38], rx: 30, rz: 22, surfaceY: 20, depth: 2, island: { centre: [-30, -38], r: 9, topY: 22 }, spill: 16 },
  groups: [
    // the grove's lone scouts: unaware, looking down the path (the first one is in the opening frame, 24 m ahead)
    { id: 14, stop: 'spawn', name: 'the first scout', at: [60, -400], members: ['bandit'] },
    { id: 15, stop: 'spawn', name: 'the first ambush', at: [66, -343], members: ['bandit', 'bandit'] },
    { id: 16, stop: 'spawn', name: 'the road patrol', at: [50, -310], members: ['bandit', 'bandit'] },
    { id: 1, stop: 'camp', name: 'round the fire', at: [52, -262], members: ['bandit', 'bandit', 'bandit', 'bandit'], sit: true },
    { id: 17, stop: 'camp', name: 'the ford ambush', at: [54, -218], members: ['bandit', 'bandit', 'bandit'] },
    // THE TOLL-ROAD KEEPER (the teaching heavy: the user — "one along the path before fighting her to familiarize the
    // player"; the lead's ruling iv): one blue heavy ALONE on the reveal's bank clearing, the terrain coder's levelled yard
    // (KEEPER_YARD_RECT), 51 m of road before the camp's gate — the bridge and the fort over his shoulder
    { id: 18, stop: 'A1', name: 'the toll-road keeper', at: [45.1, -173.7], members: ['heavy'] },
    { id: 2, stop: 'A1', name: 'the fort archers', at: [0, -140], members: ['archer', 'archer', 'archer'], fort: 1 },
    { id: 10, stop: 'A1', name: "the Bandit King's henchmen", at: [0, -140], members: ['bandit', 'bandit', 'bandit'], arena: true },
    { id: 13, stop: 'stairs', name: 'the stair-foot watch', at: [-22, -110], members: ['bandit', 'bandit'], fort: 1 }, // (the King's: gone for good when he falls, he returns beside them)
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
export function stop(id: string, layout: AscentLayout = ASCENT): AscentStop {
  const s = layout.stops.find((st) => st.id === id);
  if (!s) throw new Error(`no ascent stop ${id}`);
  return s;
}

/** Length of a path's centre line in x/z and its rise (m). */
export function pathLength(p: AscentPath): { length: number; rise: number } {
  let length = 0;
  for (let i = 1; i < p.points.length; i++) length += Math.hypot(p.points[i][0] - p.points[i - 1][0], p.points[i][2] - p.points[i - 1][2]);
  return { length, rise: p.points[p.points.length - 1][1] - p.points[0][1] };
}

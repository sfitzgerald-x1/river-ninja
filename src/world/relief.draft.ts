// DRAFT — the structures coder's CUT 1A-2 layout points (layout v0.8, the splined centreline: spawn on a rise behind
// its gate, the long bamboo valley with the river inside it, three crossings), sent before v0.8 lands on rn/world. The
// terrain is shaped and tested against this copy until `ASCENT` carries the same numbers; then this file is deleted.
import { ASCENT, type AscentLayout } from './ascent/layout';

type P3 = [number, number, number];

/** Catmull-Rom through the controls, sampled ≤ 2 m (the structures coder densifies `ASCENT.paths` the same way). */
export function catmullRom(ctrl: P3[], step = 2): P3[] {
  const out: P3[] = [ctrl[0]];
  for (let k = 0; k + 1 < ctrl.length; k++) {
    const p0 = ctrl[Math.max(0, k - 1)];
    const p1 = ctrl[k];
    const p2 = ctrl[k + 1];
    const p3 = ctrl[Math.min(ctrl.length - 1, k + 2)];
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[2] - p1[2]) / step));
    for (let j = 1; j <= n; j++) {
      const t = j / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([+f(p0[0], p1[0], p2[0], p3[0]).toFixed(2), +f(p0[1], p1[1], p2[1], p3[1]).toFixed(3), +f(p0[2], p1[2], p2[2], p3[2]).toFixed(2)]);
    }
  }
  return out;
}

export const GROVE_CONTROLS: P3[] = [
  [62.19, 10, -432.9], [62, 10, -425], [60.32, 6.44, -397.55], [58.63, 3, -370.1], [58.23, 3.03, -363.56], [57.85, 3.05, -357],
  [58.9, 3.07, -350.5], [62, 3.1, -344.5], [63.6, 3.12, -338.5], [62.6, 3.15, -332.5], [59.5, 3.18, -327], [55, 3.2, -321.5],
  [50.6, 3.24, -315.5], [47.6, 3.27, -309], [46.6, 3.3, -302], [47.4, 3.33, -295.5], [49.4, 3.36, -289], [51.6, 3.39, -283],
  [53.6, 3.41, -277], [56.6, 3.45, -269.5], [58.2, 3.48, -261.5], [58.4, 3.53, -253.5], [59.6, 3.71, -240], [62.6, 3.96, -226],
  [62.4, 4.2, -210], [57.4, 4.42, -196], [49.6, 4.63, -182], [43.6, 4.7, -171.5], [42, 4.8, -163],
];
export const TOLL_CONTROLS: P3[] = [[42, 4.8, -163], [42.6, 5.1, -157.5], [41.6, 5.5, -151.8], [38.5, 5.85, -147.2], [33.5, 6, -145], [26, 6, -145], [16, 6, -145]];
/** The river from under the A1 bridge down the valley to the gate's water arch and the culvert behind it (5 m wide). */
export const VALLEY_RIVER: P3[] = [
  // THE BANDIT KING'S WADING REACH (cut 1, stage 1A): along the camp's east side the river runs 2.6 m under the camp's
  // floor (surface 3.4), 0.4 m deep, against the pad's edge (x ≈ 16.5) — a riffle from (19, 6, −105) down to it
  // (≤ 9°: no fall, no face) — and the valley's river below runs ≈ 1 m lower than before as far as z −275
  [21.5, 3.4, -122], [21.5, 3.4, -140], [19, 3.4, -152], [20, 3.39, -158],
  [32, 3.35, -166], [37, 3.3, -180], [45, 3.25, -193], [54, 3.2, -203],
  [62.4, 3.15, -210.0], // (iii) the ford
  [70, 3.1, -216], [73, 3.05, -228], [72, 3.0, -242], [70, 2.97, -256], [70, 2.94, -266], [69, 2.9, -275], [62, 2.8, -282],
  [53.35, 2.7, -277.8], // (ii) the stepping stones
  [44, 2.6, -282], [38, 2.5, -292], [36, 2.4, -302], [38, 2.3, -314], [44, 2.2, -326], [46, 2.1, -340], [48, 2.0, -352], [52, 1.85, -361.5],
  [58.23, 1.75, -363.56], // (i) the plank bridge — the river crosses the road square (west → east), not along it
  [64, 1.65, -365.5], [68, 1.5, -373], [68.5, 1.4, -385], [71.5, 1.2, -400], [72, 0.9, -418], // (≈ 3 m east of the road bench past the spawn: a planted verge and a wandering lip)
  [69.5, 0.6, -434], // the water arch
  [69.5, 0.4, -447], [69.5, 0.3, -460],
];
/** The valley's declared river crossings (x, z): where the road may meet the water (the three of 1A + the toll bridge). */
export const VALLEY_CROSSINGS: { kind: 'bridge' | 'stones' | 'ford'; x: number; z: number; reach: number }[] = [
  { kind: 'bridge', x: 58.23, z: -363.56, reach: 7 }, // (the deck spans z −369.6 … −357.6)
  { kind: 'stones', x: 53.35, z: -277.8, reach: 6 },
  { kind: 'ford', x: 62.4, z: -210.0, reach: 6 },
  { kind: 'bridge', x: 24, z: -145, reach: 8 }, // (the A1 toll bridge onto the Bandit King's camp, deck at y 6)
];
/**
 * DRAFT — THE LEG-3 RAVINE (the lead's close-quarters ravine before the Ronin's shrine, proposed to the structures
 * coder; delete once ASCENT carries it): the thousand gates end at (22, 70); the ravine runs EAST 14 m in a 3 m
 * kick slot (z 70.5–73.5), turns NORTH at x 39–43 and climbs 20 m to the shrine stairs' foot (95.5) — 4 m wide at the
 * bend, NARROWING to 2.6 m for 10 m (z 78–88: wall kicks), 4 m again at its end. Walls ≥ 7 m (wallHeight).
 */
export const LEG3_RAVINE = {
  gates: [[-11, 24, 30], [-6, 26, 45], [5, 29, 58], [22, 32, 70]] as P3[],
  ravine: [[22, 32, 70], [27, 32.5, 72], [39, 33.4, 72], [41, 33.6, 73], [41, 34.2, 78], [41, 35.2, 88], [41, 36, 95.5]] as P3[],
  lanes: [
    { name: 'the ravine kick run', lane: { x0: 27, z0: 70.5, x1: 39, z1: 73.5 }, axis: 'x' as const, wallHeight: 7 },
    { name: 'the ravine bend', lane: { x0: 39, z0: 70.5, x1: 43, z1: 78 }, axis: 'z' as const, wallHeight: 7 },
    { name: 'the ravine narrows', lane: { x0: 39.7, z0: 78, x1: 42.3, z1: 88 }, axis: 'z' as const, wallHeight: 7 },
    { name: "the ravine's end", lane: { x0: 39, z0: 88, x1: 43, z1: 95.5 }, axis: 'z' as const, wallHeight: 7 },
  ],
};
/**
 * DRAFT — THE TEMPLE GROUND (leg 4; for the structures coder, cut 2): the reference is Kiyomizu-dera's Niōmon — a GRAND
 * OPEN STONE STAIRCASE. The great stair arrives on the east side of a FORECOURT 44 × 26 m (y 62); from its north edge
 * (z 205) an open stair climbs 10 m in 16 m (32°) to the gate-hall terrace (z 221, y 72): a CENTRAL flight 10 m wide
 * (x −5…5), two FLANKING flights 4 m wide (x ±9…±13), and between them stepped RETAINING TERRACES (x ±5…±9: four
 * benches 4 m deep, 2.5 m apart). The terrace holds the GATE HALL 22 × 10 m (z 227…237) with a 6 m apron in front;
 * behind it the COURT 44 × 40 m (z 237…277) with the main hall (30 × 14) at its far side. The court is the last boss's:
 * NOT a hard line — scrambling up beside the stair is an allowed optional line; its edges are soft (terraces falling
 * away; behind it the hilltop's lip and open sky, a kill volume below the drop).
 */
export const LEG4_TEMPLE = {
  forecourt: { centre: [0, 190] as [number, number], y: 62, pad: { x0: -22, z0: 177, x1: 22, z1: 203 } },
  court: { centre: [0, 249] as [number, number], y: 72, pad: { x0: -22, z0: 221, x1: 22, z1: 277 } },
  gateHall: { x0: -11, z0: 227, x1: 11, z1: 237 },
  mainHall: { x0: -15, z0: 263, x1: 15, z1: 277 },
  stair: {
    foot: 205,
    top: 221,
    rise: 10,
    central: { x0: -5, x1: 5 },
    flanks: [{ x0: -13, x1: -9 }, { x0: 9, x1: 13 }],
    /** The retaining terraces between the flights (both sides, x ±5…±9): bench tops, south → north. */
    benches: [
      { z0: 205, z1: 209, y: 64.5 },
      { z0: 209, z1: 213, y: 67 },
      { z0: 213, z1: 217, y: 69.5 },
      { z0: 217, z1: 221, y: 72 },
    ],
  },
  greatStair: [[46, 46, 149], [40, 47, 160], [40, 47, 166], [22, 62, 190]] as P3[],
  templeGate: [[22, 62, 190], [6, 62, 194], [0, 62, 199], [0, 62, 205]] as P3[],
  upperStair: [[0, 62, 205], [0, 72, 221]] as P3[],
  flankWest: [[-11, 62, 205], [-11, 72, 221]] as P3[],
  flankEast: [[11, 62, 205], [11, 72, 221]] as P3[],
  a4Floor: [[0, 72, 221], [0, 72, 240], [0, 72, 262]] as P3[],
};
/** The river's width (m) south of this z (the valley's river: 5 m); north of it the layout's width. */
export const VALLEY_RIVER_FROM_Z = -150;

export function ascent1ADraft(): AscentLayout {
  const L: AscentLayout = structuredClone(ASCENT);
  L.bounds = { ...L.bounds, z0: -460 };
  const spawn = L.stops.find((s) => s.kind === 'spawn')!;
  spawn.centre = [62, -425];
  spawn.y = 10;
  spawn.pad = { x0: 59, z0: -428, x1: 65, z1: -422 };
  spawn.annex = [];
  const camp = L.stops.find((s) => s.kind === 'camp')!;
  camp.centre = [52, -262];
  camp.y = 3.45;
  camp.pad = { x0: 40, z0: -274, x1: 64, z1: -250 };
  const grove = L.paths.find((p) => p.id === 'grove')!;
  grove.width = 3.6;
  grove.points = catmullRom(GROVE_CONTROLS);
  const toll = L.paths.find((p) => p.id === 'toll-road')!;
  toll.points = catmullRom(TOLL_CONTROLS);
  // the river's tail after the A1 bridge runs down the valley beside the road
  const rp = L.river.points;
  const k = rp.findIndex((p) => p[0] === 19 && p[2] === -105);
  L.river.points = [...rp.slice(0, k + 1), ...VALLEY_RIVER];
  for (const g of L.groups) if (g.stop === 'camp') g.at = [52, -259];
  // leg 4: the temple ground (DRAFT, above)
  const gateStop = L.stops.find((s) => s.kind === 'gate');
  const a4 = L.stops.find((s) => s.id === 'A4');
  if (gateStop && a4) {
    gateStop.centre = [...LEG4_TEMPLE.forecourt.centre];
    gateStop.y = LEG4_TEMPLE.forecourt.y;
    gateStop.pad = { ...LEG4_TEMPLE.forecourt.pad };
    a4.centre = [...LEG4_TEMPLE.court.centre];
    a4.y = LEG4_TEMPLE.court.y;
    a4.pad = { ...LEG4_TEMPLE.court.pad };
    a4.annex = [];
    const set = (id: string, pts: P3[]) => {
      const q = L.paths.find((p) => p.id === id);
      if (q) q.points = pts.map((v) => [...v] as P3);
    };
    set('great-stair', LEG4_TEMPLE.greatStair);
    set('temple-gate', LEG4_TEMPLE.templeGate);
    set('upper-stair', LEG4_TEMPLE.upperStair);
    set('A4-floor', LEG4_TEMPLE.a4Floor);
    const up = L.paths.find((p) => p.id === 'upper-stair');
    if (up) up.width = 10;
    // the two flanking flights (open stairs, 4 m)
    L.paths.push({ id: 'temple-stair-west', name: 'the west flight', width: 4, stairs: true, points: LEG4_TEMPLE.flankWest.map((v) => [...v] as P3) } as AscentLayout['paths'][number]);
    L.paths.push({ id: 'temple-stair-east', name: 'the east flight', width: 4, stairs: true, points: LEG4_TEMPLE.flankEast.map((v) => [...v] as P3) } as AscentLayout['paths'][number]);
    for (const cq of L.closeQuarters) if (cq.stop === 'A4') cq.lane = { x0: -12, z0: 248, x1: -9, z1: 262 };
  }
  // leg 3: the ravine (DRAFT, above)
  const gates = L.paths.find((p) => p.id === 'thousand-gates');
  const rav = L.paths.find((p) => p.id === 'ravine');
  if (gates && rav) {
    gates.points = LEG3_RAVINE.gates.map((v) => [...v] as P3);
    rav.points = LEG3_RAVINE.ravine.map((v) => [...v] as P3);
    L.closeQuarters = [...L.closeQuarters.filter((c) => c.name !== 'the slot ravine'), ...LEG3_RAVINE.lanes.map((c) => ({ ...c, stop: 'gates', lane: { ...c.lane } }))];
  }
  return L;
}

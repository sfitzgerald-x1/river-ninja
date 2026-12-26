// DRAFT — the structures coder's CUT 1A-2 layout points (layout v0.8, the splined centreline: spawn on a rise behind
// its gate, the long bamboo valley with the river inside it, three crossings), sent before v0.8 lands on rn/world. The
// terrain is shaped and tested against this copy until `ASCENT` carries the same numbers; then this file is deleted.
import { ASCENT, type AscentLayout } from './ascent/layout';
import { LEG4_JOURNEY, LEG4_ROAD_LOOP } from './relief';
export { LEG4_LOOP_CLEARINGS, LEG4_LOOP_SHELF, LEG4_ROAD_LOOP } from './relief';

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
  // (the gatehouse's footings, z −152 … −147.5 and −142.5 … −138: the course straight along x 21.5, 6.4 m wide beside
  // the two gate towers (8 m at the passage between them), its west edge at x 18.3, clear
  // of the gate towers' faces at x 18, its east edge where it was (the toll bridge's bearing dry); the teeter
  // stretches keep the water at the bank's foot)
  [21.5, 3.4, -122], [21.5, 3.4, -137.2], [21.5, 3.4, -138.2], [21.5, 3.4, -142.7], [21.5, 3.4, -143.2], [21.5, 3.4, -146.8],
  [21.5, 3.4, -147.3], [21.5, 3.4, -152], [20, 3.4, -155], [20, 3.39, -158],
  // (the toll-road keeper's clearing at (45.1, −173.7): the course 3–5.5 m west of where it ran, its edge ≈ 11.5 m off)
  [29, 3.35, -166], [31.5, 3.3, -180], [45, 3.25, -193], [54, 3.2, -203],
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
/** The A1 wading reach's cascade: its foot, 1.5 m downstream of the lip (19, 6, −105) toward (21.5, 3.4, −122). */
export const A1_CASCADE_FOOT: P3 = [19.22, 3.4, -106.48];

export function ascent1ADraft(): AscentLayout {
  const L: AscentLayout = structuredClone(ASCENT);
  L.bounds = { ...L.bounds, z0: -460 };
  // THE FORT (FORT_BLUFF, a proposal to the structures coder): the gate stairs leave the court by the north breach
  // (x −12 … −4), follow the north ditch's outer side and come round outside the west ditch onto the stair axis — the
  // old line ran along the north wall and through the NW tower and both ditches' corner
  const gs = L.paths.find((p) => p.id === 'gate-stairs');
  // (out by the breach (x −6 … 2), along the strip between the north ditch's rim (z −112) and A1's cut wall (z −108),
  // round outside the west ditch onto the stair axis: the path's shoulder never over the ditch)
  if (gs) gs.points = [[0, 6, -124], [-2, 6, -124], [-2, 6, -110], [-33, 6, -110], [-38, 6, -119.5], [-38, 6, -114], [-38, 14, -92]];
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
  // THE A1 RIFFLE AS A DECLARED 2.6 m CASCADE (the world coder's choice, 18:58): a point 1.5 m downstream of the drop
  // and a falls entry — a 9° riffle on the curved course gave 4–17 cm kerbs (core's nearest-segment sampler)
  L.river.points = [...rp.slice(0, k + 1), A1_CASCADE_FOOT, ...VALLEY_RIVER];
  L.river.falls = [...L.river.falls.filter((f) => f.at !== k), { at: k, drop: 2.6 }];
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

// ---------------------------------------------------------------------------------------------- THE JOURNEY: leg 2
// THE PILOT (the lead's go, 17:38; the beats re-ordered by the user, 18:13: forest with its set piece → village →
// platforming → boss). Leg 2 ≈ 400 m of road in a valley ≈ 345 m long (z −100 → +245); the pond stays; A2's court moves
// north to z +215…+245 at y 30; legs 3–4 move by { dz: +215, dy: +6 } (`shiftLegs`). DRAFT: the structures coder
// starts its pilot from these points. Frame as everywhere: −X is EAST.

/** Legs 3–4's origin shift for the journey (agreed with the lead and the structures coder); A3 and leg 4's (4) dz 156,
 *  not the approved 155, for the same grid reason as 216. */
// (dz 216, not the agreed 215: a whole number of 2 m grid cells, so legs 3–4 keep their vertex alignment — an odd shift
// moved the falls' lips between vertex rows and changed what the 2 m grid makes of them)
export const JOURNEY_ORIGINS = { 3: { dz: 216, dy: 6 }, 4: { dz: 156, dy: 0 } } as const;
/** Leg 3's cut (journey z, before its shift): A3 and everything north of it move by JOURNEY_ORIGINS[4]. */
export const LEG3_CUT_Z = 330;

/** Leg 2's road, south → north (after the pond crossing). Widths: 3.6 m road, stairs as flagged. */
export const LEG2_ROAD: { id: string; name: string; width: number; stairs?: boolean; points: P3[] }[] = [
  { id: 'forest-road', name: 'the forest road', width: 3.6, points: [[-30, 21, -15.5], [-29, 21, -2], [-25, 21, 10], [-21, 21, 22], [-18, 21, 31]] },
  { id: 'ford', name: 'the ford', width: 3.6, points: [[-18, 21, 31], [-15.5, 20.25, 37.5], [-12.5, 20.25, 44], [-10, 21, 50]] },
  { id: 'forest-road-2', name: 'the ambush stretch', width: 3.6, points: [[-10, 21, 50], [-5, 21, 55], [-2, 21, 58]] },
  { id: 'forest-flight-1', name: 'the first flight', width: 3.6, stairs: true, points: [[-2, 21, 58], [1, 22, 63]] },
  { id: 'forest-road-3', name: 'the cedar walk', width: 3.6, points: [[1, 22, 63], [5, 22, 68], [10, 22, 72]] },
  { id: 'forest-flight-2', name: 'the second flight', width: 3.6, stairs: true, points: [[10, 22, 72], [13, 23.5, 78]] },
  { id: 'village-road', name: 'the hamlet lane', width: 3.6, points: [[13, 23.5, 78], [18, 23.5, 86], [24, 23.5, 96], [30, 23.5, 106], [35, 23.5, 116], [36, 23.5, 124]] },
  { id: 'north-road', name: 'the road north', width: 3.6, points: [[36, 23.5, 124], [30, 23.6, 132], [18, 23.8, 138], [4, 24, 142], [-10, 24.2, 145], [-20, 24.4, 148.5], [-27.5, 24.4, 152.5]] },
  { id: 'cliff-road', name: 'the washed-out cliff road', width: 3.6, points: [[-27.5, 24.4, 152.5], [-31, 24.4, 159.5], [-33, 24.4, 166], [-33, 24.4, 172.5], [-30.5, 24.4, 175]] },
  { id: 'spur', name: 'the spur', width: 3.6, stairs: true, points: [[-30.5, 24.4, 175], [-30.5, 29.5, 184]] },
  { id: 'spur-top', name: 'the spur top', width: 3.6, points: [[-30.5, 29.5, 184], [-24, 29.5, 192], [-21, 29.5, 199]] },
  { id: 'court-approach', name: "the Empress's approach", width: 3.6, points: [[-21, 29.5, 199], [-21, 29.6, 210], [-30, 30, 215]] },
  { id: 'A2-floor', name: 'the lantern court', width: 3, points: [[-30, 30, 215], [-18, 30, 225], [-15, 30, 235], [-11, 30, 245]] },
];

/** Leg 2's river, downstream (north → south): from legs 3's shifted water at (46, 29, 261) to the pond. */
export const LEG2_RIVER: P3[] = [
  [40, 28.8, 242],
  [26, 28.6, 222],
  [8, 28.4, 207],
  [-16, 28.1, 204.5],
  [-38, 28, 203],
  [-45, 28, 194],
  [-44, 28.0, 182], // the spur's fall: lip
  [-43, 21.35, 180.3], // foot (6.65 m)
  [-38, 21.3, 170],
  [-33, 21.3, 165], // THE POOL under the washed-out gap
  [-37, 21.3, 160],
  [-45, 21.3, 156],
  [-44, 21.25, 145],
  [-42, 21.15, 130],
  [-38, 21.0, 115],
  [-36, 20.9, 100],
  [-31, 20.8, 82],
  [-22, 20.65, 62],
  [-14, 20.5, 42], // the ford
  [-10, 20.3, 20],
  [-9, 20.15, 0],
  [-8, 20, -23], // the pond's north mouth
  [-14, 20, -40],
];

/** Shorten terrace 3 (z0: 90 → 94.5) and terrace 2 (z0: 90 → 90.1) so no paddy dyke, water, grass row, or rice clips into town-road. */
export const PADDY_OFF_PATH_ON = { on: true };

/** Leg 2's features beyond the layout's own (read by the relief from `layout.journey`). */
export const LEG2_FEATURES = {
  /** The pond's waterfall as a SIDE STREAM from a hanging valley in the east (−x) valley side: 14.4 m, 15 m wide (the
   *  lead: from the first sight of the pond the fall is the thing the eye goes to), its plunge channel into the pond. */
  sideStream: { width: 15, points: [[-124, 35.6, -22], [-107, 35.0, -27], [-90, 34.4, -32], [-88, 20, -32.6], [-59.5, 20, -33]] as P3[], fallAt: 2 },
  /** The mill brook: off the west (+x) hillside, along the yard's north edge, a 1.8 m drop at the wheel, then beside the
   *  paddies to the river. */
  millBrook: { width: 3, points: [[58, 23.6, 121], [40, 23.35, 121], [20, 23.25, 121], [9.5, 23.2, 121], [8, 21.4, 122], [-10, 21.25, 122], [-24, 21.08, 121.5], [-36, 21.08, 120]] as P3[], fallAt: 3 },
  /** The paddies: four terraces stepping down east (−x) from the yard toward the river (still water, 0.15 m). */
  paddies: [
    { rect: { x0: 0, z0: 90, x1: 8, z1: 116 }, surfaceY: 23.0 },
    { rect: { x0: -8, z0: 90, x1: 0, z1: 116 }, surfaceY: 22.4 },
    { rect: { x0: -16, z0: 90, x1: -8, z1: 116 }, surfaceY: 21.8 },
    { rect: { x0: -24, z0: 90, x1: -16, z1: 116 }, surfaceY: 21.2 },
  ] as readonly { rect: { x0: number; z0: number; x1: number; z1: number }; surfaceY: number }[],
  /** The washed-out cliff road: the gap along the road (from → to), the slab's side (−x), the sprint lane before it. */
  gap: { from: [-32, 160] as [number, number], to: [-33, 172] as [number, number], road: 24.4, lane: [[-27.5, 152.5], [-31, 159.5]] as [number, number][], way: [[-38, 151.5], [-29.5, 152.5]] as [number, number][] },
  /** Deeper water: the gap's pool (≥ 1.4 m). */
  depths: [{ x: -33, z: 165, depth: 1.8 }, { x: -38, z: 170, depth: 1.6 }, { x: -37, z: 160, depth: 1.6 }],
  /** Wider water at the pool (so a miss anywhere along the gap lands in it). */
  widths: [{ x: -33, z: 165, width: 13 }, { x: -38, z: 170, width: 11 }, { x: -37, z: 160, width: 11 }],
  /** The ford: the road's crossing point (a paved bed 0.25 m under the surface). */
  ford: { x: -14, z: 42, halfLen: 6, depth: 0.25 },
} as const;

/**
 * LEG 3 (the lead's approved plan, 71105714): the Empress's exit to the Hollow Ronin's sunken shrine — the thousand gates
 * at grade through maple forest (a 14 m clearing), a side stream's plank crossing, the waystation's shelf, three
 * switchback stretches 3 m apart (bands between), the ravine (a kick-run opener, the 2.6 m slot, its ledge at 54.5), the
 * bowl walk to the terrace (the resume shrine) and A3. Journey coordinates (A3 already moved by JOURNEY_ORIGINS[4]).
 */
export const LEG3_ROAD: { id: string; name: string; width: number; stairs?: boolean; points: P3[] }[] = [
  { id: 'thousand-gates', name: 'the thousand gates', width: 2.6, points: [[-11, 30, 246], [-5, 30.6, 252], [-2, 32, 261], [5, 35, 274], [22, 38, 286], [26, 40, 297], [27, 41.5, 304], [27, 41.5, 318], [28, 41.7, 328]] },
  { id: 'stream-bridge', name: 'the plank bridge', width: 3, points: [[28, 41.7, 328], [31, 42, 336], [35, 42, 344], [40, 42.4, 352]] },
  { id: 'waystation-road', name: 'the waystation', width: 3.6, points: [[40, 42.4, 352], [46, 43.5, 364], [49, 43.5, 372], [54, 43.5, 382], [58, 43.5, 392]] },
  { id: 'switchback-1', name: 'the first switchback', width: 3.6, points: [[58, 43.5, 392], [60, 44, 400], [36, 44.2, 401], [14, 44.4, 402]] },
  { id: 'hairpin-1', name: 'the west hairpin', width: 3.6, points: [[14, 44.4, 402], [7, 45.2, 404.5], [5, 46, 408], [8, 46.8, 411.5], [14, 47.6, 413]] },
  { id: 'switchback-2', name: 'the second switchback', width: 3.6, points: [[14, 47.6, 413], [36, 47.8, 414], [60, 48, 415]] },
  { id: 'hairpin-2', name: 'the east hairpin', width: 3.6, points: [[60, 48, 415], [67, 48.8, 417.5], [69, 49.6, 421], [66, 50.4, 424.5], [60, 51, 426]] },
  { id: 'switchback-3', name: 'the third switchback', width: 3.6, points: [[60, 51, 426], [36, 51, 427], [18, 51, 427.2]] },
  { id: 'ravine', name: "the slot's entry deck", width: 3.2, points: [[18, 51, 427.2], [14, 51, 427.2], [14, 51, 434]] },
  { id: 'far-deck', name: "the slot's far deck", width: 3.2, points: [[14, 51.5, 472], [14, 51.5, 474], [20, 51.5, 476]] },
  { id: 'terrace-stairs', name: 'the stairs to the terrace', width: 3, stairs: true, points: [[20, 51.5, 476], [30, 54.5, 477]] },
  { id: 'shrine-stairs', name: 'the shrine stairs', width: 3, stairs: true, points: [[41, 54.5, 484], [41, 52, 489]] },
];

/** Leg 3's stops (levels and pads): the clearing, the crossing, the waystation, the switchback landing, the ravine's
 *  floor and ledge, the terrace. */
export const LEG3_STOPS = [
  { id: 'gates-clearing', name: 'the gate clearing', kind: 'path', centre: [27, 311] as [number, number], y: 41.5, pad: { x0: 20, z0: 304, x1: 34, z1: 318 } },
  { id: 'crossing', name: 'the stream crossing', kind: 'path', centre: [35, 344] as [number, number], y: 42 },
  { id: 'village-shrine', name: "the waystation's shrine", kind: 'path', centre: [43.5, 361] as [number, number], y: 43, pad: { x0: 41.5, z0: 359, x1: 45.5, z1: 363 } },
  { id: 'waystation', name: 'the waystation', kind: 'path', centre: [48, 379] as [number, number], y: 43.5, pad: { x0: 34, z0: 366, x1: 62, z1: 392 } },
  { id: 'switchback-landing', name: 'the switchback landing', kind: 'path', centre: [36, 414] as [number, number], y: 47.8, pad: { x0: 32, z0: 410, x1: 40, z1: 418 } },
  { id: 'entry-deck', name: "the slot's entry deck", kind: 'path', centre: [14, 431] as [number, number], y: 51, pad: { x0: 12, z0: 428, x1: 16, z1: 434 } },
  { id: 'far-deck', name: "the slot's far deck", kind: 'path', centre: [15, 477] as [number, number], y: 51.5, pad: { x0: 12, z0: 472, x1: 18, z1: 482 } },
  { id: 'terrace', name: 'the shrine terrace', kind: 'path', centre: [46, 478] as [number, number], y: 54.5, pad: { x0: 30, z0: 472, x1: 62, z1: 484 }, noLevel: true },
] as const;

/** Leg 3's river, downstream (north → south): from A3's moved water at (84, 50, 503) to A2's fall lip (52, 40, 274),
 *  exclusive at both ends; the switchbacks' fall (5 m) and the waystation's fall (4 m). */
export const LEG3_RIVER: P3[] = [
  [86, 50, 470],
  [86, 50, 445],
  [84, 50, 425],
  [81, 50, 410],
  [80, 50, 402], // the switchbacks' fall: lip (9 m, in view of the waystation and the switchbacks)
  [80.4, 41, 400.5], // foot
  [79.5, 41, 396],
  [79, 41, 384],
  [72, 40.9, 368],
  [68, 40.7, 354],
  [70, 40.5, 338],
  [72, 40.4, 322],
  [70, 40.25, 308],
  [64, 40.1, 294],
  [56, 40, 282],
];

/** Leg 3's side stream (a spring at the foot of the west side, under the plank bridge to the river; no fall: fallAt −1). */
export const LEG3_STREAM = { width: 3.5, points: [[6, 41.6, 342.5], [18, 41.3, 341], [33, 41.0, 340], [46, 40.75, 342], [57, 40.72, 350.5], [68.44, 40.7, 350.5]] as P3[], fallAt: -1 };

/** The JOURNEY layout (leg 2's pilot): the 1A draft, leg 2 rebuilt, legs 3–4 moved north and up. */
const L4 = LEG4_JOURNEY;
/** Leg 4's road (journey): south → north. */
export const LEG4_ROAD: { id: string; name: string; width: number; stairs?: boolean; points: P3[] }[] = [
  // THE ASSASSIN FOREST (the user: "a snowy bamboo forrest before you reach the Shogun, full of enemy assassins that are
  // hiding and ready to attack"; the line agreed with the journey structures coder): ≈ 135 m from the great stair's top
  // to the brook bridge, winding west through x −18 … 12 with two bends, 4 m wide but for two 2.5 m narrows, through two
  // fight clearings (today's, and the second at the far bend); ≤ 1:8 along it
  { id: 'snow-road', name: 'the snow road', width: 4, points: [[22, 68, 562], [10, 67.9, 567]] },
  { id: 'snow-road-narrows-1', name: 'the snow road (the first narrows)', width: 2.5, points: [[10, 67.9, 567], [-8, 67.8, 571], [-18, 67.6, 578]] },
  { id: 'snow-road-2', name: 'the snow road (the west bend)', width: 4, points: [[-18, 67.6, 578], [-17, 67.4, 587], [-4, 67.2, 593], [4, 67, 600], [12, 66.9, 606]] },
  { id: 'snow-road-narrows-2', name: 'the snow road (the second narrows)', width: 2.5, points: [[12, 66.9, 606], [4, 66.8, 611], [-8, 66.6, 610]] },
  { id: 'snow-road-3', name: 'the snow road (the far bend)', width: 4, points: [[-8, 66.6, 610], [-14, 66.6, 609], [-12, 66.4, 616], [1, 66.2, 617]] },
  { id: 'brook-bridge', name: 'the brook bridge', width: 3, points: [[1, 66.2, 617], [0.5, 66, 624], [0, 65.8, 631]] },
  { id: 'village-road', name: 'the village road', width: 4, points: [[0, 65.8, 631], [0, 64, 641], [8, 64, 650], [20, 63, 660], [26, 63, 670], [26, 63, 680]] },
  { id: 'climb-flight-1', name: 'the first flight', width: 3.6, stairs: true, points: [[26, 63, 680], [24, 65, 694]] },
  { id: 'climb-landing', name: 'the landing', width: 3.6, points: [[24, 65, 694], [24, 65, 706]] },
  { id: 'climb-flight-2', name: 'the second flight', width: 3.6, stairs: true, points: [[24, 65, 706], [28, 68, 718]] },
  { id: 'temple-forecourt', name: 'the forecourt', width: 4, points: [[28, 68, 718], [36, 68, 728], [47, 68, 737], [55, 68, 744]] },
  { id: 'gorge-stair', name: 'the gorge stair', width: 4, stairs: true, points: [[55, 68, 744], [55, 78, 764]] },
  { id: 'gorge-entry', name: "the gorge's entry deck", width: 4, points: [[55, 78, 764], [55, 78, 770]] },
  { id: 'gorge-far', name: "the gorge's far deck", width: 4, points: [[55, 78, 818], [38, 78, 820], [26, 78, 820]] },
  { id: 'A4-floor', name: "the Shogun's court", width: 4, points: [[26, 78, 820], [10, 78, 822], [0, 78, 834], [0, 78, 856]] },
];
/** The snow road with its far bend re-routed round THE FOREST LOOP (`LEG4_ROAD_LOOP`, graded late): what draws or walks the
 *  road reads this; the layout keeps `LEG4_ROAD`. */
export const LEG4_ROAD_LOOPED = LEG4_ROAD.map((p) => (p.id === LEG4_ROAD_LOOP.id ? LEG4_ROAD_LOOP : p));
/** Leg 4's stops (journey). */
export const LEG4_STOPS = [
  { id: 'forest-clearing', name: 'the bamboo clearing', kind: 'path', centre: [4, 600] as [number, number], y: L4.clearing.y, pad: { x0: L4.clearing.x0, z0: L4.clearing.z0, x1: L4.clearing.x1, z1: L4.clearing.z1 } },
  { id: 'forest-clearing-2', name: 'the far bend clearing', kind: 'path', centre: [-14, 609] as [number, number], y: L4.clearing2.y, pad: { x0: L4.clearing2.x0, z0: L4.clearing2.z0, x1: L4.clearing2.x1, z1: L4.clearing2.z1 } },
  { id: 'brook-crossing', name: 'the brook crossing', kind: 'path', centre: [0.5, 624] as [number, number], y: 66 },
  { id: 'village-west', name: "the village's upper terrace", kind: 'path', centre: [1, 659] as [number, number], y: 64, pad: { x0: -10, z0: 640, x1: 11, z1: 678 } },
  { id: 'village-middle', name: "the village's middle terrace", kind: 'path', centre: [23, 659] as [number, number], y: 63, pad: { x0: 13, z0: 640, x1: 33, z1: 678 } },
  { id: 'village-east', name: "the village's lower terrace", kind: 'path', centre: [45, 659] as [number, number], y: 62, pad: { x0: 35, z0: 640, x1: 56, z1: 678 } },
  { id: 'village-shrine-4', name: "the mountain village's shrine", kind: 'path', centre: [-6, 644] as [number, number], y: 64, pad: { x0: -8, z0: 642, x1: -4, z1: 646 } },
  { id: 'climb-landing', name: 'the landing on the climb', kind: 'path', centre: [24, 700] as [number, number], y: 65, pad: { x0: 18, z0: 694, x1: 30, z1: 706 } },
  { id: 'garden', name: "the temple's garden", kind: 'path', centre: [12, 775] as [number, number], y: 68, pad: { x0: -22, z0: 744, x1: 38, z1: 804 } },
  { id: 'gorge-entry', name: "the gorge's entry deck", kind: 'path', centre: [55, 767] as [number, number], y: 78, pad: { x0: 53, z0: 764, x1: 57, z1: 770 } },
  { id: 'gorge-far', name: "the gorge's far deck", kind: 'path', centre: [40.1, 820] as [number, number], y: 78, pad: { x0: 22, z0: 816, x1: 58.2, z1: 824 } },
  { id: 'temple-shrine', name: "the temple's resume shrine", kind: 'path', centre: [56, 847] as [number, number], y: 78, pad: { x0: 53, z0: 844, x1: 59, z1: 850 } },
  { id: 'gorge-far-ext', name: "the far deck's walk (the resume shrine)", kind: 'path', centre: [56.5, 838] as [number, number], y: 78, pad: { x0: 52, z0: 824, x1: 61, z1: 852 } },
] as const;
/** Leg 4's river (journey), north → south, exclusive of the held 11.5 m fall's lip (80, 61.5, 537): ≈ 68.5 past the
 *  temple hill's east foot, a 6.9 m fall beside the climb, ≈ 61.6 past the village (its lower terrace the bank). */
// (bends ±3–5 m on the same eleven points — the lead cd7d6861: "a canal" — x ≥ 78 beside the gorge and the court, the
// fall at (76, 704) and the brook's junction (75, 61.565, 621) where they were; the count kept so no point downstream
// changes its index)
export const LEG4_RIVER: P3[] = [[84, 68.6, 889], [79, 68.55, 850], [85, 68.5, 800], [78, 68.5, 740], [76, 68.5, 704], [76, 61.6, 702.5], [72.5, 61.6, 680], [78, 61.58, 640], [75, 61.565, 621], [79.5, 61.55, 600], [78, 61.52, 570]];
/** The shallow brook across the snow road (ice is World Art's look only): off the west valley side, under the brook
 *  bridge (a spring at x −14: off the valley side it stood over its own banks), a 1.9 m fall near its mouth, into the
 *  river at (75, 61.565, 621). */
export const LEG4_BROOK = { width: 3, points: [[-14, 65.7, 625], [0, 65.3, 624], [20, 64.8, 623], [40, 64.2, 622], [58, 63.5, 621], [59.5, 61.6, 621], [75, 61.565, 621]] as P3[], fallAt: 4 };

export function ascentJourneyDraft(): AscentLayout & { journey: typeof LEG2_FEATURES & { brooks: { width: number; points: P3[]; fallAt: number }[] } } {
  const base = ascent1ADraft();
  // legs 3–4 first (classified on the original layout), then leg 2's own content replaced
  const L = shiftLegsLocal(base, JOURNEY_ORIGINS[3].dz, JOURNEY_ORIGINS[3].dy);
  const D = JOURNEY_ORIGINS[3];
  const a2 = L.stops.find((s) => s.id === 'A2')!;
  a2.centre = [a2.centre[0], a2.centre[1] + D.dz];
  a2.y += D.dy;
  a2.pad = { ...a2.pad!, z0: a2.pad!.z0 + D.dz, z1: a2.pad!.z1 + D.dz };
  // (the annex stops 6 m short of the thousand gates' cut: the cut's west wall comes down to it as hillside in two
  // benches — at x1 −15 the wall stood one vertex thick between the cut and the annex, the slab in the lead's a2 frame)
  a2.annex = (a2.annex ?? []).map((r) => ({ ...r, z0: r.z0 + D.dz, z1: r.z1 + D.dz }));
  for (const g of L.groups) if (g.stop === 'A2') g.at = [g.at[0], g.at[1] + D.dz];
  for (const b of L.bells) if (b.stop === 'A2') b.at = [b.at[0], b.at[1] + D.dz];
  for (const c of L.closeQuarters) if (c.stop === 'A2') c.lane = { ...c.lane, z0: c.lane.z0 + D.dz, z1: c.lane.z1 + D.dz };
  // the new stops: the pond camp, the hamlet's yard, the cliff road, the spur's top stand
  L.stops.push(
    { id: 'pond-camp', name: 'the camp by the falls', kind: 'path', centre: [-68, -53], y: 21.5, pad: { x0: -76, z0: -60, x1: -60, z1: -46 } },
    { id: 'village', name: 'the hamlet', kind: 'path', centre: [28, 102], y: 23.5, pad: { x0: 8, z0: 88, x1: 48, z1: 116 } },
    { id: 'cliff-road', name: 'the cliff road', kind: 'path', centre: [-28, 153.5], y: 24.4, pad: { x0: -30, z0: 151, x1: -26, z1: 156 } },
    { id: 'spur-top', name: 'the spur top', kind: 'path', centre: [-24, 190.5], y: 29.5, pad: { x0: -32, z0: 184, x1: -16, z1: 197 } },
  );
  L.stops.sort((p, q) => (p.pad ? (p.pad.z0 + p.pad.z1) / 2 : p.centre[1]) - (q.pad ? (q.pad.z0 + q.pad.z1) / 2 : q.centre[1]));
  // leg 2's road: the old court stairs and A2 floor out, the new road in; the thousand gates start at the court's edge
  L.paths = L.paths.filter((p) => p.id !== 'court-stairs' && p.id !== 'A2-floor');
  const gi = L.paths.findIndex((p) => p.id === 'thousand-gates');
  L.paths.splice(gi < 0 ? L.paths.length : gi, 0, ...LEG2_ROAD.map((p) => ({ ...p, points: p.points.map((v) => [...v] as P3) })));
  // (the court's own points are drawn for dz 215: moved by the rest of the shift)
  const extra = D.dz - 215;
  for (const p of L.paths) {
    if (p.id === 'A2-floor') p.points = p.points.map(([x, y, z]) => [x, y, z + extra] as P3);
    if (p.id === 'court-approach') p.points[p.points.length - 1] = [p.points[p.points.length - 1][0], p.points[p.points.length - 1][1], p.points[p.points.length - 1][2] + extra];
  }
  const gates = L.paths.find((p) => p.id === 'thousand-gates');
  if (gates) gates.points[0] = [-11, 30, 245 + extra];
  // the river: legs 3–4's shifted water down to (46, 29, 261), then leg 2's new course into the pond, then the spill on
  const rp = L.river.points;
  const top = rp.findIndex((p) => Math.abs(p[0] - 46) < 0.01 && Math.abs(p[2] - (46 + D.dz)) < 0.01);
  const spill = rp.findIndex((p) => Math.abs(p[0] + 12) < 0.01 && Math.abs(p[2] + 56) < 0.01);
  if (top < 0 || spill < 0) throw new Error('journey draft: river anchors not found');
  const newPts = [...rp.slice(0, top + 1), ...LEG2_RIVER.map((v) => [...v] as P3), ...rp.slice(spill)];
  const shiftIdx = (i: number) => (i <= top ? i : i - spill + top + 1 + LEG2_RIVER.length);
  const lipIdx = top + 1 + LEG2_RIVER.findIndex((v) => v[0] === -44 && v[2] === 182);
  L.river = { ...L.river, points: newPts, falls: [...L.river.falls.filter((f) => f.at <= top || f.at >= spill).map((f) => ({ ...f, at: shiftIdx(f.at) })), { at: lipIdx, drop: 6.65 }].sort((p, q) => p.at - q.at) };
  // LEG 3: A3 and leg 4 north by JOURNEY_ORIGINS[4]; leg 3's old content (the gates' avenue past the clearing, the old
  // ravine, the shrine stairs, its river and fall) replaced by the approved plan's
  const D4 = JOURNEY_ORIGINS[4];
  const cut3 = LEG3_CUT_Z;
  const north3 = (z: number) => z > cut3;
  L.paths = L.paths.filter((p) => !['thousand-gates', 'ravine', 'shrine-stairs'].includes(p.id));
  L.closeQuarters = L.closeQuarters.filter((c) => c.stop !== 'gates');
  L.bounds = { ...L.bounds, z1: L.bounds.z1 + D4.dz };
  for (const s of L.stops) {
    const z = s.pad ? (s.pad.z0 + s.pad.z1) / 2 : s.centre[1];
    if (!north3(z)) continue;
    s.centre = [s.centre[0], s.centre[1] + D4.dz];
    s.y += D4.dy;
    if (s.pad) s.pad = { ...s.pad, z0: s.pad.z0 + D4.dz, z1: s.pad.z1 + D4.dz };
    if (s.annex) s.annex = s.annex.map((r) => ({ ...r, z0: r.z0 + D4.dz, z1: r.z1 + D4.dz }));
  }
  for (const p of L.paths) if (p.points.some((q) => north3(q[2]))) p.points = p.points.map(([x, y, z]) => (north3(z) ? [x, y + D4.dy, z + D4.dz] : [x, y, z]) as P3);
  L.closeQuarters = L.closeQuarters.map((c) => (north3((c.lane.z0 + c.lane.z1) / 2) ? { ...c, lane: { ...c.lane, z0: c.lane.z0 + D4.dz, z1: c.lane.z1 + D4.dz } } : c));
  L.groups = L.groups.map((g) => (north3(g.at[1]) ? { ...g, at: [g.at[0], g.at[1] + D4.dz] } : g));
  L.bells = L.bells.map((b) => (north3(b.at[1]) ? { ...b, at: [b.at[0], b.at[1] + D4.dz] } : b));
  {
    const rp3 = L.river.points;
    const a3 = rp3.findIndex((q) => Math.abs(q[0] - 84) < 0.01 && Math.abs(q[2] - 348) < 0.01);
    const a2l = rp3.findIndex((q) => Math.abs(q[0] - 52) < 0.01 && Math.abs(q[2] - 274) < 0.01);
    if (a3 < 0 || a2l < 0) throw new Error('journey draft: leg 3 river anchors not found');
    const up = rp3.slice(0, a3 + 1).map(([x, y, z]) => [x, y + D4.dy, z + D4.dz] as P3);
    const pts3 = [...up, ...LEG3_RIVER.map((v) => [...v] as P3), ...rp3.slice(a2l)];
    const removed = a2l - a3 - 1;
    const idx3 = (i: number) => (i <= a3 ? i : i - removed + LEG3_RIVER.length);
    const lip9 = a3 + 1 + LEG3_RIVER.findIndex((v) => v[0] === 80 && v[2] === 402);
    const keep = L.river.falls.filter((f) => f.at <= a3 || f.at >= a2l).map((f) => ({ ...f, at: idx3(f.at) }));
    L.river = { ...L.river, points: pts3, falls: [...keep, { at: lip9, drop: 9 }].sort((p, q) => p.at - q.at) };
  }
  for (const st of LEG3_STOPS) L.stops.push({ ...st, centre: [...st.centre] as [number, number], pad: 'pad' in st ? { ...st.pad } : undefined } as (typeof L.stops)[number]);
  L.stops.sort((p, q) => (p.pad ? (p.pad.z0 + p.pad.z1) / 2 : p.centre[1]) - (q.pad ? (q.pad.z0 + q.pad.z1) / 2 : q.centre[1]));
  {
    const ai = L.paths.findIndex((p) => p.id === 'A3-floor');
    L.paths.splice(ai < 0 ? L.paths.length : ai, 0, ...LEG3_ROAD.map((p) => ({ ...p, points: p.points.map((v) => [...v] as P3) })));
  }
  // the squads by the old ravine move to the waystation (the enemy plan comes later, with the structures coder)
  L.groups = L.groups.map((g) => (g.stop === 'gates' && g.at[1] > 300 ? { ...g, stop: 'waystation', at: [52, 380] as [number, number] } : g));
  // LEG 4 (LEG4_JOURNEY above): the temple north to Z0 806; its old forecourt, stairs and floor out, the new road in
  {
    L.bounds = { ...L.bounds, z1: L4.boundsZ1 };
    const gate = L.stops.find((s) => s.kind === 'gate')!;
    gate.centre = [...L4.forecourt.centre];
    gate.y = L4.forecourt.y;
    gate.pad = { ...L4.forecourt.pad };
    const a4 = L.stops.find((s) => s.id === 'A4')!;
    a4.centre = [...L4.a4.centre];
    a4.y = L4.Y;
    a4.pad = { ...L4.a4.pad };
    a4.annex = L4.a4.annex.map((r) => ({ ...r }));
    L.paths = L.paths.filter((p) => !['temple-gate', 'upper-stair', 'temple-stair-west', 'temple-stair-east', 'A4-floor'].includes(p.id));
    for (const st of LEG4_STOPS) L.stops.push({ ...st, centre: [...st.centre] as [number, number], pad: 'pad' in st ? { ...st.pad } : undefined } as (typeof L.stops)[number]);
    L.stops.sort((p, q) => (p.pad ? (p.pad.z0 + p.pad.z1) / 2 : p.centre[1]) - (q.pad ? (q.pad.z0 + q.pad.z1) / 2 : q.centre[1]));
    L.paths.push(...LEG4_ROAD.map((p) => ({ ...p, points: p.points.map((v) => [...v] as P3) }) as (typeof L.paths)[number]));
    const dA4 = L4.Z0 - 593;
    for (const c of L.closeQuarters) if (c.stop === 'A4') c.lane = { ...c.lane, z0: c.lane.z0 + dA4, z1: c.lane.z1 + dA4 };
    L.groups = L.groups.map((g) => (g.stop === 'gate' && g.at[1] > 560 ? { ...g, at: [34, 731] as [number, number] } : g.stop === 'A4' ? { ...g, at: [g.at[0], g.at[1] + dA4] as [number, number] } : g));
    L.bells = L.bells.map((b) => (b.stop === 'A4' ? { ...b, at: [b.at[0], b.at[1] + dA4] as [number, number] } : b));
    const rp = L.river.points;
    const lip = rp.findIndex((q) => Math.abs(q[0] - 80) < 0.01 && Math.abs(q[2] - 537) < 0.01);
    if (lip < 0) throw new Error('journey draft: leg 4 river anchor (80, 61.5, 537) not found');
    const pts = [...LEG4_RIVER.map((v) => [...v] as P3), ...rp.slice(lip)];
    const shift = LEG4_RIVER.length - lip;
    const keep = L.river.falls.filter((f) => f.at >= lip).map((f) => ({ ...f, at: f.at + shift }));
    L.river = { ...L.river, points: pts, falls: [{ at: LEG4_RIVER.findIndex((v) => v[2] === 704), drop: 6.9 }, ...keep] };
  }
  const paddies = PADDY_OFF_PATH_ON.on
    ? LEG2_FEATURES.paddies.map((p) =>
        p.rect.x0 === -16 && p.rect.x1 === -8
          ? { ...p, rect: { ...p.rect, z0: 94.5 } }
          : p.rect.x0 === -8 && p.rect.x1 === 0
            ? { ...p, rect: { ...p.rect, z0: 90.1 } }
            : p,
      )
    : LEG2_FEATURES.paddies;
  return Object.assign(L, { journey: { ...LEG2_FEATURES, paddies, brooks: [LEG3_STREAM, LEG4_BROOK] } });
}

/** `shiftLegs` for legs 3–4 by (dz, dy): everything north of A2's pad's north edge (the original leg cut). */
function shiftLegsLocal(L0: AscentLayout, dz: number, dy: number): AscentLayout {
  const L: AscentLayout = structuredClone(L0);
  const cut = L0.stops.find((s) => s.id === 'A2')!.pad!.z1;
  const north = (z: number) => z > cut + 1e-6;
  L.bounds = { ...L.bounds, z1: L.bounds.z1 + dz };
  for (const s of L.stops) {
    const z = s.pad ? (s.pad.z0 + s.pad.z1) / 2 : s.centre[1];
    if (!north(z)) continue;
    s.centre = [s.centre[0], s.centre[1] + dz];
    s.y += dy;
    if (s.pad) s.pad = { ...s.pad, z0: s.pad.z0 + dz, z1: s.pad.z1 + dz };
    if (s.annex) s.annex = s.annex.map((r) => ({ ...r, z0: r.z0 + dz, z1: r.z1 + dz }));
  }
  for (const p of L.paths) p.points = p.points.map(([x, y, z]) => (north(z) ? [x, y + dy, z + dz] : [x, y, z]) as P3);
  L.river = { ...L.river, points: L.river.points.map(([x, y, z]) => (north(z) ? [x, y + dy, z + dz] : [x, y, z]) as P3) };
  L.closeQuarters = L.closeQuarters.map((c) => (north((c.lane.z0 + c.lane.z1) / 2) ? { ...c, lane: { ...c.lane, z0: c.lane.z0 + dz, z1: c.lane.z1 + dz } } : c));
  L.groups = L.groups.map((g) => (north(g.at[1]) ? { ...g, at: [g.at[0], g.at[1] + dz] } : g));
  L.bells = L.bells.map((b) => (north(b.at[1]) ? { ...b, at: [b.at[0], b.at[1] + dz] } : b));
  return L;
}

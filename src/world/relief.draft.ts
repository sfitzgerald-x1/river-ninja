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
  [28, 4.4, -152], [32, 4.3, -166], [37, 4.15, -180], [45, 4.0, -193], [54, 3.8, -203],
  [62.4, 3.5, -210.0], // (iii) the ford
  [70, 3.4, -216], [73, 3.3, -228], [72, 3.2, -242], [70, 3.1, -256], [70, 3.0, -266], [69, 2.9, -275], [62, 2.8, -282],
  [53.35, 2.7, -277.8], // (ii) the stepping stones
  [44, 2.6, -282], [38, 2.5, -292], [36, 2.4, -302], [38, 2.3, -314], [44, 2.2, -326], [46, 2.1, -340], [48, 2.0, -352], [52, 1.85, -361.5],
  [58.23, 1.75, -363.56], // (i) the plank bridge — the river crosses the road square (west → east), not along it
  [64, 1.65, -365.5], [68, 1.5, -373], [68.5, 1.4, -385], [68.5, 1.2, -400], [69.5, 0.9, -418],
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
  const k = rp.findIndex((p) => p[0] === 26 && p[2] === -140);
  L.river.points = [...rp.slice(0, k + 1), ...VALLEY_RIVER];
  for (const g of L.groups) if (g.stop === 'camp') g.at = [52, -259];
  return L;
}

// THE ROAD THROUGH THE WALLED VILLAGE (summerTown.ts; the user: "it should extend out to close the village"; the captain: from the
// main gate no path was in view): from the red gate up the right bank to the arched bridge, through the main gate, past the rice
// camp and the houses, over the brook, to the second gate and the cliff road. One flowing line, drawn by hand on gentle ground
// (checked on 12 seeds) and rounded as a whole with the forest valley's `smoothWay`; the bridge, the planks over the brook, the
// brook bridge and the second gate are held in place. It replaces leg 2's drawn road only while the village is on (`townRoad`):
// the layout keeps LEG2_ROAD, so no grading or planting moves.
import type { Level } from '../../core/contract';
import { townRoster } from './summerFights';

/** [x, z], south → north, every 2 m. */
export const TOWN_ROAD: readonly (readonly [number, number])[] = [
  [-30, -15.5], [-29.8, -13.5], [-29.6, -11.5], [-29.5, -9.5], [-29.7, -7.5], [-30.6, -5.7], [-31.9, -4.2], [-33.5, -3.1], [-35.5, -2.6], [-37.5, -2.5],
  [-39.5, -2.5], [-41.5, -2.5], [-43.5, -2.5], [-45.5, -2.3], [-47.4, -1.6], [-49.0, -0.5], [-50.3, 1.1], [-51.0, 2.9], [-51.1, 4.9], [-50.4, 6.8],
  [-49.2, 8.4], [-47.6, 9.6], [-45.7, 10.2], [-43.7, 10.4], [-41.7, 10.3], [-39.7, 10.2], [-37.7, 10.1], [-35.7, 10.2], [-33.8, 10.6], [-31.8, 11.2],
  [-29.9, 11.7], [-28, 12.4], [-26.3, 13.4], [-24.8, 14.7], [-23.4, 16.1], [-22.1, 17.7], [-21.4, 19.6], [-21.2, 21.6], [-21.3, 23.6], [-21.5, 25.6],
  [-22.0, 27.5], [-23, 29.2], [-24.1, 30.9], [-25.1, 32.7], [-25.7, 34.5], [-26.1, 36.5], [-26.5, 38.5], [-27.0, 40.4], [-27.8, 42.3], [-28.7, 44.0],
  [-29.7, 45.8], [-30.8, 47.5], [-31.9, 49.2], [-33.0, 50.8], [-34.2, 52.5], [-35.2, 54.1], [-35.9, 56.0], [-36.0, 58.0], [-36.0, 60.0], [-36.4, 62.0],
  [-37.2, 63.8], [-38.3, 65.5], [-39.4, 67.2], [-40.0, 69.1], [-40.4, 71.1], [-40.8, 73.0], [-41.2, 75.0], [-42.1, 76.8], [-43.0, 78.6], [-44, 80.3],
  [-44.7, 82.2], [-45.0, 84.2], [-45, 86.2], [-45.0, 88.2], [-45.4, 90.2], [-46.2, 92], [-47.1, 93.8], [-48.1, 95.5], [-48.8, 97.4], [-49.0, 99.4],
  [-49, 101.4], [-49.0, 103.4], [-49.4, 105.4], [-50, 107.3], [-50.8, 109.1], [-51.5, 111.0], [-51.9, 113.0], [-52.0, 115.0], [-52.0, 117.0], [-52.1, 119.0],
  [-52.7, 120.9], [-53.6, 122.7], [-54.6, 124.4], [-55.7, 126.1], [-57.0, 127.6], [-58.2, 129.2], [-59.0, 131.0], [-59.4, 133.0], [-59.1, 135.0], [-58.6, 136.9],
  [-57, 137.6], [-55, 137.6], [-53.0, 137.6], [-51.0, 137.6], [-49.0, 137.6], [-47.0, 137.6], [-45.0, 137.6], [-43.0, 137.5], [-41.0, 137.5], [-39.0, 137.5],
  [-37.0, 137.5], [-35.0, 137.5], [-33.0, 137.5], [-31.0, 137.3], [-29.0, 136.9], [-27.1, 136.1], [-25.4, 135.1], [-23.9, 133.8], [-23.0, 132], [-22.4, 130.1],
  [-22.1, 128.1], [-22, 126.1], [-22, 124.1], [-22, 122.1], [-22, 120.1], [-22, 118.1], [-22, 116.1], [-22.0, 114.1], [-21.9, 112.1], [-21.8, 110.1],
  [-21.6, 108.1], [-21.5, 106.1], [-21.3, 104.1], [-21.0, 102.1], [-20.7, 100.1], [-20.3, 98.2], [-19.7, 96.3], [-18.8, 94.4], [-17.9, 92.7], [-16.6, 91.2],
  [-14.9, 90.1], [-13.1, 89.2], [-11.3, 88.3], [-9.3, 87.9], [-7.3, 87.6], [-5.3, 87.5], [-3.4, 87.3], [-1.3, 87.3], [0.7, 87.2], [2.7, 87.2],
  [4.7, 87.2], [6.7, 87.2], [8.7, 87.2], [10.7, 87.2], [12.7, 87.2], [14.7, 87.5], [16.6, 87.9], [18.6, 88.5], [20.3, 89.5], [21.6, 91],
  [22.8, 92.6], [24.0, 94.2], [25.0, 96.0], [25.9, 97.7], [26.8, 99.5], [27.7, 101.3], [28.6, 103.1], [29.5, 104.9], [30.4, 106.7], [31.4, 108.5],
  [32.4, 110.2], [33.3, 112.0], [34.2, 113.8], [34.9, 115.6], [35.5, 117.5], [35.6, 119.5], [35.6, 121.5], [35.6, 123.5], [35.2, 125.4], [34.2, 127.2],
  [33.0, 128.8], [31.6, 130.2], [30.2, 131.6], [28.5, 132.7], [26.7, 133.6], [24.9, 134.5], [23.1, 135.4], [21.4, 136.3], [19.6, 137.2], [17.7, 138.0],
  [15.8, 138.6], [13.9, 139.2], [11.9, 139.7], [10.0, 140.3], [8.1, 140.8], [6.2, 141.4], [4.2, 141.9], [2.3, 142.4], [0.3, 142.8], [-1.6, 143.2],
  [-3.6, 143.6], [-5.6, 144.1], [-7.5, 144.5], [-9.5, 145.0], [-11.3, 145.6], [-13.2, 146.4], [-15.0, 147.2], [-16.9, 148.0], [-18.8, 148.7], [-20.7, 149.1],
  [-22.7, 149.5], [-24.6, 149.8], [-26.2, 151], [-27.5, 152.5],
];
export const TOWN_ROAD_ID = 'town-road';
/** leg 2's drawn paths it stands in for */
export const OLD_ROAD: readonly string[] = ['forest-road', 'ford', 'forest-road-2', 'forest-flight-1', 'forest-road-3', 'forest-flight-2', 'village-road', 'north-road'];

/** The planks over the brook inside the main gate: up from the rice, then level with the far bank. [z, top] */
export const BROOK_PLANKS = { x: -22, width: 3.6, tread: 0.5, thick: 0.35, line: [[114, 21.2], [118, 22.45], [128, 23.15]] } as const;
export function planksTop(z: number): number {
  const L = BROOK_PLANKS.line;
  for (let k = 1; k < L.length; k++) if (z <= L[k][0]) return L[k - 1][1] + ((L[k][1] - L[k - 1][1]) * Math.max(0, z - L[k - 1][0])) / (L[k][0] - L[k - 1][0]);
  return L[L.length - 1][1];
}

/** What the road takes away: the lowest rice terrace (it runs over it; the rice camp stands there), and the two farmhouses by the
 *  second gate, whose roofs were steps over its wall (the Journey coder: take the whole group out). A roof that wide cannot shed him:
 *  a slide-off top finds its way off within 2 m. A walled garden stands in the second one's place (summerFights.ts). */
export const TOWN_TAKES = { terrace: { x0: -23.6, z0: 89.8, x1: -16.4, z1: 116.2 }, farmhouses: [[-7.5, 134.5], [8, 131]] } as const;

/**
 * The village's LAST STEP on the finished journey (`buildJourney`, after every late structure; only with SUMMER_TOWN_ON): takes out
 * what the road replaces, and puts the road in its place, both the drawn one (`Level.paths`) and the walked one (`road`: leg 2's
 * `checks.road`, which the walk tests follow). Nothing is renumbered: a removed id stays unused.
 */
export function townRoad(level: Level, checks?: { road: { x: number; y: number; z: number }[] }): void {
  const T = TOWN_TAKES.terrace;
  const inT = (x: number, z: number) => x > T.x0 && x < T.x1 && z > T.z0 && z < T.z1;
  level.rivers = level.rivers.filter((r) => !r.points.every((p) => inT(p.x, p.y)));
  level.zones = level.zones.filter((z) => !(z.tag === 'paddy' && inT((z.box.min.x + z.box.max.x) / 2, (z.box.min.z + z.box.max.z) / 2)));
  level.decor = level.decor.filter((d) => !(d.tag === 'paddy' && inT(d.pos.x, d.pos.z)));

  for (const [fx, fz] of TOWN_TAKES.farmhouses) {
    const body = level.solids.find((s) => /^farm-/.test(s.tag ?? '') && fx > s.box.min.x && fx < s.box.max.x && fz > s.box.min.z && fz < s.box.max.z);
    if (body?.group === undefined) throw new Error(`no farmhouse at (${fx}, ${fz}) to take out`);
    level.solids = level.solids.filter((s) => s.group !== body.group);
  }

  const decks = level.solids.filter((q) => ['town-bridge-deck', 'bridge-step', 'bridge'].includes(q.tag ?? '')).map((q) => q.box).sort((p, q) => q.max.y - p.max.y);
  const h = (x: number, z: number) => {
    const t = level.terrain;
    const u = (x - t.originX) / t.cellSize;
    const v = (z - t.originZ) / t.cellSize;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = (a: number, b: number) => t.heights[b * t.cols + a];
    const g = (at(i, j) * (1 - (u - i)) + at(i + 1, j) * (u - i)) * (1 - (v - j)) + (at(i, j + 1) * (1 - (u - i)) + at(i + 1, j + 1) * (u - i)) * (v - j);
    // (on a deck, a plank or a step: its top)
    for (const b of decks) if (x >= b.min.x - 1e-6 && x <= b.max.x + 1e-6 && z >= b.min.z - 1e-6 && z <= b.max.z + 1e-6 && b.max.y > g && b.max.y < g + 4) return b.max.y;
    return g;
  };
  townRoster(level, h);
  const points = TOWN_ROAD.map(([x, z]) => ({ x, y: Math.round(h(x, z) * 1000) / 1000, z }));
  level.paths = [...(level.paths ?? []).filter((p) => !(p.leg === 2 && OLD_ROAD.includes(p.id))), { id: TOWN_ROAD_ID, leg: 2, width: 3.6, surface: 'earth', main: true, points }];
  if (checks) {
    const [ex, ez] = TOWN_ROAD[TOWN_ROAD.length - 1];
    const on = checks.road.findIndex((p) => Math.hypot(p.x - ex, p.z - ez) < 0.6);
    if (on < 0) throw new Error('the village road does not meet the cliff road');
    checks.road.splice(0, on, ...points.slice(0, -1).map((p) => ({ ...p })));
  }
}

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
  [-30, -15.5], [-29.9, -14.5], [-29.8, -13.5], [-29.6, -12.5], [-29.5, -11.5], [-29.4, -10.5], [-29.3, -9.5], [-29.3, -8.5], [-29.3, -7.5],
  [-29.5, -6.6], [-29.9, -5.6], [-30.3, -4.7], [-30.8, -3.9], [-31.3, -3], [-31.8, -2.1], [-32.3, -1.3], [-32.9, -0.5], [-33.6, 0.2], [-34.4, 0.9],
  [-35.2, 1.5], [-36, 2.1], [-36.8, 2.7], [-37.6, 3.3], [-38.4, 3.9], [-39.1, 4.6], [-39.7, 5.4], [-40.2, 6.2], [-40.6, 7.2], [-40.9, 8.1],
  [-41, 9.1], [-41, 10.1], [-41, 11.1], [-40.8, 12.1], [-40.4, 13], [-39.8, 13.9], [-39.2, 14.7], [-38.6, 15.4], [-37.9, 16.1], [-37.1, 16.8],
  [-36.4, 17.4], [-35.5, 17.9], [-34.6, 18.4], [-33.6, 18.7], [-32.7, 19], [-31.7, 19.3], [-30.8, 19.6], [-29.8, 19.9], [-28.9, 20.1], [-27.9, 20.5],
  [-27, 20.9], [-26.1, 21.4], [-25.4, 22], [-24.7, 22.8], [-24.1, 23.6], [-23.5, 24.4], [-23.1, 25.3], [-22.6, 26.2], [-22.4, 27.1], [-22.3, 28.1],
  [-22.4, 29.1], [-22.6, 30.1], [-22.8, 31.1], [-23.1, 32], [-23.4, 33], [-23.7, 34], [-24, 34.9], [-24.3, 35.8], [-24.7, 36.8], [-25, 37.7],
  [-25.4, 38.6], [-25.7, 39.6], [-26.1, 40.5], [-26.4, 41.5], [-26.8, 42.4], [-27.1, 43.4], [-27.4, 44.3], [-27.6, 45.3], [-27.9, 46.2],
  [-28.2, 47.2], [-28.6, 48.1], [-29.1, 49], [-29.7, 49.8], [-30.4, 50.5], [-31.2, 51], [-32.1, 51.5], [-33, 52], [-33.9, 52.4], [-34.9, 52.7],
  [-35.8, 53], [-36.8, 53.1], [-37.8, 53.3], [-38.8, 53.4], [-39.8, 53.5], [-40.8, 53.6], [-41.8, 53.7], [-42.8, 53.8], [-43.8, 53.9], [-44.8, 54.1],
  [-45.7, 54.3], [-46.7, 54.6], [-47.6, 54.9], [-48.6, 55.2], [-49.5, 55.5], [-50.5, 55.8], [-51.4, 56.2], [-52.3, 56.6], [-53.2, 57.2],
  [-53.9, 57.9], [-54.5, 58.6], [-55, 59.5], [-55.4, 60.4], [-55.7, 61.4], [-55.9, 62.4], [-55.9, 63.4], [-55.8, 64.4], [-55.5, 65.3], [-55.1, 66.2],
  [-54.6, 67.1], [-54.1, 67.9], [-53.4, 68.7], [-52.7, 69.3], [-51.8, 69.9], [-50.9, 70.3], [-50, 70.8], [-49.1, 71.2], [-48.2, 71.6], [-47.3, 72],
  [-46.4, 72.5], [-45.6, 73.1], [-44.9, 73.8], [-44.2, 74.5], [-43.5, 75.2], [-42.8, 76], [-42.2, 76.7], [-41.6, 77.5], [-41.1, 78.4], [-40.7, 79.3],
  [-40.6, 80.3], [-40.5, 81.3], [-40.6, 82.3], [-40.7, 83.3], [-40.9, 84.3], [-41, 85.3], [-41.2, 86.3], [-41.4, 87.2], [-41.5, 88.2], [-41.8, 89.2],
  [-42.1, 90.2], [-42.5, 91.1], [-43, 91.9], [-43.7, 92.7], [-44.4, 93.4], [-45.1, 94.1], [-45.8, 94.8], [-46.5, 95.5], [-47.2, 96.2], [-48, 96.9],
  [-48.7, 97.5], [-49.6, 98], [-50.5, 98.5], [-51.4, 98.9], [-52.3, 99.2], [-53.3, 99.6], [-54.2, 100], [-55.1, 100.3], [-56, 100.8], [-56.9, 101.2],
  [-57.7, 101.8], [-58.5, 102.5], [-59.2, 103.2], [-59.9, 103.9], [-60.6, 104.6], [-61.3, 105.3], [-61.9, 106.1], [-62.4, 107], [-62.7, 107.9],
  [-62.9, 108.9], [-63, 109.9], [-63, 110.9], [-63, 111.9], [-63, 112.9], [-63, 113.9], [-62.8, 114.9], [-62.6, 115.9], [-62.1, 116.8],
  [-61.6, 117.6], [-61, 118.4], [-60.4, 119.2], [-59.7, 120], [-59.1, 120.8], [-58.6, 121.6], [-58.3, 122.6], [-58.1, 123.5], [-58, 124.5],
  [-58, 125.5], [-58, 126.5], [-58, 127.5], [-58.1, 128.5], [-58.3, 129.5], [-58.6, 130.5], [-58.9, 131.4], [-59.1, 132.4], [-59.1, 133.4],
  [-59.1, 134.4], [-58.9, 135.4], [-58.7, 136.4], [-58.4, 137.3], [-57.5, 137.6], [-56.5, 137.6], [-55.5, 137.6], [-54.5, 137.6], [-53.5, 137.6],
  [-52.5, 137.6], [-51.5, 137.6], [-50.5, 137.6], [-49.5, 137.6], [-48.5, 137.6], [-47.5, 137.6], [-46.5, 137.6], [-45.5, 137.6], [-44.5, 137.5],
  [-43.5, 137.5], [-42.5, 137.5], [-41.5, 137.5], [-40.5, 137.5], [-39.5, 137.5], [-38.5, 137.5], [-37, 137.5], [-35, 137.5], [-33, 137.5],
  [-31, 137.3], [-29, 136.9], [-27.1, 136.1], [-25.4, 135.1], [-23.9, 133.8], [-23, 132], [-22.4, 130.1], [-22.1, 128.1], [-22, 126.1], [-22, 124.1],
  [-22, 122.1], [-22, 120.1], [-22, 118.1], [-22, 116.1], [-22, 114.1], [-21.9, 112.1], [-21.8, 110.1], [-21.6, 108.1], [-21.5, 106.1],
  [-21.3, 104.1], [-21, 102.1], [-20.7, 100.1], [-20.3, 98.2], [-19.7, 96.3], [-18.8, 94.4], [-17.9, 92.7], [-16.6, 91.2], [-14.9, 90.1],
  [-13.1, 89.2], [-11.3, 88.3], [-9.3, 87.9], [-7.3, 87.6], [-5.3, 87.5], [-3.4, 87.3], [-1.3, 87.3], [0.7, 87.2], [2.7, 87.2], [4.7, 87.2],
  [6.7, 87.2], [8.7, 87.2], [10.7, 87.2], [12.7, 87.2], [14.7, 87.5], [16.6, 87.9], [18.6, 88.5], [20.3, 89.5], [21.6, 91], [22.8, 92.6], [24, 94.2],
  [25, 96], [25.9, 97.7], [26.8, 99.5], [27.7, 101.3], [28.6, 103.1], [29.5, 104.9], [30.4, 106.7], [31.4, 108.5], [32.4, 110.2], [33.3, 112],
  [34.2, 113.8], [34.9, 115.6], [35.5, 117.5], [35.6, 119.5], [35.6, 121.5], [35.6, 123.5], [35.2, 125.4], [34.2, 127.2], [33, 128.8], [31.6, 130.2],
  [30.2, 131.6], [28.5, 132.7], [26.7, 133.6], [24.9, 134.5], [23.1, 135.4], [21.4, 136.3], [19.6, 137.2], [17.7, 138], [15.8, 138.6], [13.9, 139.2],
  [11.9, 139.7], [10, 140.3], [8.1, 140.8], [6.2, 141.4], [4.2, 141.9], [2.3, 142.4], [0.3, 142.8], [-1.6, 143.2], [-3.6, 143.6], [-5.6, 144.1],
  [-7.5, 144.5], [-9.5, 145], [-11.3, 145.6], [-13.2, 146.4], [-15, 147.2], [-16.9, 148], [-18.8, 148.7], [-20.7, 149.1], [-22.7, 149.5],
  [-24.6, 149.8], [-26.2, 151], [-27.5, 152.5],
];
export const TOWN_ROAD_ID = 'town-road';
/** leg 2's drawn paths it stands in for */
export const OLD_ROAD: readonly string[] = ['forest-road', 'ford', 'forest-road-2', 'forest-flight-1', 'forest-road-3', 'forest-flight-2', 'village-road', 'north-road'];

/** THE STONE BRIDGE over the brook inside the main gate (the user, 2026-12-22: "this bridge inside the fort after the summer maze should be
 *  more stylish, use cobblestone"): along x -22, the road dead straight past both ends; its ends flush with the banks where these lie level
 *  across, a low arch walked on 16 treads, closed down to the bed. Parapets and posts stand outside the deck and are slide-off. Drawn by
 *  World Art from its solids (`brook-arch-*`) */
export const BROOK_ARCH = { x: -22, z: [118, 126], width: 3.6, treads: 16, crown: 0.6, parapet: { thick: 0.35, h: 0.6, piece: 1 }, post: { side: 0.5, h: 0.95 } } as const;
/** the deck's height at `u` (0 at the south end, 1 at the north) between the banks' own heights */
export const brookTop = (h0: number, h1: number, u: number): number => h0 + (h1 - h0) * u + BROOK_ARCH.crown * Math.sin(Math.PI * u);

/** What the road takes away: the lowest rice terrace (it runs over it; the rice camp stands there), and the two farmhouses by the
 *  second gate, whose roofs were steps over its wall (the Journey coder: take the whole group out). A roof that wide cannot shed him:
 *  a slide-off top finds its way off within 2 m. The houses that stand there now are lower on the wall's side of that rule: their roofs shed him in steps (summerFights.ts). */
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

  const decks = level.solids.filter((q) => ['town-bridge-deck', 'brook-arch-deck', 'bridge-step', 'bridge'].includes(q.tag ?? '')).map((q) => q.box).sort((p, q) => q.max.y - p.max.y);
  const h = (x: number, z: number) => {
    const t = level.terrain;
    const u = (x - t.originX) / t.cellSize;
    const v = (z - t.originZ) / t.cellSize;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = (a: number, b: number) => t.heights[b * t.cols + a];
    const g = (at(i, j) * (1 - (u - i)) + at(i + 1, j) * (u - i)) * (1 - (v - j)) + (at(i, j + 1) * (1 - (u - i)) + at(i + 1, j + 1) * (u - i)) * (v - j);
    // (on a deck, a plank or a step: its top)
    for (const b of decks) if (x >= b.min.x - 1e-6 && x <= b.max.x + 1e-6 && z >= b.min.z - 1e-6 && z <= b.max.z + 1e-6 && b.max.y > g && b.max.y < g + 7) return b.max.y;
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

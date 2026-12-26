// THE ROAD THROUGH THE WALLED VILLAGE (summerTown.ts; the user: "it should extend out to close the village"; and from the
// main gate no path was in view): from the red gate up the right bank to the arched bridge, through the main gate, past the rice
// camp and the houses, over the brook, to the second gate and the cliff road. One flowing line, drawn by hand on gentle ground
// (checked on 12 seeds) and rounded as a whole with the forest valley's `smoothWay`; the bridge, the stone bridge over the brook, the
// brook bridge by the mill and the second gate are held in place. It replaces leg 2's drawn road only while the village is on (`townRoad`):
// the layout keeps LEG2_ROAD, so no grading or planting moves.
import type { BarredGate, Level } from '../../core/contract';
import { box3, yawOf, type Box3 } from '../../core/math';
import { keepersOn, SUMMER_KEEPERS, SUMMER_WOOD_ON, TOWN_FIGHTS, townRoster, townShrine } from './summerFights';
import { campAlarm } from './summerAlarm';
import { SUMMER_TOWN } from './summerTown';
import type { LegStructures } from './types';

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
  [-21.5, 104.1], [-21.6, 102], [-21.7, 100], [-21.8, 97.9], [-21.9, 95.8], [-21.8, 93.8], [-21.6, 91.7], [-21.1, 89.7], [-20.0, 88.0], [-18.2, 86.8],
  [-16, 86.6], [-13.9, 86.6], [-11.8, 86.6], [-9.8, 86.6], [-7.6, 86.6], [-5.5, 86.6], [-3.4, 86.6], [-1.4, 86.6], [0.7, 86.6], [2.7, 86.6],
  [4.8, 86.6], [6.9, 86.6], [9.1, 86.6], [11.2, 86.7], [13.3, 86.9], [15.3, 87.2], [16.7, 87.4], [18.7, 87.9], [20.3, 89], [21.4, 90.6], [22.5, 92.4], [23.4, 94.2], [24.6, 96.1], [25.9, 97.7], [26.8, 99.5], [27.7, 101.3], [28.6, 103.1], [29.5, 104.9], [30.4, 106.7], [31.4, 108.5], [32.4, 110.2], [33.3, 112],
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
 *  second gate, whose roofs were steps over its wall (each goes as a whole group). A roof that wide cannot shed him:
 *  a slide-off top finds its way off within 2 m. The houses that stand there now are lower on the wall's side of that rule: their roofs shed him in steps (summerFights.ts). */
export const TOWN_TAKES = { terrace: { x0: -23.6, z0: 89.8, x1: -16.4, z1: 116.2 }, farmhouses: [[-7.5, 134.5], [8, 131]] } as const;

/** the ground's height */
function heightAt(level: Level, x: number, z: number): number {
  const t = level.terrain;
  const u = (x - t.originX) / t.cellSize;
  const v = (z - t.originZ) / t.cellSize;
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const at = (a: number, b: number) => t.heights[b * t.cols + a];
  return (at(i, j) * (1 - (u - i)) + at(i + 1, j) * (u - i)) * (1 - (v - j)) + (at(i, j + 1) * (1 - (u - i)) + at(i + 1, j + 1) * (u - i)) * (v - j);
}

/** LEG 2's TWO DEBUG STARTS on its old road (`?at=<id>`), moved onto this one, ids kept: the old ford lies in the wood's growth, the old
 *  hamlet gate before the wall. The first on the bridge's level end, past the bridge guard's sight; the second on the ground inside. */
export const TOWN_STARTS = [
  { id: 'leg2-ford', name: 'Leg 2: outside the main gate', at: [-39.5, 137.5], toward: [-37, 137.5] },
  { id: 'leg2-hamlet', name: 'Leg 2: inside the main gate', at: [-27.1, 136.1], toward: [-25.4, 135.1] },
] as const;

/**
 * The village's LAST STEP on the finished journey (`buildJourney`, after every late structure; only with SUMMER_TOWN_ON): takes out
 * what the road replaces, puts the road in its place, moves who and what moves, and brings leg 2's own record (`leg2`, the build's
 * entry in JOURNEY_PARTS) up to the level as it is now. Nothing is renumbered: a removed id stays unused.
 */
export function townRoad(level: Level, leg2?: LegStructures): void {
  const T = TOWN_TAKES.terrace;
  const inT = (x: number, z: number) => x > T.x0 && x < T.x1 && z > T.z0 && z < T.z1;
  level.rivers = level.rivers.filter((r) => !r.points.every((p) => inT(p.x, p.y)));
  level.zones = level.zones.filter((z) => !(z.tag === 'paddy' && inT((z.box.min.x + z.box.max.x) / 2, (z.box.min.z + z.box.max.z) / 2)));
  level.decor = level.decor.filter((d) => !(d.tag === 'paddy' && inT(d.pos.x, d.pos.z)));

  const gone = new Set<number>();
  for (const [fx, fz] of TOWN_TAKES.farmhouses) {
    const body = level.solids.find((s) => /^farm-/.test(s.tag ?? '') && fx > s.box.min.x && fx < s.box.max.x && fz > s.box.min.z && fz < s.box.max.z);
    if (body?.group === undefined) throw new Error(`no farmhouse at (${fx}, ${fz}) to take out`);
    gone.add(body.group);
    level.solids = level.solids.filter((s) => s.group !== body.group);
  }

  const decks = level.solids.filter((q) => ['town-bridge-deck', 'brook-arch-deck', 'bridge-step', 'bridge'].includes(q.tag ?? '')).map((q) => q.box).sort((p, q) => q.max.y - p.max.y);
  const h = (x: number, z: number) => {
    const g = heightAt(level, x, z);
    // (on a deck, a plank or a step: its top)
    for (const b of decks) if (x >= b.min.x - 1e-6 && x <= b.max.x + 1e-6 && z >= b.min.z - 1e-6 && z <= b.max.z + 1e-6 && b.max.y > g && b.max.y < g + 7) return b.max.y;
    return g;
  };
  townRoster(level, h);
  campAlarm(level); // (before the leg's records are copied)
  if (keepersOn()) {
    gateBar(level);
    noPerches(level);
  }
  const points = TOWN_ROAD.map(([x, z]) => ({ x, y: Math.round(h(x, z) * 1000) / 1000, z }));
  level.paths = [...(level.paths ?? []).filter((p) => !(p.leg === 2 && OLD_ROAD.includes(p.id))), { id: TOWN_ROAD_ID, leg: 2, width: 3.6, surface: 'earth', main: true, points }];
  if (SUMMER_WOOD_ON.on) clearPaths(level);
  const start = (s: NonNullable<Level['sections']>[number]) => {
    const q = TOWN_STARTS.find((p) => p.id === s.id);
    if (!q) return s;
    const [[x, z], [tx, tz]] = [q.at, q.toward];
    return { ...s, name: q.name, pos: { x, y: Math.round(h(x, z) * 1000) / 1000, z }, yaw: Math.round(yawOf({ x: tx - x, y: 0, z: tz - z }) * 1000) / 1000 };
  };
  level.sections = level.sections?.map(start);
  if (leg2) {
    leg2.sections = leg2.sections.map(start);
    townRecords(level, leg2, gone, points);
  }
}

/** THE MAZE's PATHS, and how far past its last point a trail that ends in the open must stay free too (its mouth) */
export const MAZE_PATHS: Readonly<Record<string, number>> = { [TOWN_ROAD_ID]: 0, 'left-path': 0, 'left-find': 0, 'falls-trail': 2.5 };

/** No tree on a path (the user, 2026-12-23: "this sakura also blocks the path directly, just remove it"). The wood's own trees keep off by themselves;
 *  this takes out whatever stood there before the paths were drawn: the tree and its trunk, nothing in its place, no other piece renumbered */
function clearPaths(level: Level): void {
  const ways = (level.paths ?? []).filter((p) => p.id in MAZE_PATHS).map((p) => {
    const q = p.points.map(({ x, z }) => ({ x, z }));
    const [a, b] = [q[q.length - 2], q[q.length - 1]];
    const k = MAZE_PATHS[p.id] / (Math.hypot(b.x - a.x, b.z - a.z) || 1);
    return { half: p.width / 2, q: k > 0 ? [...q, { x: b.x + (b.x - a.x) * k, z: b.z + (b.z - a.z) * k }] : q };
  });
  const onPath = (x: number, z: number, r: number) => ways.some(({ half, q }) => q.some((b, i) => {
    if (i === 0) return false;
    const a = q[i - 1];
    const [ex, ez] = [b.x - a.x, b.z - a.z];
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
    return Math.hypot(x - a.x - ex * t, z - a.z - ez * t) < half + r + 0.25;
  }));
  const mid = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
  const felled: { x: number; z: number }[] = [];
  level.solids = level.solids.filter((s) => {
    if (s.tag !== 'trunk') return true;
    const c = mid(s.box);
    if (!onPath(c.x, c.z, (s.box.max.x - s.box.min.x) / 2)) return true;
    felled.push(c);
    return false;
  });
  const TREES: readonly string[] = ['blossom', 'maple', 'pine'];
  const BRUSH: readonly string[] = ['bush', 'fern', 'grass', 'rock'];
  const bendWay = ways.filter((_, idx) => (level.paths ?? []).filter((p) => p.id in MAZE_PATHS)[idx]?.id === TOWN_ROAD_ID);
  const onBend = (x: number, z: number) => x >= -26 && x <= 18 && z >= 83 && z <= 106 && bendWay.some(({ half, q }) => q.some((b, i) => {
    if (i === 0) return false;
    const a = q[i - 1], [ex, ez] = [b.x - a.x, b.z - a.z];
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
    return Math.hypot(x - a.x - ex * t, z - a.z - ez * t) < half + 0.35;
  }));
  level.decor = level.decor.filter((d) => !(TREES.includes(d.kind) && felled.some((c) => Math.hypot(c.x - d.pos.x, c.z - d.pos.z) < 0.6)) && !(d.tag !== 'paddy' && BRUSH.includes(d.kind) && onBend(d.pos.x, d.pos.z)));
}

/** No perch over a gate keeper to throw from: an old trunk or boulder that stands more than 1.6 m over his feet within 26 m keeps its place and
 *  its look, but its top sheds a body, as the wood's own trunks do (the sakura maze's rule) */
function noPerches(level: Level): void {
  const K = SUMMER_KEEPERS;
  const posts = level.spawns.enemies.filter((e) => e.id === K.lieutenant.id || e.id === K.knight.id).map((e) => e.pos);
  for (const s of level.solids) {
    if (s.slideTop || (s.tag !== 'trunk' && s.tag !== 'rock')) continue;
    const over = posts.some((p) => s.box.max.y > p.y + 1.6 && Math.hypot(Math.max(s.box.min.x - p.x, p.x - s.box.max.x, 0), Math.max(s.box.min.z - p.z, p.z - s.box.max.z, 0)) <= 26);
    if (over) Object.assign(s, { slideTop: true, climbable: false });
  }
}

/** THE MAIN GATE's BAR (`SUMMER_KEEPERS`): from the bridge's top to the arch, as wide as the gateway. It lifts for good once the lieutenant and
 *  the knight have fallen, wherever they stand; his bandits need not. It does not shut behind the player. Put on the finished level here,
 *  since a leg's structures carry no barred gates. */
function gateBar(level: Level): void {
  const K = SUMMER_KEEPERS;
  const { main: M, bridge, gates } = SUMMER_TOWN;
  if ((level.barredGates ?? []).some((g) => g.id === gates.main)) throw new Error(`barred gate ${gates.main}: the id is taken`);
  const only = [K.lieutenant.id, K.knight.id];
  const groups = only.map((id) => {
    const e = level.spawns.enemies.find((q) => q.id === id);
    if (!e) throw new Error(`barred gate ${gates.main}: its keeper ${id} is not on the level`);
    return e.groupId;
  });
  const [x0, z0, x1, z1] = K.gate.court;
  (level.barredGates ??= []).push({
    id: gates.main, bar: [box3(M.x - K.gate.bar, bridge.top, M.z0, M.x + K.gate.bar, M.head, M.z1)], court: box3(x0, -20, z0, x1, 80, z1), groups, only, keepers: true,
    look: 'doors', // (cedar leaves with iron bands: plainly shut)
  });
}

/** THE EXIT's BAR (`TOWN_FIGHTS.exit`): shut from the load until everybody who belongs to the village has fallen, then up for good. The VERY LAST step of the build
 *  (`buildJourney`): it only adds a record to `Level.barredGates`, so no solid, enemy, tree or zone can move by it. Its nine are KEEPERS, not a court's members: they
 *  stand 100 m apart in three fights that never join, and a court's watchdog would call them all to a player who only looks round for 90 s; and a keeper who gets lost is
 *  put back on his post, so nobody can stay out of reach and hold it. It replaces no bar of `SUMMER_TOWN.shut` (a test's). */
export function villageExit(level: Level): void {
  if (SUMMER_TOWN.shut.has('exit')) return;
  const X = TOWN_FIGHTS.exit;
  const { exit: E, gates } = SUMMER_TOWN;
  if ((level.barredGates ?? []).some((g) => g.id === gates.exit)) throw new Error(`barred gate ${gates.exit}: the id is taken`);
  const [x0, z0, x1, z1] = X.court;
  const inside = level.spawns.enemies.filter((e) => e.pos.x > x0 && e.pos.x < x1 && e.pos.z > z0 && e.pos.z < z1);
  const [is, want] = [inside.map((e) => e.id).sort((a, b) => a - b).join(', '), [...X.members].sort((a, b) => a - b).join(', ')];
  if (is !== want) throw new Error(`barred gate ${gates.exit}: inside the village's ring stand ${is || 'nobody'}, but TOWN_FIGHTS.exit.members says ${want}`);
  // (down into the ground at its lowest, so nothing shows under it)
  let low = Infinity;
  for (let x = E.x - X.bar; x <= E.x + X.bar + 1e-9; x += X.bar / 2) for (let z = E.z0; z <= E.z1 + 1e-9; z += 0.25) low = Math.min(low, heightAt(level, x, z));
  const gate: BarredGate & { openFrom?: number } = {
    id: gates.exit, bar: [box3(E.x - X.bar, Math.round((low - 0.2) * 1000) / 1000, E.z0, E.x + X.bar, E.head, E.z1)], court: box3(x0, -20, z0, x1, 80, z1),
    groups: [...new Set(inside.map((e) => e.groupId))].sort((a, b) => a - b), only: [...X.members], keepers: true, courtName: X.name, openFrom: X.openFrom,
    look: 'doors', // (as the main gate: plainly a gate, and plainly shut)
  };
  level.barredGates = [...(level.barredGates ?? []), gate];
}

/** Leg 2's record of itself, as the validators and the walk tests read it (`journeyProblems`), after the village: the walked road; no
 *  farmhouse (`gone`: their groups), no squad and no fight that left; everybody who stayed as he stands on the level; the shrine and the
 *  leap's checkpoint where they are. Every list is a new one: nothing is written into what the leg was built from. (What the village
 *  itself adds stands in its own late structures' records.) */
function townRecords(level: Level, leg2: LegStructures, gone: ReadonlySet<number>, points: { x: number; y: number; z: number }[]): void {
  const C = leg2.checks;
  const [ex, ez] = TOWN_ROAD[TOWN_ROAD.length - 1];
  const on = C.road.findIndex((p) => Math.hypot(p.x - ex, p.z - ez) < 0.6);
  if (on < 0) throw new Error('the village road does not meet the cliff road');
  const theirs = leg2.applied?.groups ?? {};
  const squads = leg2.squads
    .map((q) => ({ ...q, members: level.spawns.enemies.filter((e) => e.leg === 2 && e.groupId === theirs[q.key]).map(({ groupId: _g, leg: _l, ...m }) => structuredClone(m)) }))
    .filter((q) => q.members.length);
  const left = new Set(leg2.squads.map((q) => q.key).filter((key) => !squads.some((q) => q.key === key)));
  leg2.squads = squads;
  if (leg2.applied) leg2.applied = { ...leg2.applied, groups: Object.fromEntries(Object.entries(theirs).filter(([key]) => !left.has(key))) };
  leg2.solids = leg2.solids.filter((s) => s.group === undefined || !gone.has(s.group));

  const S = townShrine();
  const nameNow = (name?: string) => (name === S.was ? S.name : name);
  leg2.checkpoints = leg2.checkpoints.map((c) => {
    const now = level.checkpoints.find((q) => q.leg === 2 && q.name === nameNow(c.name));
    if (!now) return c;
    const { id: _i, leg: _l, ...rest } = structuredClone(now);
    return rest;
  });

  // THE LOOKOUTS: an archer on one is reached by climbing it, a line of one move (for the rule that every archer can be reached; no
  // route of the level's: it wants no mark)
  const climbs = level.spawns.enemies.filter((e) => e.leg === 2 && e.class === 'archer').flatMap((e) => {
    const deck = level.solids.find((s) => s.tag === 'lookout-deck' && e.pos.x > s.box.min.x && e.pos.x < s.box.max.x && e.pos.z > s.box.min.z && e.pos.z < s.box.max.z && Math.abs(s.box.max.y - e.pos.y) < 0.05);
    if (!deck) return [];
    const z = deck.box.max.z + 0.6;
    return [{ kind: 'flank' as const, start: { x: e.pos.x, y: heightAt(level, e.pos.x, z), z }, end: { ...e.pos }, moves: [{ move: 'mantle' as const, at: { ...e.pos } }], par: 2 }];
  });
  leg2.routes = [...leg2.routes, ...climbs];

  leg2.checks = {
    ...C,
    road: [...points.slice(0, -1).map((p) => ({ ...p })), ...C.road.slice(on)],
    buildings: C.buildings.filter((b) => !gone.has(b.group)),
    fights: C.fights.filter((f) => !left.has(f.key)),
    shrines: C.shrines.map((s) => {
      if (s.name !== S.was) return s;
      const zones = level.checkpoints.find((q) => q.leg === 2 && q.name === S.name)?.activateZones;
      return { name: S.name, x: S.at[0], z: S.at[1], ...(zones ? { zones: structuredClone(zones) } : {}) };
    }),
  };
}

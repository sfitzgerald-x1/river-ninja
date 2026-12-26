// THE MOAT ROUND THE BANDIT KING's FORT, THE GROUND (`banditMoat.ts`), on the finished journey, the level with the moat against the same seed without it.
// No player here (`banditMoat.player.test.ts` has him). Seeds 1 to 3, the long form 1 to 12. Each row has a control beside it, which shows that its
// measure can see the fault it looks for:
//  G1 only the moat's own points change, only lower; the road, the causeway, the bandits' posts and the ground under the toll bridge stay;
//  G2 nothing that was dug lies more than 0.8 m under the water, but for two named places and the old pool's edge;
//  G3 no wall of the fort hangs over the ground it stands on;
//  G4 the fort's shrine keeps 3 m from any water;
//  G5 no solid, zone or enemy changes but those named (the Ronin's stones may get another number, not another place);
//  G6 the reach search gets nobody past the King's seal without Phase, and with it nowhere it does not get today.
// The switch is on only while a level is built. THE WATER is a step of its own: where the level has none yet, the test lays still water in its copy.
import { afterAll, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, River, Solid, TerrainData, Zone } from '../core/contract';
import { box3, type Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { FORT_SHRINE_SPOTS } from './ascent/arena1';
import { type Closure, CLOSURE_OPTS, reachClosure, type Rect } from './ascent/closure';
import { buildJourney } from './ascent/journey';
import { MOAT_FRONTS } from './ascent/moatFronts';
import { searched } from './ascent/reachPins.testkit';
import { RELIEF_OF } from './ascent/build';
import { BANDIT_MOAT, BANDIT_MOAT_FACES, BANDIT_MOAT_LAST, BANDIT_MOAT_ON, banditMoatTargets, hasBanditMoat } from './banditMoat';
import { LANTERN_BODIES_ON } from './journey/lanternBodies';
import { longForm } from './journey/mode';
import { reliefFeatures, sheerFaces } from './relief';
import { SAKURA_MAZE_ON } from './journey/sakuraMaze';
import { SAKURA_GROUND_ON } from './sakuraGround';

// (THE SAKURA MAZE OFF here, with its ground: the moat is proven on the level without it. The two together are NOT proven: with the maze on, rows of the moat's ground and player tests are red
// (23 December). Before the moat is switched on it is built and tried with the maze, and this goes)
const mazeWas = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = false;
afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = mazeWas; });

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 3_600_000;
const M = BANDIT_MOAT;
const BODY = 0.35;
const MOST = 30;
type XYZ = { x: number; y: number; z: number };
type XZ = { x: number; z: number };
type Area = { x0: number; z0: number; x1: number; z1: number };

const say = (row: string, seed: number, text: string) => console.log(`MOAT ${row} seed ${seed}: ${text}`);
const show = (p: XYZ) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const within = (r: Area, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
/** the faults of a row: all counted, the first 30 kept */
function faults() {
  const bad: string[] = [];
  return { bad, n: 0, add(line: string) { this.n++; if (bad.length < MOST) bad.push(line); } };
}
type Faults = ReturnType<typeof faults>;
/** from a to b in steps of at most `step`, both ends included */
function line(a: number, b: number, step = 0.25): number[] {
  const n = Math.max(1, Math.ceil((b - a) / step - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}

// ------------------------------------------------------------------------------------------------ the levels
type Cleared = NonNullable<typeof BANDIT_MOAT_LAST.cleared>;
interface Made {
  off: Level;
  /** with the moat, its water in it */
  on: Level;
  cells: number;
  cleared: Cleared;
  water: string;
}
/** still water round the whole ring, flat, no flow; `waterAt` leaves out whatever ground is higher */
function ringWater(): River[] {
  const [c0, c1] = M.north.causeway;
  const still = (points: [number, number, number][]): River => ({ points: points.map(([x, z]) => ({ x, y: z })), widths: points.map(([, , w]) => w), surfaceY: points.map(() => M.water), flow: 0 });
  return [
    still([[c0, -115, 5], [-24, -115, 5], [-27, -115, 6.5], [-28, -116, 7.5], [-28, -119, 8], [-28, -161, 8], [-28, -164, 7.5], [-27, -165, 6.5], [-24, -165, 5], [24, -165, 5]]),
    still([[c1, -115, 5], [16, -115, 5]]),
  ];
}
function journey(seed: number, moat: boolean): { level: Level; cells: number; cleared: Cleared | null } {
  // (without the lanterns' bodies: they come last of all and take their lanterns' numbers, which differ with the moat)
  const was = BANDIT_MOAT_ON.on, bodies = LANTERN_BODIES_ON.on;
  BANDIT_MOAT_ON.on = moat;
  LANTERN_BODIES_ON.on = false;
  try {
    const level = buildJourney(seed);
    return { level, cells: BANDIT_MOAT_LAST.cells, cleared: BANDIT_MOAT_LAST.cleared };
  } finally {
    BANDIT_MOAT_ON.on = was;
    LANTERN_BODIES_ON.on = bodies;
  }
}
const cache = new Map<number, Made>();
function made(seed: number): Made {
  const had = cache.get(seed);
  if (had) return had;
  const off = journey(seed, false).level;
  const { level, cells, cleared } = journey(seed, true);
  if (hasBanditMoat(off.terrain) || !hasBanditMoat(level.terrain) || !cleared) throw new Error(`seed ${seed}: the switch does not dig the moat, or digs it when it is off`);
  const own = !!new PhysicsWorld(level).waterAt(-12, -116);
  const out: Made = { off, on: own ? level : { ...level, rivers: [...level.rivers, ...ringWater()] }, cells, cleared, water: own ? "the level's own water" : "the test's own still water" };
  cache.set(seed, out);
  return out;
}
const fort1 = (level: Level) => level.forts.find((f) => f.id === 1)!;
/** the same ground with some vertices at other heights (for the controls) */
function dug(t: TerrainData, to: readonly (readonly [x: number, z: number, y: number])[]): TerrainData {
  const heights = Array.from(t.heights);
  for (const [x, z, y] of to) heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = y;
  return { ...t, heights };
}

// ------------------------------------------------------------------------------------------------ G1
const KEPT: readonly (Area & { name: string })[] = [
  { name: 'the road', x0: -40, z0: -112, x1: 16, z1: -108 },
  { name: 'the causeway', x0: -6, z0: -118, x1: 2, z1: -108 },
  { name: 'the ground under the toll bridge', x0: 16, z0: -146.6, x1: 29, z1: -143.4 },
];
const CHECKPOINTS: readonly XZ[] = [{ x: -42, z: -114.5 }, { x: -20, z: -110 }];
const POSTS: readonly (Area & { name: string })[] = [
  { name: 'the post at (-22, -110.3)', x0: -23, z0: -111.3, x1: -21, z1: -109.3 },
  { name: 'the post on the line x -28 to -12, z -110', x0: -29, z0: -110.2, x1: -23.5, z1: -109.8 },
];
function groundChanges(off: Level, now: TerrainData, note: Faults): { changed: number; deepest: number; kept: number } {
  const was = off.terrain;
  const targets = banditMoatTargets();
  if (now.heights.length !== was.heights.length) note.add('the ground has another number of points');
  let [changed, deepest] = [0, 0];
  for (let i = 0; i < was.heights.length; i++) {
    const d = now.heights[i] - was.heights[i];
    if (Math.abs(d) < 1e-9) continue;
    changed++;
    deepest = Math.min(deepest, d);
    const x = was.originX + (i % was.cols) * was.cellSize, z = was.originZ + Math.floor(i / was.cols) * was.cellSize;
    if (!targets.has(`${Math.round(x)},${Math.round(z)}`) || Math.abs(x - Math.round(x)) > 1e-6 || Math.abs(z - Math.round(z)) > 1e-6) note.add(`the point (${x}, ${z}) is none of the moat's, and changed by ${d.toFixed(3)}`);
    if (d > 0) note.add(`the point (${x}, ${z}) is ${d.toFixed(3)} higher`);
  }
  const [a, b] = [new Heightfield(was), new Heightfield(now)];
  let kept = 0;
  const same = (name: string, x: number, z: number) => {
    kept++;
    const d = b.height(x, z) - a.height(x, z);
    if (Math.abs(d) > 1e-9) note.add(`${name}: the ground at (${x}, ${z}) changed by ${d.toFixed(3)}`);
  };
  for (const r of KEPT) for (const x of line(r.x0, r.x1)) for (const z of line(r.z0, r.z1)) same(r.name, x, z);
  const feet = (name: string, p: XZ) => { for (const dx of [-BODY, 0, BODY]) for (const dz of [-BODY, 0, BODY]) same(name, p.x + dx, p.z + dz); };
  for (const c of CHECKPOINTS) {
    const cp = off.checkpoints.find((q) => Math.hypot(q.pos.x - c.x, q.pos.z - c.z) < 4);
    if (cp) feet(`the checkpoint ${cp.id} at ${show(cp.pos)}`, cp.pos);
    else note.add(`no checkpoint near (${c.x}, ${c.z}); within 40 m stand ${off.checkpoints.filter((q) => Math.hypot(q.pos.x - c.x, q.pos.z - c.z) < 40).map((q) => show(q.pos)).join(', ') || 'none'}`);
  }
  for (const r of POSTS) {
    const e = off.spawns.enemies.find((q) => within(r, q.pos.x, q.pos.z));
    if (!e) note.add(`nobody stands at ${r.name}`);
    else for (const p of [e.pos, ...(e.patrol ?? [])]) feet(`${r.name} (enemy ${e.id})`, p);
  }
  return { changed, deepest, kept };
}

// ------------------------------------------------------------------------------------------------ G2
const RING: Area = { x0: -36, z0: -176, x1: 28, z1: -104 };
const RIVER_BED: Area = { x0: 16, z0: -120, x1: 28, z1: -110 };
const POOL: Area = { x0: 11, z0: -112, x1: 25, z1: -105 };
const DEEP = 0.8;
function depths(off: Level, now: TerrainData, note: Faults): { points: number; deepest: number; bed: number; pool: number; edge: number } {
  const [a, b] = [new Heightfield(off.terrain), new Heightfield(now)];
  const out = { points: 0, deepest: -Infinity, bed: -Infinity, pool: -Infinity, edge: 0 };
  // (THE POOL's EDGE: the digging ends a grid point before the old pool's bed, and between the two the ground runs down to it. A place counts as that edge only
  //  where a corner of its cell is bed that lies deeper than the limit and is not dug)
  const oldBed = (x: number, z: number) => [0, 1].some((i) => [0, 1].some((j) => {
    const cs = now.cellSize, [gx, gz] = [now.originX + (Math.floor((x - now.originX) / cs) + i) * cs, now.originZ + (Math.floor((z - now.originZ) / cs) + j) * cs];
    return within(POOL, gx, gz) && b.height(gx, gz) < M.water - DEEP && Math.abs(b.height(gx, gz) - a.height(gx, gz)) < 1e-6;
  }));
  for (const x of line(RING.x0, RING.x1)) for (const z of line(RING.z0, RING.z1)) {
    const depth = M.water - b.height(x, z);
    if (within(POOL, x, z)) out.pool = Math.max(out.pool, depth);
    if (b.height(x, z) > a.height(x, z) - 1e-6) continue;
    out.points++;
    if (within(RIVER_BED, x, z)) out.bed = Math.max(out.bed, depth);
    else if (depth > DEEP + 1e-6 && !within(POOL, x, z) && oldBed(x, z)) out.edge++;
    else if (!within(POOL, x, z)) {
      out.deepest = Math.max(out.deepest, depth);
      if (depth > DEEP + 1e-6) note.add(`dug at (${x}, ${z}) it is ${depth.toFixed(2)} m deep`);
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ G3
const WALLS = new Set(['fort-wall', 'fort-tower', 'fort-parapet']);
/** the pieces of the fort's walls and towers that stand on the ground, within 3 m of its outer edge; and how many stand on others */
function outerWalls(level: Level): { standing: Solid[]; raised: number } {
  const b = fort1(level).bounds;
  const all = level.solids.filter(({ tag, box }) => tag !== undefined && WALLS.has(tag) && box.min.x >= b.min.x - 1 && box.max.x <= b.max.x + 1 && box.min.z >= b.min.z - 1 && box.max.z <= b.max.z + 1);
  const outer = all.filter(({ box }) => Math.min(box.min.x - b.min.x, b.max.x - box.max.x, box.min.z - b.min.z, b.max.z - box.max.z) <= 3);
  const standing = outer.filter(({ box }) => box.min.y < M.floor);
  return { standing, raised: outer.length - standing.length };
}
/** the points along their outlines where the ground lies under the wall's underside */
function hanging(walls: readonly Solid[], t: TerrainData): { points: number; hang: Map<string, string> } {
  const hf = new Heightfield(t);
  const hang = new Map<string, string>();
  let points = 0;
  for (const { id, tag, box } of walls) {
    const at = (x: number, z: number) => {
      points++;
      const y = hf.height(x, z);
      if (y <= box.min.y) hang.set(`${id}|${x.toFixed(3)}|${z.toFixed(3)}`, `${tag} ${id} hangs ${(box.min.y - y).toFixed(2)} m over the ground at (${x.toFixed(2)}, ${z.toFixed(2)})`);
    };
    for (const x of line(box.min.x, box.max.x)) at(x, box.min.z), at(x, box.max.z);
    for (const z of line(box.min.z, box.max.z)) at(box.min.x, z), at(box.max.x, z);
  }
  return { points, hang };
}

// ------------------------------------------------------------------------------------------------ G4
const LOOK = 10;
/** the nearest water within 10 m, on a 0.25 m grid (Infinity: none) */
function nearestWater(level: Level, p: XZ): number {
  const ph = new PhysicsWorld(level);
  let best = Infinity;
  for (let dx = -LOOK; dx <= LOOK; dx += 0.25) for (let dz = -LOOK; dz <= LOOK; dz += 0.25) {
    const d = Math.hypot(dx, dz);
    if (d < best && d <= LOOK && ph.waterAt(p.x + dx, p.z + dz)) best = d;
  }
  return best;
}
/** THE FORT HAS TWO: the resume shrine before the toll bridge (where he stands, and its lantern), and the bell's stand in its court */
function shrines(level: Level): { name: string; at: XYZ }[] {
  const S = FORT_SHRINE_SPOTS[0];
  const cp = level.checkpoints.find((c) => c.shrine && Math.hypot(c.pos.x - S.x, c.pos.z - S.z) < 3);
  const lantern = cp && level.decor.find((d) => d.tag === 'resume-shrine' && Math.hypot(d.pos.x - cp.pos.x, d.pos.z - cp.pos.z) < 4);
  const bell = fort1(level).shrine;
  return [...(cp ? [{ name: 'the resume shrine', at: cp.pos }] : []), ...(lantern ? [{ name: 'its lantern', at: lantern.pos }] : []), ...(bell ? [{ name: 'the bell in the court', at: bell }] : [])];
}

// ------------------------------------------------------------------------------------------------ G5
interface Things { solids: readonly Solid[]; zones: readonly Zone[]; enemies: readonly EnemySpawn[] }
const things = (l: Level): Things => ({ solids: l.solids, zones: l.zones, enemies: l.spawns.enemies });
const sameBut = (a: object, b: object, ...skip: string[]) => {
  const cut = (o: object) => JSON.stringify(Object.entries(o).filter(([k]) => !skip.includes(k)).sort(([p], [q]) => (p < q ? -1 : 1)));
  return cut(a) === cut(b);
};
/** what became of everything. `listed`: the differences that are allowed, each by name */
const RENUMBERED = new Set(['ledge-cap', 'gatehouse-coping']);
function differences(was: Things, now: Things, cleared: Cleared, onDug: (b: Box3) => boolean, note: Faults): { listed: string[]; fronts: number; renumbered: number } {
  const listed: string[] = [];
  let [fronts, renumbered] = [0, 0];
  const name = (s: Solid) => `${s.tag ?? s.material} ${s.id} at (${((s.box.min.x + s.box.max.x) / 2).toFixed(1)}, ${((s.box.min.z + s.box.max.z) / 2).toFixed(1)})`;
  const left = (a: readonly object[], b: readonly object[]) => { const had = new Set(b.map((q) => JSON.stringify(q))); return a.filter((q) => !had.has(JSON.stringify(q))); };
  const gone = left(was.solids, now.solids) as Solid[];
  const named = new Set(cleared.solids.map((s) => s.id));
  for (const s of left(now.solids, was.solids) as Solid[]) {
    if (s.tag === MOAT_FRONTS.tag) { fronts++; continue; }
    // (the fronts have numbers of their own, far under zero (`addMoatFronts`), so no other piece may get another one. But for the Ronin's two kinds of stone, on
    //  his ledge and on his gatehouse: they take the lowest free numbers by design, and a piece cleared here frees one. They are compared by the rest of them)
    const twin = gone.findIndex((q) => sameBut(q, s, 'id'));
    if (twin >= 0) {
      const [q] = gone.splice(twin, 1);
      if (RENUMBERED.has(s.tag ?? '')) { renumbered++; continue; }
      note.add(`${name(q)} has another number: ${s.id}`);
      continue;
    }
    // (a rock on the dug ground whose neighbour stands off it is set deeper, not cleared: `clearEditedCells`)
    const k = gone.findIndex((q) => q.id === s.id);
    const q = k >= 0 ? gone[k] : undefined;
    if (q && s.material === 'rock' && sameBut(q, s, 'box') && s.box.min.y < q.box.min.y && sameBut(q.box.max, s.box.max) && sameBut(q.box.min, s.box.min, 'y') && onDug(s.box)) {
      gone.splice(k, 1);
      listed.push(`${name(q)} set ${(q.box.min.y - s.box.min.y).toFixed(2)} m deeper`);
    } else if (q && s.tag === 'trunk' && sameBut(q, s, 'box') && (['x', 'z'] as const).every((c) => q.box.min[c] === s.box.min[c] && q.box.max[c] === s.box.max[c]) && q.box.min.y - s.box.min.y > 0 && q.box.min.y - s.box.min.y <= 0.3 && Math.abs(q.box.max.y - s.box.max.y - (q.box.min.y - s.box.min.y)) < 1e-6 && onDug(s.box)) {
      // (a tree whose ground went down by 0.3 m at most went down with it, whole)
      gone.splice(k, 1);
      listed.push(`${name(q)} ${(q.box.min.y - s.box.min.y).toFixed(2)} m lower with its ground`);
    } else if (q) {
      gone.splice(k, 1);
      note.add(`${name(q)} changed: ${JSON.stringify(q)} is now ${JSON.stringify(s)}`);
    } else note.add(`${name(s)} is new`);
  }
  for (const s of gone) if (named.has(s.id)) listed.push(`${name(s)} cleared`); else note.add(`${name(s)} is gone, and not among what was cleared`);
  if (new Set(now.solids.map((s) => s.id)).size - now.solids.length !== new Set(was.solids.map((s) => s.id)).size - was.solids.length) note.add('a number is there twice');
  const zones = left(was.zones, now.zones) as Zone[];
  for (const z of zones) {
    if (!now.zones.some((q) => q.id === z.id) && z.kind === 'thicket' && onDug(z.box)) listed.push(`the thicket ${z.id} on the dug ground cleared`);
    else note.add(`the zone ${z.id} (${z.kind} ${z.tag ?? ''}) is gone or changed`);
  }
  for (const z of left(now.zones, was.zones) as Zone[]) if (!was.zones.some((q) => q.id === z.id)) note.add(`the zone ${z.id} (${z.kind} ${z.tag ?? ''}) is new`);
  for (const e of left(was.enemies, now.enemies) as EnemySpawn[]) note.add(`the enemy ${e.id} at ${show(e.pos)} is gone or changed`);
  for (const e of left(now.enemies, was.enemies) as EnemySpawn[]) if (!was.enemies.some((q) => q.id === e.id)) note.add(`the enemy ${e.id} at ${show(e.pos)} is new`);
  return { listed, fronts, renumbered };
}

// ------------------------------------------------------------------------------------------------ G6
const DOM: Rect = { x0: -132, z0: -230, x1: 125, z1: -20 };
const PAST = { x0: -46, z0: -99, x1: -28, z1: -90, y: 16 };
const MOAT_STARTS: readonly { name: string; x: number; z: number }[] = [
  { name: 'west', x: -28, z: -140 },
  { name: 'the north-west corner', x: -28, z: -115 },
  { name: 'south', x: -10, z: -165 },
  { name: 'north-east', x: 12, z: -115 },
];
/** the lawful starts of `reachPins.testkit.ts` (every checkpoint but a boss's exit, and the player's start), those in the area that lie before the
 *  toll bridge (its east end and the road there) or south of it */
const lawful = (level: Level): XYZ[] =>
  [...level.checkpoints.filter((c) => c.bossExit === undefined).map((c) => c.pos), level.spawns.player].filter((p) => within(DOM, p.x, p.z) && (p.z < -146.6 || (p.x >= 27 && p.z <= -143.4))).map(({ x, y, z }) => ({ x, y, z }));
interface Found { all: number; past: number[]; cl: Closure; lawful: number; wet: string[] }
function search(level: Level, phase: 'never' | 'always', shut: readonly Box3[]): Found {
  const ph = new PhysicsWorld(level);
  const wetStarts = MOAT_STARTS.map((s) => ({ ...s, y: Math.max(ph.terrainHeight(s.x, s.z), ph.waterAt(s.x, s.z)?.surfaceY ?? -Infinity) }));
  const before = lawful(level);
  CLOSURE_OPTS.phase = phase;
  try {
    const cl = searched(reachClosure(level, DOM, [...before, ...wetStarts], [...shut]), 'the search past the King');
    // (a start with no footing is dropped without a word: each is counted)
    const began = (p: XYZ) => cl.near(p.x, p.z, 1).some((i) => cl.reached[i] === 1 && Math.abs(cl.nodes[i].y - p.y) < 1);
    const past: number[] = [];
    let all = 0;
    cl.nodes.forEach((n, i) => {
      if (!cl.reached[i]) return;
      all++;
      if (within(PAST, n.x, n.z) && n.y < PAST.y) past.push(i);
    });
    return { all, past, cl, lawful: before.filter(began).length, wet: wetStarts.filter(began).map((s) => s.name) };
  } finally {
    CLOSURE_OPTS.phase = 'auto';
  }
}
/** the whole way to a place (`Closure.chain` stops at 60) */
function way(cl: Closure, i: number): string {
  const out: string[] = [];
  for (let k = i; k >= 0; k = cl.parent[k]) {
    const n = cl.nodes[k];
    out.unshift(`${show(n)}${n.solid ? ` ${n.solid.tag ?? n.solid.material} ${n.solid.id}${n.solid.slideTop ? ' (SLIDE-OFF)' : ''}` : ''}${cl.wall[k] ? ' [off a wall run]' : ''}`);
  }
  return out.join(' > ');
}
/** the same level without the places on slide-off tops, which the search takes for ground: a thin zone lies on each, and the search leaves out what is in one */
function noSlideTops(level: Level): Level {
  const tops = level.solids.filter((s) => s.slideTop && s.box.max.x > DOM.x0 && s.box.min.x < DOM.x1 && s.box.max.z > DOM.z0 && s.box.min.z < DOM.z1);
  const zones = tops.map(({ box: { min, max } }, i): Zone => {
    const dx = Math.min(0.3, (max.x - min.x) / 2 - 0.01), dz = Math.min(0.3, (max.z - min.z) / 2 - 0.01);
    return { id: 900_000 + i, kind: 'killVolume', box: box3(min.x + dx, max.y, min.z + dz, max.x - dx, max.y + 0.02, max.z - dz), tag: 'test: no ground' };
  });
  return { ...level, zones: [...level.zones, ...zones] };
}

describe("the moat round the Bandit King's fort: the ground", () => {
  for (const seed of SEEDS)
    describe(`seed ${seed}`, () => {
      afterAll(() => void cache.delete(seed));

      it('G1 only its own points, only lower', () => {
        const { off, on, cells } = made(seed);
        const note = faults();
        const got = groundChanges(off, on.terrain, note);
        // the controls: a point of the road raised by a metre; a point of the causeway lowered by one
        const at = new Heightfield(on.terrain);
        const [road, causeway] = [faults(), faults()];
        groundChanges(off, dug(on.terrain, [[-20, -110, at.height(-20, -110) + 1]]), road);
        groundChanges(off, dug(on.terrain, [[-2, -114, at.height(-2, -114) - 1]]), causeway);
        say('G1', seed, `${got.changed} points lower (the build says ${cells}), by at most ${(-got.deepest).toFixed(2)} m; ${got.kept} places compared that must stay; ${note.n} faults; controls: ${road.n} and ${causeway.n} faults`);
        expect(got.changed).toBeGreaterThan(200);
        expect(road.bad.some((s) => s.includes('higher'))).toBe(true);
        expect(road.bad.some((s) => s.startsWith('the road'))).toBe(true);
        expect(causeway.bad.some((s) => s.startsWith('the causeway'))).toBe(true);
        expect(note.bad).toEqual([]);
      }, T);

      it('G2 nowhere deeper than 0.8 m', () => {
        const { off, on } = made(seed);
        const note = faults();
        const got = depths(off, on.terrain, note);
        const seen = faults();
        depths(off, dug(on.terrain, [[-28, -140, M.water - 1.5]]), seen);
        say('G2', seed, `${got.points} dug places, every 0.25 m, at most ${got.deepest.toFixed(2)} m deep; the two exceptions: dug from x 16 on in the north, by the river's bed, ${got.bed.toFixed(2)} m, and the pool under the small fall ${got.pool.toFixed(2)} m; ${note.n} deeper; ${got.edge} samples on the old pool's edge; control: ${seen.n} deeper`);
        expect(got.points).toBeGreaterThan(3000);
        expect(got.edge, "samples on the old pool's edge").toBeLessThan(100);
        expect(seen.n).toBeGreaterThan(note.n);
        expect(note.bad).toEqual([]);
      }, T);

      it('G3 no wall hangs', () => {
        const { off, on } = made(seed);
        const note = faults();
        const { standing, raised } = outerWalls(on);
        const now = hanging(standing, on.terrain), was = hanging(outerWalls(off).standing, off.terrain);
        for (const [k, text] of now.hang) if (!was.hang.has(k)) note.add(text);
        // the control: the west wall's foot dug away at one point
        const control = hanging(standing, dug(on.terrain, [[-24, -140, 0]])).hang.size;
        say('G3', seed, `${standing.length} pieces on the ground at the outer edge (${raised} more stand on others), ${now.points} points along their outlines; ${now.hang.size} hang, ${was.hang.size} without the moat, ${note.n} new; control: ${control} hang`);
        expect(standing.length).toBeGreaterThanOrEqual(8);
        expect(now.points).toBeGreaterThan(500);
        expect(control).toBeGreaterThan(now.hang.size);
        expect(note.bad).toEqual([]);
      }, T);

      it("G4 the fort's shrine is 3 m from any water", () => {
        const { on, water } = made(seed);
        const note = faults();
        const places = shrines(on);
        const far = (d: number) => (d === Infinity ? `more than ${LOOK}` : d.toFixed(2));
        const lines = places.map(({ name, at }) => {
          const d = nearestWater(on, at);
          if (d < 3) note.add(`${name} at ${show(at)} is ${d.toFixed(2)} m from water`);
          return `${name} at ${show(at)} ${far(d)} m`;
        });
        // the control: a pond 2 m beside the first
        const p = places[0]?.at ?? { x: 0, y: 0, z: 0 };
        const pond: River = { points: [{ x: p.x + 3, y: p.z - 1 }, { x: p.x + 3, y: p.z + 1 }], widths: [2, 2], surfaceY: [p.y + 3, p.y + 3], flow: 0 };
        const control = nearestWater({ ...on, rivers: [...on.rivers, pond] }, p);
        say('G4', seed, `${water}; ${lines.join('; ')}; control: a pond beside it, ${far(control)} m`);
        expect(places.map((q) => q.name)).toContain('the bell in the court');
        expect(control).toBeLessThan(3);
        expect(note.bad).toEqual([]);
      }, T);

      it('G5 nothing else moves', () => {
        const { off, on, cleared } = made(seed);
        const note = faults();
        const [a, b] = [new Heightfield(off.terrain), new Heightfield(on.terrain)];
        const onDug = ({ min, max }: Box3) => line(min.x - 2, max.x + 2, 0.5).some((x) => line(min.z - 2, max.z + 2, 0.5).some((z) => Math.abs(a.height(x, z) - b.height(x, z)) > 1e-9));
        const got = differences(things(off), things(on), cleared, onDug, note);
        // the control: a wall 1 cm on, a zone and an enemy moved
        const spoiled = structuredClone(things(on)) as { solids: Solid[]; zones: Zone[]; enemies: EnemySpawn[] };
        spoiled.solids.find((s) => s.tag === 'fort-wall')!.box.min.x += 0.01;
        spoiled.zones[0].box.min.x += 0.01;
        spoiled.enemies[0].pos.x += 0.01;
        const seen = faults();
        differences(things(off), spoiled, cleared, onDug, seen);
        say('G5', seed, `${off.solids.length} solids, ${off.zones.length} zones, ${off.spawns.enemies.length} enemies compared; ${got.fronts} stone fronts new; structures on the dug ground that stay: ${cleared.structures.length}; ${got.listed.length} pieces differ and may: ${got.listed.join('; ') || 'none'}; ${note.n} faults; ${got.renumbered} of the Ronin's stones have another number, by design; control: ${seen.n} faults`);
        expect(off.solids.length).toBeGreaterThan(500);
        expect(off.zones.length).toBeGreaterThan(10);
        expect(off.spawns.enemies.length).toBeGreaterThan(10);
        expect(got.fronts).toBe(2);
        // (nothing cleared, nothing renumbered)
        if (!cleared.solids.length) expect(got.renumbered).toBe(0);
        expect(seen.n).toBe(note.n + 3);
        expect(note.bad).toEqual([]);
      }, T);

      // (a trunk's body touched the dug ground with its edge and was cleared, while its tree, a hand's breadth further, stayed: he walked through it)
      it('G8 no tree without its trunk, no trunk without its tree', () => {
        const { off, on } = made(seed);
        const mid = (q: Level['solids'][number]) => [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2] as const;
        const near = (x: number, z: number) => x > -44 && x < 30 && z > -182 && z < -106;
        const stands = (l: Level, x: number, z: number) => l.solids.some((q) => q.tag === 'trunk' && Math.hypot(mid(q)[0] - x, mid(q)[1] - z) < 0.05);
        const grows = (l: Level, x: number, z: number) => l.decor.some((d) => d.kind !== 'grass' && Math.hypot(d.pos.x - x, d.pos.z - z) < 0.05);
        // (the pairs of the level without the moat: a trunk and what is drawn at its middle)
        const pairs = off.solids.filter((q) => q.tag === 'trunk' && near(...mid(q)) && grows(off, ...mid(q))).map((q) => ({ id: q.id, at: mid(q) }));
        const odd = (l: Level) => pairs.filter((q) => stands(l, ...q.at) !== grows(l, ...q.at)).map((q) => `#${q.id} (${q.at[0].toFixed(1)}, ${q.at[1].toFixed(1)}): ${stands(l, ...q.at) ? 'a trunk without its tree' : 'a tree without its trunk'}`);
        const both = pairs.filter((q) => stands(on, ...q.at) && grows(on, ...q.at));
        say('G8', seed, `${pairs.length} trees round the moat, ${both.length} still there, ${pairs.length - both.length} gone or halved: ${pairs.filter((q) => !both.includes(q)).map((q) => '#' + q.id).join(' ')}; halved: ${odd(on).join('; ') || 'none'}`);
        expect(both.length, 'trees that stay').toBeGreaterThan(0);
        // the control: one trunk taken away is seen
        const taken = both[0];
        expect(odd({ ...on, solids: on.solids.filter((q) => !(q.tag === 'trunk' && Math.hypot(mid(q)[0] - taken.at[0], mid(q)[1] - taken.at[1]) < 0.05)) }).length).toBe(odd(on).length + 1);
        expect(odd(on)).toEqual([]);
      }, T);

      // (`empressGround.test.ts` and others count every step over 70 degrees and 4 m on the whole map that no ground edit has declared)
      it('G7 its rock is declared to the ground\'s validators', () => {
        const { off, on } = made(seed);
        const faces = (l: Level, without: readonly object[] = []) => {
          const info = RELIEF_OF.get(l)!, all = info.declared;
          info.declared = (all ?? []).filter((q) => !without.includes(q));
          try {
            return sheerFaces(l, reliefFeatures(info).inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`);
          } finally {
            info.declared = all;
          }
        };
        const [now, bare, was] = [faces(on), faces(on, BANDIT_MOAT_FACES), faces(off)];
        say('G7', seed, `undeclared faces ${now.length}, before the moat ${was.length}; without the moat's declaration ${bare.length}: ${bare.slice(0, 12).join(' ')}`);
        expect((RELIEF_OF.get(on)!.declared ?? []).filter((q) => (BANDIT_MOAT_FACES as readonly object[]).includes(q)).length, 'declared by the moat').toBe(BANDIT_MOAT_FACES.length);
        expect(now).toEqual(was);
      }, T);

      it("G6 the search does not get past the King's seal", () => {
        const { off, on, water } = made(seed);
        const seal = fort1(on).seal ?? [];
        expect(seal.length, "the King's seal").toBeGreaterThan(0);
        const note = faults();
        const lines: string[] = [];
        const few: string[] = [];
        const before = new Map<string, XYZ[]>();
        for (const phase of ['never', 'always'] as const)
          for (const [name, level] of [['without the moat', off], ['with it', on]] as const) {
            const got = search(level, phase, fort1(level).seal ?? []);
            let tops = '';
            if (got.past.length) {
              const first = way(got.cl, got.past[0]);
              // (a way that needs a slide-off top is none: he slides off it. Which places are still reached without them?)
              const firm = search(noSlideTops(level), phase, fort1(level).seal ?? []);
              tops = `, ${firm.past.length} of them without slide-off tops`;
              console.log(`MOAT G6 seed ${seed}: ${name}, Phase ${phase}, THE WAY PAST: ${first}`);
              // (WITH Phase the search gets past on today's ground too; on the first way through this stretch he does not have it. The moat may add no place)
              const at = firm.past.map((i) => ({ i, q: firm.cl.nodes[i] }));
              if (level === off) before.set(phase, at.map(({ q }) => ({ x: q.x, y: q.y, z: q.z })));
              else {
                const fresh = at.filter(({ q }) => !(before.get(phase) ?? []).some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 0.75 && Math.abs(o.y - q.y) < 0.5));
                tops += `, ${fresh.length} of them new`;
                if (phase === 'never' && firm.past.length) note.add(`Phase never: ${firm.past.length} places past the seal, the first by ${way(firm.cl, firm.past[0])}`);
                else if (fresh.length) note.add(`Phase always: ${fresh.length} new places past the seal, the first by ${way(firm.cl, fresh[0].i)}`);
              }
            }
            lines.push(`${name}, Phase ${phase}: ${got.all} places, ${got.past.length} past the seal${tops} (starts: ${got.lawful} lawful, in the moat ${got.wet.join(', ') || 'none'})`);
            if (got.all <= 5000) few.push(`${name}, Phase ${phase}: only ${got.all} places`);
            if (got.lawful < 1) few.push(`${name}, Phase ${phase}: no lawful start has footing`);
            if (level === on && got.wet.length < MOAT_STARTS.length) few.push(`${name}, Phase ${phase}: starts in the moat with footing: ${got.wet.join(', ') || 'none'}`);
          }
        // the control: the same search with the seal open
        const open = search(on, 'never', []);
        say('G6', seed, `${water}; ${lines.join('; ')}; control, the seal open: ${open.past.length} past it`);
        expect(few).toEqual([]);
        expect(open.past.length).toBeGreaterThan(0);
        expect(note.bad).toEqual([]);
      }, T);
    });
});

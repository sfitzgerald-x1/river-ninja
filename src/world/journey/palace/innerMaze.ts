// THE FORTRESS's INDOOR COMBAT MAZE, STAGE 1: THE WALKABLE SHELL. Five rooms, their side rooms, the passages and the shrine between the
// outer gate (z 752) and the sanmon (gate 1, z 787.8), on one level floor (66; the valley's lift makes it 78), in the old outer court K1 + K0 + K2.
// Stretched, unlifted coordinates. Plain surfaces with their own tags (`maze-…`) for the interior art; every door stands open, under a lintel
// high enough for `fitBar` (over 3 m) to hang a bar beneath it later.
//
// ONE MASS: what lies between two rooms is solid, never a hollow: no closed pocket for anybody to be thrown into. The outer walls and their
// copings end at 80.5, over the curtain's and the yard's (80): nobody comes onto these roofs from outside, or over them into the drill yard. But for
// the south wall, 79.5: it stands right behind the curtain, whose own coping sheds northward and needs a lower top there (`capExitProblems`). ONE ROOF, 79.5, over
// every room and every mass: any top lower than that before gate 1 counts as a footing toward it (`gates.test.ts`, 1e), and any within 12 m over the
// shrine as the far side of a barrier (`shrineBarriers.ts`).
//
// WHERE THE BUILT FORTRESS DECIDES (the drawing differs):
//  - THE ENTRY is x 23 … 29, not 26 … 32: the fortress's own gate (gate 20) opens at x 24 … 28, and from 26 only 2 m of the two would meet;
//  - THE GALLERY PASSAGE runs on west to x 15: its arch into the beam hall (x 16 … 20) lies past the drawn end, x 23;
//  - THE NORTH ROOMS end at z 786, not 787: the drill yard's ground (68 from z 788 on, not ours to cut) comes down to 66 only there;
//  - THE KNIGHTS' HALL ends at x −3: the beam hall's west wall stands in its last metre.
import type { Level, Solid } from '../../../core/contract';
import { box3, type Box3 } from '../../../core/math';
import { STRETCH_OF } from '../../stretchRecord';
import type { LegStructures } from '../types';
import { PALACE_BY, PalaceBuilder } from './kit';

export const INNER_MAZE_ON = { on: true };

export interface MazeRect { x0: number; z0: number; x1: number; z1: number }
export interface MazeRoom extends MazeRect { name: string; ceil: number }
/** an opening in a wall: the wall's box in plan is `x0 … x1, z0 … z1` over the opening's width; `way`: forward through it; `gate`: the number of the bar it gets later */
export interface MazeDoor extends MazeRect { name: string; head: number; way: '+x' | '-x' | '+z' | '-z'; gate?: number }

const FLOOR = 66;
const room = (name: string, x0: number, x1: number, z0: number, z1: number, high: number): MazeRoom => ({ name, x0, x1, z0, z1, ceil: FLOOR + high });
const door = (name: string, x0: number, x1: number, z0: number, z1: number, head: number, way: MazeDoor['way'], gate?: number): MazeDoor => ({ name, x0, x1, z0, z1, head, way, ...(gate ? { gate } : {}) });

export const INNER_MAZE = {
  floor: FLOOR,
  /** the level ground (`palaceGround.ts`), but for the entry stair's cut: these vertices stay on the gate's own ground */
  ground: { x0: -28, x1: 62, z0: 752, z1: 787 },
  mouth: { x0: 22, x1: 30, z0: 752, z1: 754, y: 63 },
  /** the outer walls' outer faces, and their top with its coping */
  outer: { x0: -29, x1: 62, z0: 752, z1: 787.8, top: 80.5, coping: 0.3, foot: 61.5 },
  /** the last room's fight goes on up to here in the sanmon's passage, where the yard's shrine begins to be quiet: pressed against gate 1's shut bar he stands at z 787.9,
   *  and with the ground ending at the wall (787.8) the knights lost him there and his blows were turned */
  fightTo: 788.4,
  /** the ground under the old stair to W1's door: levelled only after the drill yard is built (it counts its steps off this ground) */
  waits: { x0: 12, x1: 24, z0: 784, z1: 786 },
  /** the one roof's top, and the south wall's with its coping */
  roof: 79.5,
  /** a wall inside begins this far under the floor */
  under: 1.5,
  rooms: {
    entry: room('the entry vestibule', 23, 35, 753, 761, 5.5),
    guard: room('the guardroom', 36, 61, 753, 770, 6.5),
    watch: room('the watch alcove', 54, 61, 771, 777, 5),
    stores: room('the dark storerooms', 36, 53, 771, 786, 5.5),
    storesEast: room('the dark storerooms, east', 53, 61, 778, 786, 5.5),
    gallery: room('the gallery passage', 15, 35, 775, 781, 5.5),
    beams: room('the tall beam hall', -2, 22, 753, 774, 12),
    shrine: room('the inner keep shrine', -8, -3, 758.5, 766, 5),
    armoury: room('the armoury', -28, -9, 753, 770, 7),
    knights: room("the knights' hall", -28, -3, 771, 786, 8),
    exit: room('the processional exit hall', -3, 34, 782, 786, 8),
  },
  doors: {
    entry: door('the open gate entry', 23, 29, 752, 753, 69.5, '+z'),
    guard: door('vestibule to room 1', 35, 36, 754, 758, 70.2, '+x'),
    watch: door("the watch alcove's arch", 56, 59, 770, 771, 70.2, '+z'),
    d1: door('door 1: room 1 to room 2', 39, 43, 770, 771, 70.2, '+z', 31),
    d2: door('door 2: room 2 to the gallery passage', 35, 36, 775.5, 779.5, 70.2, '-x', 32),
    arch: door('gallery passage to room 3', 16, 20, 774, 775, 70.5, '-z'),
    d3: door('door 3: room 3 to the shrine room', -3, -2, 760, 764, 70.5, '-x', 33),
    shrineOut: door('shrine room to room 4', -9, -8, 760, 764, 70.5, '-x', 34),
    d4: door('door 4: room 4 to room 5', -25, -21, 770, 771, 70.5, '+z', 35),
    /** flush with the sanmon's own jambs and lintel */
    exit: door('the processional stair to gate 1', 24.98, 31.02, 787, 787.8, 72.9, '+z'),
  },
  /** the watch alcove's look into the storerooms: 0.8 m high, too low to creep through (`CROUCH_HEIGHT`) */
  slit: { x0: 55.5, x1: 59.5, z0: 777, z1: 778, y0: 67.3, y1: 68.1 },
  shrine: { id: 26, name: 'Inner Keep shrine', x: -5.5, z: 762, yaw: -Math.PI / 2, zone: box3(-7.8, 65.5, 759, -3.2, 69.5, 765.5), lantern: [0, 2.6] as [number, number] },
  /** the entry flight (its foot on the gate's last step, 63.33) and the exit flight (its head: the sanmon's sill) */
  stairs: { entry: { z0: 752, z1: 755, foot: 63.33 }, exit: { z0: 784, z1: 788, top: 68 } },
  /** Room 3: four 3x3 m corner timber archer towers (top 2.9 m over floor = 68.9 unlifted; open on 2 sides, >= 3.5 m clear of arch & door 3). Decorative ceiling beams sit at 77.4..78.0 (+8.5 m above tower tops, unreachable). */
  towers: {
    top: FLOOR + 2.9,
    rects: [
      { name: 'SW', x0: -2, x1: 1, z0: 753, z1: 756, climb: ['+x', '+z'] as const },
      { name: 'SE', x0: 19, x1: 22, z0: 753, z1: 756, climb: ['-x', '+z'] as const },
      { name: 'NW', x0: -2, x1: 1, z0: 771, z1: 774, climb: ['+x', '-z'] as const },
      { name: 'NE', x0: 19, x1: 22, z0: 767.5, z1: 770.5, climb: ['-x', '-z'] as const },
    ] as readonly { name: string; x0: number; x1: number; z0: number; z1: number; climb: readonly ('+x' | '-x' | '+z' | '-z')[] }[],
  },
  beam: { top: 78, thick: 0.6, x0: -2, x1: 22, zs: [[757, 758.5], [768.25, 769.75]] as [number, number][] },
  pillar: 1.2,
  /** 4 floor cover pillars positioned so all 6 tower-to-tower sightlines stay 100% unobstructed */
  hallPillars: [[6.5, 757.0], [13.5, 757.0], [6.5, 769.0], [13.5, 769.0]] as [number, number][],
  knightPillars: [[-18, 775], [-12, 775], [-18, 781], [-12, 781]] as [number, number][],
  table: { x0: 46, x1: 53, z0: 757.5, z1: 760.5, high: 0.85 },
  crates: { at: [[41, 775], [48, 775], [57, 782]] as [number, number][], size: 1, high: 0.85 },
  /** Room 2 wall shelves (2.6 m high, 1 m deep flush against walls, slideTop: true per Lead's furniture rule) */
  shelves: { rects: [[36, 37, 781, 785], [39, 44, 785, 786], [46, 51, 785, 786], [52, 53, 772, 776], [60, 61, 779, 785], [54, 58, 785, 786]] as [number, number, number, number][], high: 2.6 },
  /** Hanging paper lanterns (Astra: half-width 0.30, non-climbable, slideTop: true) */
  lamps: { at: [[44.6, 780.2, 68.7, 69.68], [47.4, 759, 69.0, 69.96], [51.6, 759, 69.0, 69.96]] as [number, number, number, number][], half: 0.3 },
  racks: { xs: [[-25, -21], [-17, -13]] as [number, number][], z0: 753, z1: 753.7, high: 0.9 },
  /** the way through it, from the gate's sill to the sanmon's: the road's and the three `climb-…` paths' */
  way: [[26, 750], [26, 756], [37, 756], [41, 759], [41, 772.3], [38, 773.5], [38, 777.5], [18, 777.5], [18, 762.2], [0, 762.2], [-0.5, 762], [-12, 762], [-23, 763], [-23, 778], [-6, 778], [-5, 784], [27, 783.5], [28, 785], [28, 788]] as [number, number][],
  /** the old outer court's guards: gone, the rooms have their own people (the plan he approved: two knights in the last room, nobody on the stair) */
  gone: [2212, 3000, 3001, 3002, 3044, 3045] as readonly number[],
} as const;

/** What stands on the maze's ground at `(x, z)`, or null: not its ground (`palaceGround.ts`, vertex by vertex) */
export function innerMazeHeight(x: number, z: number, was: number): number | null {
  const { ground: G, mouth: M } = INNER_MAZE;
  if (!INNER_MAZE_ON.on || x < G.x0 || x > G.x1 || z < G.z0 || z > G.z1) return null;
  if (x >= M.x0 && x <= M.x1 && z >= M.z0 && z <= M.z1) return z === M.z0 ? was : M.y;
  return FLOOR;
}

/** a vertex of its ground that `buildInnerMaze` levels, not `applyPalaceGround` */
export function innerMazeWaits(x: number, z: number): boolean {
  const W = INNER_MAZE.waits;
  return x >= W.x0 && x <= W.x1 && z >= W.z0 && z <= W.z1;
}

const M = INNER_MAZE, O = M.outer, E = 1e-3;
type Gap = { from: number; to: number; sill?: number; head: number };
const across = (d: MazeDoor): Gap => (d.way[1] === 'z' ? { from: d.x0, to: d.x1, head: d.head } : { from: d.z0, to: d.z1, head: d.head });

/** The old court's pieces off the maze's ground, every one listed in the stretch's record */
function clearGround(b: PalaceBuilder): void {
  const L = b.level;
  const inside = (B: Box3, z1: number) => B.min.x >= O.x0 - E && B.max.x <= O.x1 + E && B.min.z >= 751.5 && B.max.z <= z1;
  // THE BARBICAN's FOUR SIDE WALLS (x 13.5, 37.5) with their copings ran right through rooms 1 and 3; the yard's wall closes over their ends
  const barbican = L.solids.filter((s) => s.tag === 'barbican-wall' && inside(s.box, 788.6));
  const onOne = (s: Solid) => barbican.some(({ box: w }) => Math.abs(w.min.x - s.box.min.x) < E && Math.abs(w.min.z - s.box.min.z) < E && Math.abs(w.max.y - s.box.min.y) < E);
  const old = new Set(['rock', 'trunk', 'temple-step', 'walk-stair', 'walk-deck']);
  for (const s of L.solids.slice()) {
    // (the old steps' last tread lies on the sanmon's sill, to z 788: the new flight's does so in its place)
    if ((old.has(s.tag ?? '') && inside(s.box, s.tag === 'temple-step' ? 788.01 : O.z1 + E)) || barbican.includes(s) || (s.tag === 'court-coping' && onOne(s))) b.remove(s);
    // (the landing before W1's door goes on through the yard's wall as the door's sill: that part stays)
    else if (s.tag === 'walk-deck' && s.box.min.x >= O.x0 && s.box.max.x <= O.x1 && s.box.min.z > 780 && s.box.min.z < O.z1 - E && s.box.max.z > O.z1) b.reshape(s, box3(s.box.min.x, s.box.min.y, O.z1, s.box.max.x, s.box.max.y, s.box.max.z));
  }
  const plants = new Set(['grass', 'bamboo', 'rock', 'pine', 'bush']);
  const t = L.terrain, W = M.waits;
  for (let x = W.x0; x <= W.x1; x += t.cellSize) for (let z = W.z0; z <= W.z1; z += t.cellSize) t.heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = FLOOR;
  b.removeDecor((d) => plants.has(d.kind) && d.pos.x >= O.x0 && d.pos.x <= O.x1 && d.pos.z >= O.z0 && d.pos.z <= 787.5);
}

/** Builds the shell. Every other wall of the palace stands by then (no built id moves), its gates, garrison and shrines come after it. */
export function buildInnerMaze(level: Level): Solid[] {
  if (!INNER_MAZE_ON.on || level.solids.some((s) => s.tag === 'maze-wall')) return [];
  const b = new PalaceBuilder(level), R = M.rooms, D = M.doors, foot = FLOOR - M.under;
  clearGround(b);

  /** a wall along `along` with its openings: the piers between them, a lintel over each, a sill under a window */
  const wall = (along: 'x' | 'z', a0: number, a1: number, w0: number, w1: number, gaps: Gap[] = [], top: number = M.roof, y0 = foot, extra: Partial<Solid> = {}) => {
    const put = (from: number, to: number, lo: number, hi: number, tag: string) => {
      if (to - from > E && hi - lo > E) b.solid(along === 'x' ? box3(from, lo, w0, to, hi, w1) : box3(w0, lo, from, w1, hi, to), 'stone', tag, extra);
    };
    let at = a0;
    for (const g of gaps) {
      put(at, g.from, y0, top, 'maze-wall');
      if (g.sill !== undefined) put(g.from, g.to, y0, g.sill, 'maze-wall');
      put(g.from, g.to, g.head, top, 'maze-lintel');
      at = g.to;
    }
    put(at, a1, y0, top, 'maze-wall');
  };
  const coping = (x0: number, x1: number, z0: number, z1: number, end: number = O.top) => b.slab(x0, end - O.coping, z0, x1, end, z1, 'stone', 'maze-roof').slideTop = true;
  const wood = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tag: string) => b.solid(box3(x0, y0, z0, x1, y1, z1), 'wood', tag);

  // THE OUTER WALLS and their copings
  const top = O.top - O.coping, zS = R.entry.z0, zN = D.exit.z0;
  wall('x', O.x0, O.x1, O.z0, zS, [across(D.entry)], M.roof - O.coping, O.foot);
  wall('x', O.x0, O.x1, zN, O.z1, [across(D.exit)], top, O.foot);
  wall('z', zS, zN, O.x0, R.armoury.x0, [], top, O.foot);
  wall('z', zS, zN, R.guard.x1, O.x1, [], top, O.foot);
  coping(O.x0, O.x1, O.z0, zS, M.roof);
  coping(O.x0, O.x1, zN, O.z1);
  coping(O.x0, R.armoury.x0, zS, zN);
  coping(R.guard.x1, O.x1, zS, zN);
  // ... and the north rooms' own wall before the yard's bank of ground
  wall('x', O.x0 + 1, R.exit.x1 + 1, R.exit.z1, zN, [across(D.exit)]);
  wall('x', R.stores.x0 - 1, O.x1 - 1, R.exit.z1, zN);

  // THE EAST SIDE: the guardroom, the watch alcove and the storerooms
  wall('z', zS, R.stores.z1, 35, 36, [across(D.guard), across(D.d2)]);
  wall('x', 36, 61, 770, 771, [across(D.d1), across(D.watch)]);
  wall('z', 771, 778, 53, 54);
  wall('x', 54, 61, M.slit.z0, M.slit.z1, [{ from: M.slit.x0, to: M.slit.x1, sill: M.slit.y0, head: M.slit.y1 }]);
  // THE MIDDLE: the masses between vestibule, passage, beam hall and exit hall
  wall('x', 23, 35, R.entry.z1, R.gallery.z0);
  wall('x', -2, 15, R.gallery.z0, R.exit.z0);
  wall('x', 15, 35, R.gallery.z1, R.exit.z0);
  wall('z', R.exit.z0, R.exit.z1, 34, 35);
  // THE BEAM HALL: its east wall; its north and west walls to run along
  wall('z', zS, 775, 22, 23);
  wall('x', -2, 22, 774, 775, [across(D.arch)], M.roof, foot, { runSide: true });
  wall('z', zS, 775, -3, -2, [across(D.d3)], M.roof, foot, { runSide: true });
  wall('z', 775, R.exit.z0, -3, -2);
  // THE WEST SIDE: the shrine room in its mass, the armoury, the knights' hall
  wall('x', -8, -3, zS, R.shrine.z0);
  wall('x', -8, -3, R.shrine.z1, 770);
  wall('z', zS, 770, -9, -8, [across(D.shrineOut)]);
  wall('x', -28, -3, 770, 771, [across(D.d4)]);

  // THE CEILINGS, wall to wall and up to the roof
  for (const r of Object.values(R)) b.slab(r.x0, r.ceil, r.z0, r.x1, M.roof, r.z1, 'stone', 'maze-ceiling');

  // THE ENTRY FLIGHT, its last tread carried over the cut in the ground, and the floor on either side of it
  const flight = (x0: number, x1: number, z0: number, z1: number, end: number, from: number, to: number) => {
    const n = Math.ceil((to - from) / 0.3 - E), run = (z1 - z0) / n;
    for (let k = 1; k <= n; k++) b.solid(box3(x0, O.foot, z0 + run * (k - 1), x1, k === n ? to : from + ((to - from) * k) / n, k === n ? end : z0 + run * k), 'stone', 'maze-stair');
  };
  const En = M.stairs.entry, Ex = M.stairs.exit, cut = M.mouth.z1 + 2;
  flight(D.entry.x0, D.entry.x1, En.z0, En.z1, cut, En.foot, FLOOR);
  b.solid(box3(D.entry.x1, O.foot, zS, M.mouth.x1 + 2, FLOOR, cut), 'stone', 'maze-floor');
  b.solid(box3(M.mouth.x0 - 2, O.foot, zS, R.beams.x1, FLOOR, cut), 'stone', 'maze-floor');
  // THE PROCESSIONAL FLIGHT up to the sanmon
  flight(D.exit.x0, D.exit.x1, Ex.z0, Ex.z1, Ex.z1, FLOOR, Ex.top);

  // ROOM 3 TIMBER: four 3x3 m corner archer towers (top 2.9 m over floor, open on 2 sides, easy single-jump + ledge-pull for player & reds) + high decorative ceiling timbers (+8.5 m above tower tops)
  const B = M.beam;
  for (const tw of M.towers.rects) wood(tw.x0, tw.x1, FLOOR, M.towers.top, tw.z0, tw.z1, 'maze-tower');
  for (const [z0, z1] of B.zs) wood(B.x0, B.x1, B.top - B.thick, B.top, z0, z1, 'maze-beam');

  // THE PILLARS and the furnishings
  const h = M.pillar / 2, c = M.crates.size / 2, T = M.table;
  for (const [at, topY] of [[M.hallPillars, B.top - B.thick], [M.knightPillars, R.knights.ceil]] as const) for (const [x, z] of at) b.solid(box3(x - h, FLOOR, z - h, x + h, topY, z + h), 'stone', 'maze-pillar');
  wood(T.x0, T.x1, FLOOR, FLOOR + T.high, T.z0, T.z1, 'maze-table');
  for (const [x, z] of M.crates.at) wood(x - c, x + c, FLOOR, FLOOR + M.crates.high, z - c, z + c, 'maze-crate');
  for (const [x0, x1, z0, z1] of M.shelves.rects) wood(x0, x1, FLOOR, FLOOR + M.shelves.high, z0, z1, 'maze-shelf').slideTop = true;
  for (const [lx, lz, y0, y1] of M.lamps.at) {
    const lp = wood(lx - M.lamps.half, lx + M.lamps.half, y0, y1, lz - M.lamps.half, lz + M.lamps.half, 'maze-lamp');
    lp.climbable = false;
    lp.slideTop = true;
  }
  for (const [x0, x1] of M.racks.xs) wood(x0, x1, FLOOR, FLOOR + M.racks.high, M.racks.z0, M.racks.z1, 'maze-rack');

  placeShrine(b);
  return b.added;
}

/** Its shrine, with its lantern, before 'the climb' (which lies past it: `previousShrinePos` reads the array's order). Nothing if it stands */
function placeShrine(b: PalaceBuilder): void {
  const level = b.level, S = M.shrine, list = level.checkpoints, rec = STRETCH_OF.get(level);
  const note = (id: number, added?: true) => { if (rec) (rec.replaced ??= []).push({ kind: 'checkpoint', id, by: PALACE_BY, ...(added ? { added } : {}) }); };
  const climb = list.findIndex((c) => c.name === 'the climb' && c.pos.z > O.z0 && c.pos.z < O.z1);
  // (a hazard's return point in the exit hall: onto its floor)
  if (climb >= 0 && list[climb].pos.y !== FLOOR) { list[climb].pos.y = FLOOR; note(list[climb].id); }
  const other = list.find((c) => c.id === S.id);
  if (other?.name === S.name) return;
  if (other) throw new Error(`checkpoint ${S.id}: the ${S.name} needs this number, but ${other.name ?? 'an unnamed checkpoint'} already has it`);
  b.addDecor({ kind: 'stoneLantern', tag: 'resume-shrine', pos: { x: S.x + S.lantern[0], y: FLOOR, z: S.z + S.lantern[1] }, yaw: S.yaw, scale: 1, seed: S.id });
  list.splice(climb < 0 ? list.length : climb, 0, { id: S.id, leg: 4, shrine: true, name: S.name, yaw: S.yaw, pos: { x: S.x, y: FLOOR, z: S.z }, activateZones: [structuredClone(S.zone)] });
  note(S.id, true);
}

/** THE ROAD THROUGH IT: leg 4's road record and its three `climb-…` paths crossed the old court; now they go from room to room */
export function routeInnerMaze(level: Level, legs: LegStructures[]): void {
  if (!INNER_MAZE_ON.on) return;
  const last = M.way.length - 1, near = (p: { x: number; z: number }, [x, z]: readonly [number, number]) => Math.hypot(p.x - x, p.z - z) < 0.6;
  const pts = M.way.map(([x, z], i) => ({ x, y: i === 0 ? 63 : i === last ? M.stairs.exit.top : FLOOR, z }));
  for (const leg of legs) {
    const road = (leg.checks as { road?: { x: number; y: number; z: number }[] }).road;
    const i = road?.findIndex((p) => near(p, M.way[0])) ?? -1, j = road?.findIndex((p) => near(p, M.way[last])) ?? -1;
    if (road && i >= 0 && j > i) road.splice(i + 1, j - i - 1, ...pts.slice(1, last).map((p) => ({ ...p })));
  }
  const rec = STRETCH_OF.get(level), door1 = 5, armoury = 11;
  for (const [id, from, to] of [['climb-flight-1', 0, door1], ['climb-landing', door1, armoury], ['climb-flight-2', armoury, last]] as const) {
    const p = level.paths?.find((q) => q.id === id);
    if (!p) continue;
    p.points = pts.slice(from, to + 1).map((q) => ({ ...q }));
    if (rec) (rec.replaced ??= []).push({ kind: 'path', id, by: PALACE_BY });
  }
}

/** THE OLD COURT's SQUADS leave: after the garrison is posted (its own table is the enemies coder's) */
export function repostInnerMaze(level: Level): void {
  if (!INNER_MAZE_ON.on) return;
  const rec = STRETCH_OF.get(level);
  level.spawns.enemies = level.spawns.enemies.filter((e) => {
    if (!M.gone.includes(e.id)) return true;
    if (rec) (rec.replaced ??= []).push({ kind: 'enemy', id: e.id, by: PALACE_BY });
    return false;
  });
}

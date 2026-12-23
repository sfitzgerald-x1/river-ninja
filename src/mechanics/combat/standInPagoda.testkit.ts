// THROWAWAY: a stand-in for pictures (`?standin=rocks|walkway|sanctum|pagoda`). Never merged. It edits a built level object in place:
// pure data, no three / render / DOM. Old pieces are found by tag and box, never by id.
// The `standin-*` tags are drawn by `Forms.standIn` (src/render/world/forms.ts); everything else uses existing materials and tags.
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';

export type StandIn = 'rocks' | 'walkway' | 'sanctum' | 'pagoda';

export function applyStandIn(level: Level, kind: StandIn): void {
  if (kind === 'pagoda') openPagoda(level);
  else fallenClimb(level, kind);
}

// ------------------------------------------------------------------------------------------------ helpers
const EPS = 1e-3;

interface Add {
  (box: Box3, material: Solid['material'], tag?: string, extra?: Pick<Solid, 'shape' | 'slideTop'>): void;
  /** Leaves `n` ids unused. (A piece's drawing is seeded by its id.) */
  skip(n: number): void;
}

/** Adds solids with fresh ids above every id in the level, on the leg of `like`. */
function adder(level: Level, like: Solid): Add {
  const lists: { id: number }[][] = [level.solids, level.zones, level.decor, level.drawn ?? [], level.spawns.enemies, level.forts, level.checkpoints, level.pickups ?? []];
  let next = 1;
  for (const list of lists) for (const q of list) next = Math.max(next, q.id + 1);
  const leg = like.leg;
  const add = (box: Box3, material: Solid['material'], tag?: string, extra?: Pick<Solid, 'shape' | 'slideTop'>): void => {
    level.solids.push({ id: next++, box, material, ...(tag !== undefined ? { tag } : {}), ...(leg !== undefined ? { leg } : {}), ...extra });
  };
  return Object.assign(add, { skip: (n: number): void => { next += n; } });
}

/** The one solid of this tag and material whose box is `want`, every side within `tol`. */
function findSolid(level: Level, what: string, tag: string, material: Solid['material'], want: Box3, tol = 0.35): Solid {
  const near = (a: number, b: number) => Math.abs(a - b) <= tol;
  const hit = level.solids.find(
    ({ tag: t, material: m, box: { min: a, max: b } }) =>
      t === tag && m === material && near(a.x, want.min.x) && near(a.y, want.min.y) && near(a.z, want.min.z) && near(b.x, want.max.x) && near(b.y, want.max.y) && near(b.z, want.max.z),
  );
  if (!hit) throw new Error(`stand-in: ${what} not found (a '${tag}' solid of ${material})`);
  return hit;
}

function removeSolids(level: Level, gone: ReadonlySet<Solid>): void {
  level.solids = level.solids.filter((s) => !gone.has(s));
}

// ------------------------------------------------------------------------------------------------ the gorge's climb
/** The four landings, staggered left, right, left, middle. Where two follow each other (1.6 m of x or more) their edges keep
 * the full z range; elsewhere the split rocks' halves (`parts`: x0, z0, x1, z1) end a little earlier. `treads`: how many steps
 * of the old stair still hang on the walkway's lump, and which end of it lies lower. */
const LANDINGS = [
  { x0: 52.6, x1: 55.8, z0: 844.5, z1: 847.9, top: 69.9, treads: 5, low: 'south', parts: [[52.6, 844.7, 54, 847.7], [54, 844.5, 55.8, 847.9]] },
  { x0: 54, x1: 57.2, z0: 849.1, z1: 852.1, top: 71.9, treads: 6, low: 'north', parts: [[54, 849.1, 55.7, 852.1], [55.7, 849.35, 57.2, 851.9]] },
  { x0: 52.7, x1: 55.7, z0: 853.3, z1: 856.9, top: 74.0, treads: 4, low: 'south', parts: [[52.7, 853.5, 54, 856.9], [54, 853.3, 55.7, 856.9]] },
  { x0: 53.6, x1: 56.6, z0: 858.3, z1: 861.5, top: 76.0, treads: 5, low: 'north', parts: [[53.6, 858.3, 55.2, 861.5], [55.2, 858.5, 56.6, 861.3]] },
] as const;

/** How high a loose piece may stand: 0.4 m under the nearest landing's top (under the lower one, between two). */
function ceilingFor({ min, max }: Box3): number {
  const dist = LANDINGS.map((l) => Math.hypot(Math.max(l.x0 - max.x, 0, min.x - l.x1), Math.max(l.z0 - max.z, 0, min.z - l.z1)));
  const nearest = Math.min(...dist);
  return Math.min(...LANDINGS.filter((_, i) => dist[i] <= nearest + 0.3).map((l) => l.top)) - 0.4;
}
const capped = (b: Box3, under = 0): Box3 => box3(b.min.x, b.min.y, b.min.z, b.max.x, Math.min(b.max.y, ceilingFor(b) - under), b.max.z);

function fallenClimb(level: Level, kind: 'rocks' | 'walkway' | 'sanctum'): void {
  const within = (v: number, lo: number, hi: number) => v >= lo - EPS && v <= hi + EPS;

  // the stair, and the small rocks lying on it
  const steps = level.solids.filter(({ tag, box: { min, max } }) => tag === 'temple-step' && min.x >= 52.5 - EPS && max.x <= 57.5 + EPS && min.z >= 844 - EPS && max.z <= 864.5 + EPS);
  if (!steps.length) throw new Error("stand-in: the gorge stair not found ('temple-step' solids at x 52.5..57.5, z 844..864.5)");
  const west = findSolid(level, "the gorge's west face", 'run-rock', 'rock', box3(51.8, 69.5, 864, 53, 86.5, 916));
  const east = findSolid(level, "the gorge's east face", 'run-rock', 'rock', box3(57, 69.5, 876, 58.2, 86.5, 916));
  const cues = level.decor.filter((d) => d.kind === 'routeMarker' && within(d.pos.x, 52, 58) && within(d.pos.z, 870, 916));
  if (!cues.length) throw new Error("stand-in: the gorge's 'routeMarker' cues not found (x 52..58, z 870..916)");

  const add = adder(level, steps[0]);
  removeSolids(level, new Set(steps));
  const goneDecor = new Set(cues);
  for (const d of level.decor) if (d.kind === 'rock' && within(d.pos.x, 52.5, 57.5) && within(d.pos.z, 844, 864.5)) goneDecor.add(d);
  level.decor = level.decor.filter((d) => !goneDecor.has(d));

  // the ramp under it
  const t = level.terrain;
  let lowered = 0;
  for (let r = 0; r < t.rows; r++) {
    if (!within(t.originZ + r * t.cellSize, 845, 862.5)) continue;
    for (let c = 0; c < t.cols; c++) {
      if (!within(t.originX + c * t.cellSize, 53, 58.5)) continue;
      t.heights[r * t.cols + c] = 68;
      lowered++;
    }
  }
  if (!lowered) throw new Error('stand-in: no terrain vertices under the gorge stair');

  if (kind === 'rocks') rockfall(add, west.box, east.box);
  else if (kind === 'walkway') brokenWalkway(add, west.box, east.box);
  else fallenWall(add, west.box, east.box);
}

/**
 * A mark on a gorge face. Its SOLID lies 2 cm inside the rock and only its drawing stands proud (3–5 cm, by the tag): a solid
 * lip of even 1 cm on these faces would stop a wall-run dead at its end.
 */
function mark(add: Add, face: Box3, side: 'west' | 'east', material: Solid['material'], tag: string, y0: number, y1: number, z0: number, z1: number, deep = 0.3): void {
  if (side === 'west') add(box3(face.max.x - 0.02 - deep, y0, z0, face.max.x - 0.02, y1, z1), material, tag);
  else add(box3(face.min.x + 0.02, y0, z0, face.min.x + 0.02 + deep, y1, z1), material, tag);
}

const FACE_Z = [870, 915.8] as const;
const FACE_Y = [78.7, 83.3] as const;

/** The heap round and under the landings: centre x, centre z, width, depth, foot, top, and how it is drawn ('boulder' a split
 * block, 'rubble' a rounder one, 'scree' the same with chips at its foot: the outermost pieces, lying in the snow). */
const HEAP: readonly (readonly [number, number, number, number, number, number, 'boulder' | 'rubble' | 'scree'])[] = [
  // west of the first landing, down to the snow
  [52.1, 845.4, 1.6, 1.9, 67.4, 69.2, 'boulder'],
  [51.9, 847.2, 1.7, 1.7, 67.4, 69.0, 'rubble'],
  [51.0, 846.1, 1.3, 1.5, 67.4, 68.6, 'scree'],
  [52.3, 844.0, 1.3, 1.1, 67.4, 68.7, 'scree'],
  // between it and the second
  [53.6, 848.5, 1.9, 1.3, 67.4, 69.3, 'boulder'],
  [52.2, 848.5, 1.5, 1.5, 67.4, 69.0, 'rubble'],
  [55.5, 848.5, 1.9, 1.2, 67.4, 69.0, 'rubble'],
  // west of the second
  [53.2, 849.8, 1.7, 2.0, 67.5, 71.0, 'boulder'],
  [53.1, 851.5, 1.8, 1.8, 67.5, 71.3, 'boulder'],
  [52.0, 850.3, 1.7, 1.9, 67.4, 69.9, 'rubble'],
  [51.9, 851.9, 1.6, 1.7, 67.4, 69.6, 'boulder'],
  [51.1, 849.3, 1.3, 1.5, 67.4, 68.9, 'scree'],
  [51.0, 851.2, 1.3, 1.5, 67.4, 68.9, 'scree'],
  // between it and the third
  [53.3, 852.8, 1.9, 1.4, 67.5, 71.2, 'boulder'],
  [55.0, 852.7, 1.8, 1.3, 67.6, 70.6, 'boulder'],
  [51.9, 853.0, 1.5, 1.4, 67.4, 70.0, 'rubble'],
  [56.7, 852.7, 1.4, 1.4, 67.5, 70.2, 'rubble'],
  // west of the third
  [52.1, 854.3, 1.9, 2.0, 67.4, 70.6, 'boulder'],
  [52.5, 854.4, 1.3, 1.8, 70.3, 72.9, 'boulder'],
  [52.0, 856.1, 2.0, 1.9, 67.4, 71.0, 'rubble'],
  [52.4, 856.2, 1.4, 1.7, 70.7, 72.7, 'rubble'],
  [51.1, 853.6, 1.4, 1.6, 67.4, 69.3, 'scree'],
  [51.0, 855.2, 1.4, 1.7, 67.4, 69.8, 'scree'],
  [51.1, 856.8, 1.4, 1.5, 67.4, 69.6, 'scree'],
  // between it and the fourth
  [53.5, 857.6, 2.0, 1.5, 67.5, 70.6, 'boulder'],
  [53.6, 857.6, 1.8, 1.4, 70.3, 73.1, 'boulder'],
  [55.3, 857.6, 1.9, 1.4, 67.5, 70.4, 'rubble'],
  [55.2, 857.6, 1.7, 1.3, 70.1, 72.6, 'boulder'],
  [52.0, 857.6, 1.7, 1.5, 67.4, 70.9, 'rubble'],
  [56.9, 857.6, 1.5, 1.5, 67.5, 71.0, 'boulder'],
  // west of the fourth, and behind it
  [52.2, 859.2, 2.2, 2.2, 67.4, 71.2, 'boulder'],
  [52.1, 861.0, 2.1, 2.0, 67.4, 71.6, 'rubble'],
  [52.7, 859.4, 1.9, 2.0, 70.9, 73.8, 'boulder'],
  [52.7, 861.1, 1.8, 1.9, 71.3, 74.2, 'boulder'],
  [53.1, 860.3, 1.1, 2.0, 73.5, 75.1, 'rubble'],
  [51.2, 858.6, 1.4, 1.7, 67.4, 69.9, 'scree'],
  [51.2, 860.3, 1.4, 1.7, 67.4, 70.2, 'scree'],
  [51.2, 861.9, 1.4, 1.5, 67.4, 69.8, 'scree'],
  [52.9, 862.5, 1.8, 1.6, 67.5, 71.5, 'boulder'],
  // the east side
  [56.6, 845.6, 1.7, 2.0, 67.5, 69.3, 'boulder'],
  [56.7, 847.3, 1.6, 1.6, 67.5, 69.0, 'rubble'],
  [57.6, 850.5, 1.4, 2.2, 67.5, 70.2, 'boulder'],
  [56.6, 854.3, 1.8, 2.0, 67.5, 71.3, 'boulder'],
  [56.7, 856.0, 1.9, 1.9, 67.5, 72.0, 'rubble'],
  [57.2, 859.2, 1.7, 2.0, 67.5, 71.4, 'boulder'],
  [57.3, 860.8, 1.7, 1.8, 67.5, 72.2, 'rubble'],
];

/** The heap; for the walkway lower where the treads hang over it, with every other split block a piece of the old stair. */
function heap(add: Add, kind: 'rocks' | 'walkway'): void {
  HEAP.forEach(([x, z, w, d, foot, top, look], i) => {
    const beside = kind === 'walkway' && LANDINGS.some((l) => x < l.x0 && z > l.z0 && z < l.z1);
    const b = capped(box3(x - w / 2, foot, z - d / 2, x + w / 2, top, z + d / 2), beside ? 1 : 0);
    if (kind === 'walkway' && look === 'boulder' && i % 2) add(b, 'stone', 'standin-dressed');
    else add(b, 'rock', `standin-${look}`);
  });
}

function rockfall(add: Add, west: Box3, east: Box3): void {
  for (const l of LANDINGS) for (const [x0, z0, x1, z1] of l.parts) add(box3(x0, 67, z0, x1, l.top, z1), 'rock', 'standin-slab');
  heap(add, 'rocks');
  // the scoured band on both faces (each also draws the icicles over it)
  for (const [face, side] of [[west, 'west'], [east, 'east']] as const) mark(add, face, side, 'rock', `standin-band-${side}`, FACE_Y[0], FACE_Y[1], Math.max(FACE_Z[0], face.min.z), FACE_Z[1]);
  // roots over the far edge: x, width, foot, depth
  const roots = [[53.2, 0.1, 74.6, 0.16], [53.36, 0.07, 75.6, 0.12], [53.5, 0.12, 74, 0.2], [53.68, 0.06, 76.2, 0.11], [53.81, 0.09, 74.9, 0.17], [53.97, 0.06, 75.9, 0.12], [54.1, 0.1, 74.3, 0.18]] as const;
  for (const [x, w, foot, d] of roots) add(box3(x, foot, 915.6, x + w, 77.8, 915.6 + d), 'wood', 'standin-root');
}

/** The old stair's treads (depth, rise), and how far in from a lump's west side its landing gives way to them. The first two
 * lie within the landing's solid; the others have their own, the highest 0.51 m under the landing. (Same in forms.ts.) */
const TREAD = { depth: 0.3, rise: 0.17, strip: 0.42 };

/** Slanting beams, each foot and head: where its run starts and ends (x to the east, or z to the north), its top there, where it
 * lies across that, and the number of solids it is cut into, so that no box is much bigger than the beam in it. */
const SPARS: readonly (readonly ['east' | 'north', number, number, number, number, number, number])[] = [
  ['east', 51.0, 68.4, 55.4, 69.5, 848.4, 3], // across the first gap
  ['east', 50.8, 68.3, 55.6, 71.5, 852.6, 8], // the second
  ['east', 50.9, 68.4, 55.2, 73.5, 857.5, 12], // the third
  ['north', 852.8, 68.4, 857.4, 71.4, 50.7, 8], // on the heap's west side, under the third landing
];
const SPAR = 0.28;

function spars(add: Add): void {
  for (const [way, a, y0, b, y1, at, n] of SPARS) {
    for (let i = 0; i < n; i++) {
      const [s0, s1] = [i / n, (i + 1) / n];
      const [p, q] = [a + (b - a) * s0, a + (b - a) * s1];
      const [low, high] = [y0 + (y1 - y0) * s0 - SPAR, y0 + (y1 - y0) * s1];
      add(way === 'east' ? box3(p, low, at - SPAR / 2, q, high, at + SPAR / 2) : box3(at - SPAR / 2, low, p, at + SPAR / 2, high, q), 'wood', `standin-spar-${way}`);
    }
  }
}

function brokenWalkway(add: Add, west: Box3, east: Box3): void {
  for (const l of LANDINGS) {
    add(box3(l.x0, 67, l.z0, l.x1, l.top, l.z1), 'stone', `standin-steps-${l.low}`);
    for (let i = 3; i <= l.treads; i++) {
      const x = l.x0 + TREAD.strip - TREAD.depth * i;
      const top = l.top - TREAD.rise * i;
      add(box3(x, top - 0.5, l.z0 + 0.25, x + TREAD.depth, top, l.z1 - 0.35), 'stone', `standin-tread-${l.low}`);
    }
  }
  heap(add, 'walkway');
  spars(add);
  // a length of the walkway's railing, standing in the snow before the second landing's heap
  add(box3(50.2, 67.9, 848.6, 50.36, 69.05, 851.9), 'wood', 'standin-railing');
  traces(add, west, east, false);
}

/** What the walkway left on both faces of the slot. In the sanctum's story it begins right at the torn wall, and its roof edge has
 * that wall's tiles. */
function traces(add: Add, west: Box3, east: Box3, sanctum: boolean): void {
  for (const [face, side] of [[west, 'west'], [east, 'east']] as const) {
    const z0 = Math.max(sanctum ? TORN.z1 : FACE_Z[0], face.min.z);
    mark(add, face, side, 'plaster', sanctum && side === 'west' ? 'standin-print-joined' : 'standin-print', FACE_Y[0], FACE_Y[1], z0, FACE_Z[1]);
    // the beam holes under it, and a few snapped beam ends still in them
    let n = 0;
    for (let z = z0 + 1; z + 0.5 <= FACE_Z[1]; z += 3.1, n++) {
      mark(add, face, side, 'wood', 'standin-hole', 78.15, 78.65, z, z + 0.5);
      if (n % 4 === 2) mark(add, face, side, 'wood', 'standin-beam-end', 78.26, 78.54, z + 0.11, z + 0.39, 0.7);
    }
    // the roof edge over it, two courses (the east face begins at z 876: no first piece there)
    for (const [r0, r1] of [[870, 876], [886, 890], [900, 903], [910, 916]] as const) {
      if (r0 < face.min.z - EPS) continue;
      for (const [y0, y1, out] of [[84.6, 85.2, 1.15], [85.2, 85.9, 0.6]] as const) {
        const b = side === 'west' ? box3(face.max.x, y0, r0, face.max.x + out, y1, r1) : box3(face.min.x - out, y0, r0, face.min.x, y1, r1);
        add(b, 'roof', sanctum ? `standin-eave-${side}` : 'roof-edge', { slideTop: true });
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ the sanctum's fallen wall
/** The wall that closed the slot's mouth, torn open from x 53.0 to 57.2. Each end is a row of boxes from the wall's outer end to
 * the gap: x0, x1, top, and what its drawing carries besides the wall ('-coping' the tiles, '-beam' the snapped beam). Every box
 * is a slide-off solid from foot to top; they touch each other, and the west ones lap 10 cm over the slot's west rock (z 864). */
const TORN = {
  z0: 862.6,
  z1: 864.1,
  foot: 67,
  west: [[50.5, 51.2, 86.2, '-coping'], [51.2, 51.9, 84.7, ''], [51.9, 52.5, 82.3, '-beam'], [52.5, 53, 80.1, '']],
  east: [[59.6, 60.5, 84, '-coping'], [58.7, 59.6, 82.6, '-beam'], [57.9, 58.7, 81, ''], [57.2, 57.9, 79.5, '']],
} as const;

/** What piece of the wall each landing is (in the order of LANDINGS). */
const PIECES = ['coping', 'plaster', 'base', 'slab'] as const;

/** The large slabs of wall leaning on the pile: each is drawn whole, slanted, by its tag (`wrecks` in forms.ts: the same letters);
 * its solids are lower boxes inside that drawing. x0, z0, x1, z1, top. */
const SLABS: readonly (readonly ['a' | 'b' | 'c' | 'd' | 'e', number, number, number, number, number])[] = [
  ['a', 51.9, 845, 53.2, 845.5, 68.7], // before the first landing's corner, to the south-west
  ['b', 53.3, 850.2, 54, 852.3, 70.2], // on the second's west side
  ['c', 52.3, 853.5, 52.7, 856.7, 71.8], // on the third's
  ['d', 53.2, 858.6, 53.6, 861.3, 73.1], // on the fourth's, high
  ['e', 51.8, 858.2, 53, 860.9, 69.9], // and under it, low
];

/** The wall's rubble core between and behind the slabs: centre x, centre z, width, depth, foot, top. */
const CORES: readonly (readonly [number, number, number, number, number, number])[] = [
  // between the landings
  [53.4, 848.5, 1.8, 1.1, 67.4, 69.2],
  [55.4, 848.5, 2.0, 1.0, 67.4, 68.9],
  [53.4, 852.7, 1.8, 1.1, 67.5, 71.0],
  [55.2, 852.7, 1.8, 1.0, 67.5, 70.4],
  [53.4, 857.6, 1.9, 1.2, 67.5, 72.6],
  [55.2, 857.6, 1.9, 1.2, 67.5, 72.1],
  // behind the slabs on the west side
  [52.1, 846.8, 1.0, 1.6, 67.4, 69.1],
  [53.6, 851, 0.9, 2.4, 67.5, 70.3],
  [52.1, 853.8, 1.0, 1.3, 67.4, 69.8],
  [52.9, 859.6, 1.2, 2.6, 67.4, 71.5],
  [52.7, 861.9, 1.6, 1.1, 67.5, 72.4],
  // the east side
  [56.6, 846.3, 1.6, 2.6, 67.5, 69.2],
  [57.7, 850.6, 1.1, 2.4, 67.5, 70.3],
  [56.6, 855.1, 1.7, 2.9, 67.5, 71.6],
  [57.2, 859.9, 1.4, 2.8, 67.5, 72.4],
  // up to the wall's torn foot
  [55, 862, 3.6, 1, 67.5, 73.2],
];

/** The outermost lumps, each with its fan of stones and tiles running out over the snow: which way, then as above. */
const SCATTER: readonly (readonly ['south' | 'west', number, number, number, number, number, number])[] = [
  ['south', 53.9, 843.95, 0.8, 0.6, 67.4, 68.3],
  ['south', 56.4, 844.3, 0.9, 0.7, 67.4, 68.6],
  ['west', 51.7, 847.4, 1.1, 0.9, 67.4, 69.0],
  ['west', 51.1, 848.9, 0.8, 0.7, 67.4, 68.4],
  ['west', 51.1, 853.0, 0.9, 0.8, 67.4, 68.7],
  ['west', 50.9, 857.7, 0.8, 0.9, 67.4, 68.6],
];

/** The feet of the three splintered posts (`snapped` in forms.ts, in this order): x0, y0, z0, x1, top, z1. */
const POSTS = [[51.2, 67.5, 854.1, 51.5, 68.1, 854.45], [52.9, 68.5, 852.45, 53.25, 69.1, 852.8], [54.75, 67.5, 844.25, 55.05, 68.15, 844.5]] as const;

/** How many ids the pile has: the walkway's end and the prints, made after it, keep theirs (and so their drawings). */
const PILE_IDS = HEAP.length + 26;

function pile(add: Add): void {
  const around = (x: number, z: number, w: number, d: number, foot: number, top: number) => capped(box3(x - w / 2, foot, z - d / 2, x + w / 2, top, z + d / 2));
  for (const [name, x0, z0, x1, z1, top] of SLABS) add(capped(box3(x0, 67.4, z0, x1, top, z1)), 'stone', `standin-wreck-${name}`);
  for (const [x, z, w, d, foot, top] of CORES) add(around(x, z, w, d, foot, top), 'stone', 'standin-core');
  for (const [way, x, z, w, d, foot, top] of SCATTER) add(around(x, z, w, d, foot, top), 'stone', `standin-scatter-${way}`);
  POSTS.forEach(([x0, y0, z0, x1, top, z1], i) => add(capped(box3(x0, y0, z0, x1, top, z1)), 'wood', `standin-post-${i}`));
  add.skip(PILE_IDS - SLABS.length - CORES.length - SCATTER.length - POSTS.length);
}

function fallenWall(add: Add, west: Box3, east: Box3): void {
  for (const side of ['west', 'east'] as const) {
    for (const [x0, x1, top, more] of TORN[side]) add(box3(x0, TORN.foot, TORN.z0, x1, top, TORN.z1), 'stone', `standin-torn-${side}${more}`, { slideTop: true });
  }
  // the wall's foot under the gap: the solid lies back at the deck's edge, its drawing stands out to z 862.4
  add(box3(53, 70, 863.4, 57.2, 77.9, 864), 'stone', 'standin-foot');

  LANDINGS.forEach((l, i) => add(box3(l.x0, 67, l.z0, l.x1, l.top, l.z1), 'stone', `standin-fallen-${PIECES[i]}`));
  pile(add);

  // the walkway's broken end: its solid lies 2 cm under the deck, so it is no new footing; the drawing runs on to z 863.4
  add(box3(53, 77.7, 864, 54.2, 77.98, 866), 'wood', 'standin-walkway');
  traces(add, west, east, true);
}

// ------------------------------------------------------------------------------------------------ the pagoda, opened
const WALL = 0.3;

function openPagoda(level: Level): void {
  const ground = findSolid(level, "the pagoda's ground storey", 'pagoda', 'wood', box3(-22.9, 67.4, 843.6, -11.1, 72.27, 853.4));
  const ring = findSolid(level, "the pagoda's first eave (the ring)", 'pagoda', 'roof', box3(-25.3, 72.27, 841.7, -8.7, 72.77, 855.3));
  const upper = findSolid(level, "the pagoda's second storey", 'pagoda', 'wood', box3(-22.2, 72.77, 844.3, -11.8, 77.39, 852.7));
  const add = adder(level, ground);
  removeSolids(level, new Set([ground, ring, upper]));
  const { min: g0, max: g1 } = ground.box;
  const { min: r0, max: r1 } = ring.box;
  const { min: u0, max: u1 } = upper.box;
  // (what grew inside the solid storey would now stand in the room; the landmark record itself stays)
  level.decor = level.decor.filter((d) => d.kind === 'pagoda' || d.pos.x < g0.x || d.pos.x > g1.x || d.pos.z < g0.z || d.pos.z > g1.z || d.pos.y > g1.y);

  const wall = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => add(box3(x0, y0, z0, x1, y1, z1), 'plaster', 'standin-wall');
  const floor = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => add(box3(x0, y0, z0, x1, y1, z1), 'wood', 'standin-floor');
  const wood = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => add(box3(x0, y0, z0, x1, y1, z1), 'wood');
  const post = (x: number, z: number, y0: number, y1: number) => wood(x - 0.13, y0, z - 0.13, x + 0.13, y1, z + 0.13);

  // THE GROUND STOREY: four walls, the doorway in the east one, the floor
  const F = 68;
  const door = { z0: 847.4, z1: 850.0, top: F + 3 };
  wall(g0.x, g0.y, g0.z, g1.x, g1.y, g0.z + WALL); // south
  wall(g0.x, g0.y, g1.z - WALL, g1.x, g1.y, g1.z); // north
  wall(g0.x, g0.y, g0.z + WALL, g0.x + WALL, g1.y, g1.z - WALL); // west
  wall(g1.x - WALL, g0.y, g0.z + WALL, g1.x, g1.y, door.z0);
  wall(g1.x - WALL, g0.y, door.z1, g1.x, g1.y, g1.z - WALL);
  wall(g1.x - WALL, door.top, door.z0, g1.x, g1.y, door.z1);
  floor(g0.x + WALL, g0.y, g0.z + WALL, g1.x - WALL, F, g1.z - WALL);
  floor(g1.x - WALL, g0.y, door.z0, g1.x, F, door.z1); // the sill
  // the broken leaf, leaning on the wall outside, north of the doorway
  add(box3(g1.x + 0.04, F, door.z1 + 0.3, g1.x + 0.42, F + 2.7, door.z1 + 1.55), 'wood', 'standin-leaf');

  // THE RING: its roof outside the second storey, boards inside it, the stairwell open
  const well = { x0: -21.2, x1: -15.6, z0: 844.6, z1: 846.6 };
  const eave = (x0: number, z0: number, x1: number, z1: number) => add(box3(x0, r0.y, z0, x1, r1.y, z1), 'roof', 'pagoda');
  eave(r0.x, r0.z, r1.x, u0.z); // south
  eave(r0.x, u1.z, r1.x, r1.z); // north: the archer's side
  eave(r0.x, u0.z, u0.x, u1.z); // west
  eave(u1.x, u0.z, r1.x, u1.z); // east
  floor(u0.x, r0.y, u0.z, u1.x, r1.y, well.z0);
  floor(u0.x, r0.y, well.z0, well.x0, r1.y, well.z1);
  floor(well.x1, r0.y, well.z0, u1.x, r1.y, well.z1);
  floor(u0.x, r0.y, well.z1, u1.x, r1.y, u1.z);

  // THE STAIR: 16 treads of 0.4 m up toward -x, the head tread run on to the stairwell's end; one tread is gone
  const treads = 16;
  const foot = -14.2;
  const run = 0.4;
  const rise = (r1.y - F) / treads;
  const missing = 7;
  for (let i = 0; i < treads; i++) {
    if (i === missing) continue;
    const top = i === treads - 1 ? r1.y : F + rise * (i + 1);
    const x1 = foot - run * i;
    wood(i === treads - 1 ? well.x0 : x1 - run, Math.max(F, top - 0.34), well.z0, x1, top, well.z1);
  }
  // the posts under it
  for (const i of [4, 9, 13]) for (const z of [well.z0 + 0.15, well.z1 - 0.15]) {
    const x = foot - run * (i + 0.5);
    wood(x - 0.09, F, z - 0.09, x + 0.09, F + rise * (i + 1) - 0.34, z + 0.09);
  }
  // two loose planks: one across the gap along the wall, one fallen beside the stair
  const gapX = foot - run * missing;
  const over = F + rise * (missing + 2);
  add(box3(gapX - 0.78, over + 0.01, well.z0 + 0.02, gapX + 0.5, over + 0.32, well.z0 + 0.24), 'wood', 'standin-plank');
  add(box3(gapX - 0.6, F, well.z1 + 0.1, gapX + 0.8, F + 0.4, well.z1 + 0.32), 'wood', 'standin-plank');

  // THE SECOND STOREY: four walls, the doorway north onto the ring behind the archer, one torn window east, the west wall whole
  const U = u0.y;
  const out = { x0: -14.8, x1: -13.0, top: U + 2.6 };
  const win = { z0: 847.8, z1: 849.2, y0: U + 1.1, y1: U + 2.5 };
  wall(u0.x, U, u0.z, u1.x, u1.y, u0.z + WALL); // south
  wall(u0.x, U, u0.z + WALL, u0.x + WALL, u1.y, u1.z - WALL); // west
  wall(u0.x, U, u1.z - WALL, out.x0, u1.y, u1.z);
  wall(out.x1, U, u1.z - WALL, u1.x, u1.y, u1.z);
  wall(out.x0, out.top, u1.z - WALL, out.x1, u1.y, u1.z);
  wall(u1.x - WALL, U, u0.z + WALL, u1.x, u1.y, win.z0);
  wall(u1.x - WALL, U, win.z1, u1.x, u1.y, u1.z - WALL);
  wall(u1.x - WALL, U, win.z0, u1.x, win.y0, win.z1);
  wall(u1.x - WALL, win.y1, win.z0, u1.x, u1.y, win.z1);
  // what is left of the window's lattice
  const wx = u1.x - WALL / 2;
  add(box3(wx - 0.03, win.y0, win.z0 + 0.4, wx + 0.03, win.y1, win.z0 + 0.46), 'wood', 'standin-root');
  add(box3(wx - 0.03, win.y1 - 0.6, win.z0 + 0.9, wx + 0.03, win.y1, win.z0 + 0.96), 'wood', 'standin-root');
  add(box3(wx - 0.03, win.y1 - 0.5, win.z0, wx + 0.03, win.y1 - 0.44, win.z0 + 0.96), 'wood', 'standin-root');

  // POSTS AND BEAMS: clear of the way from the door to the stair's foot, and from its head to the north doorway
  for (const z of [847.2, 850.8]) {
    wood(g0.x + WALL, g1.y - 0.3, z - 0.14, g1.x - WALL, g1.y, z + 0.14);
    for (const x of [-19.5, -15.2]) post(x, z, F, g1.y - 0.3);
  }
  for (const [z, xs] of [[845.5, [-12.7]], [851.8, [-18, -12.3]]] as const) {
    wood(u0.x + WALL, u1.y - 0.3, z - 0.14, u1.x - WALL, u1.y, z + 0.14);
    for (const x of xs) post(x, z, U, u1.y - 0.3);
  }
}

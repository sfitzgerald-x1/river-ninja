// THE CLEARING FOR THE DEN beside the Dragon Empress's castle (the user approved the den; the lead: radius 15 m round (62, 248), level at 29.9): a LATE
// ground edit (`deferLateTerrain`), so nothing outside its own cells changes, and nothing further than 22 m from its middle.
//  - THE FLOOR is level; where the hill's low foot stands beside it (up to 5 m higher) the ground runs out gently between 18 and 21.5 m.
//  - HIGH GROUND IS NEVER RAMPED: on most seeds the thousand gates' cliff (41.5, the ground beyond the Empress) comes right up to the circle. There the
//    floor ends at one sheer face; a point left halfway up it, or standing out of it like a nose, would be a step and goes down to the floor too.
//  - THE RIVER's BANK (x 48 and less) and the ground north of z 262 stay; from z 256 on nothing rises (the cliff's foot).
import type { TerrainData } from '../core/contract';
import type { Box3 } from '../core/math';
import type { LevelBuilder } from './builder';

export const EMPRESS_DEN_ON = { on: false };
export const EMPRESS_DEN = { x: 62, z: 248, y: 29.9, r: 15, flat: 18, out: 21.5, low: 5, bank: 48, north: 262, foot: 256 } as const;
/** Its rock, declared to the ground's validators (`ReliefInfo.declared`), a cell round every vertex it may move: the cliff beside the floor is steeper than
 *  70 degrees on purpose. */
export const EMPRESS_DEN_FACES = { kind: 'cliff' as const, name: "the clearing for the den beside the Dragon Empress's castle", rect: { x0: 48, x1: 86, z0: 224, z1: 272 } };

/** Exact (x, z) vertices of solid 90-degree cliff corners created by the clearing: flagged only on the diagonal by `terrainRibs`, not thin fins. */
export function empressDenCorners(H: Heights, g: Grid, before: ArrayLike<number>): { kind: 'cliff'; name: string; rect: { x0: number; x1: number; z0: number; z1: number } }[] {
  const { x0, x1, z0, z1 } = EMPRESS_DEN_FACES.rect, cs = g.cellSize, C = g.cols, lim = Math.tan(Math.PI / 3) * cs;
  const axes = [[1, 1], [C, 1], [C + 1, Math.SQRT2], [C - 1, Math.SQRT2]] as const;
  const isRib = (h: ArrayLike<number>, i: number) => axes.some(([s, w]) => Math.min(h[i] - h[i - s], h[i] - h[i + s]) > lim * w);
  const out: { kind: 'cliff'; name: string; rect: { x0: number; x1: number; z0: number; z1: number } }[] = [];
  for (let z = z0; z <= z1; z += cs)
    for (let x = x0; x <= x1; x += cs) {
      const i = Math.round((z - g.originZ) / cs) * C + Math.round((x - g.originX) / cs);
      if (!isRib(H, i) || isRib(before, i)) continue;
      const y = H[i];
      const solid = [[1, C], [1, -C], [-1, C], [-1, -C]].some(([dx, dz]) => H[i + dx] > y - 3 && H[i + dz] > y - 3 && H[i + dx + dz] > y - 3);
      if (solid) out.push({ kind: 'cliff', name: 'the clearing for the den: solid cliff corner', rect: { x0: x, x1: x, z0: z, z1: z } });
    }
  return out;
}

type Grid = { originX: number; originZ: number; cellSize: number; cols: number; rows: number };
type Heights = { [i: number]: number; length: number };
const ease = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The edit on a height grid, in place. Returns the vertices it changed (1) or not (0). */
export function shapeEmpressDen(H: Heights, g: Grid): Uint8Array {
  const D = EMPRESS_DEN;
  const cs = g.cellSize;
  const at = (x: number, z: number) => Math.round((z - g.originZ) / cs) * g.cols + Math.round((x - g.originX) / cs);
  const box: [number, number, number][] = [];
  for (let z = D.z - 22; z <= D.z + 22; z += cs) for (let x = D.bank + cs; x <= D.x + 22; x += cs) if (Math.hypot(x - D.x, z - D.z) < D.out) box.push([x, z, at(x, z)]);
  const was = new Map<number, number>();
  for (const [x, z] of box) for (const [a, b] of [[0, 0], [cs, 0], [-cs, 0], [0, cs], [0, -cs]]) was.set(at(x + a, z + b), H[at(x + a, z + b)]);
  for (const [x, z, i] of box) {
    const r = Math.hypot(x - D.x, z - D.z);
    if ((z > D.north && r > D.r) || (r > D.flat && H[i] > D.y + D.low)) continue;
    const y = D.y + (H[i] - D.y) * Math.max(ease(D.flat, D.out, r), 1 - ease(D.bank, D.bank + 4, x));
    if (z > D.foot && y > H[i]) continue;
    H[i] = y;
  }
  const sides = [1, -1, g.cols, -g.cols];
  const cut = (i: number) => sides.some((s) => Math.abs(H[i + s] - was.get(i + s)!) > 0.01);
  for (let round = 0; round < 3; round++) {
    // (halfway up the cliff beside the new floor)
    for (const [, , i] of box)
      if (H[i] > 33 && H[i] < 41 && H[i] === was.get(i) && sides.some((s) => Math.abs(H[i + s] - D.y) < 0.3 && Math.abs(H[i + s] - was.get(i + s)!) > 0.01) && [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => H[i + a + b * g.cols] > 41))) H[i] = D.y;
  }
  for (let round = 0; round < 3; round++)
    // (a nose: the floor on three sides of it)
    for (const [, , i] of box) if (H[i] > 33 && sides.filter((s) => H[i + s] < 31.5).length >= 3 && cut(i)) H[i] = D.y;
  const changed = new Uint8Array(g.cols * g.rows);
  for (const [, , i] of box) if (Math.abs(H[i] - was.get(i)!) > 0.01) changed[i] = 1;
    else H[i] = was.get(i)!;
  return changed;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number }[]; structures: number[] };
/** The last build's edit: for the tests; and for the Empress's woods, which decide by the place as it was, `moved` (each vertex the edit changed, its
 *  height before and after) and `gone` (the trunks and rocks it took away). They ask `empressDenOn`: the record belongs to ONE ground, `terrain`, the very
 *  object the edit was made in (null: the last build had no clearing). */
export const EMPRESS_DEN_LAST: { terrain: TerrainData | null; cells: number; cleared: ReturnType<ClearEdited> | null; moved: { i: number; was: number; now: number }[]; gone: { box: Box3 }[]; corners: ReturnType<typeof empressDenCorners> } = { terrain: null, cells: 0, cleared: null, moved: [], gone: [], corners: [] };

/** What the clearing moved and took away ON THIS GROUND: nothing, if the last clearing was made in another one (a copy is another one too). A ground it was
 *  made in, but changed there since, is a fault in the order of the build: `was` would no longer be the place as it was. */
export function empressDenOn(t: TerrainData): Pick<typeof EMPRESS_DEN_LAST, 'moved' | 'gone'> {
  const { terrain, moved, gone } = EMPRESS_DEN_LAST;
  if (terrain !== t) return { moved: [], gone: [] };
  for (const { i, now } of moved)
    if (Math.abs(t.heights[i] - now) >= 0.002) throw new Error(`the den's clearing: vertex ${i} at (${t.originX + (i % t.cols) * t.cellSize}, ${t.originZ + Math.floor(i / t.cols) * t.cellSize}) lies at ${t.heights[i]}, the clearing left it at ${now}: something moved it since`);
  return { moved, gone };
}

export function applyEmpressDen(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(EMPRESS_DEN_LAST, { terrain: null, cells: 0, cleared: null, moved: [], gone: [], corners: [] });
  if (!EMPRESS_DEN_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights);
  const changed = shapeEmpressDen(b.terrain.heights, b.terrain);
  EMPRESS_DEN_LAST.terrain = b.terrain;
  EMPRESS_DEN_LAST.cells = changed.reduce((n, v) => n + v, 0);
  changed.forEach((c, i) => { if (c) EMPRESS_DEN_LAST.moved.push({ i, was: before[i], now: b.terrain.heights[i] }); });
  const boxes = new Map(b.solids.map((s) => [s.id, structuredClone(s.box)]));
  EMPRESS_DEN_LAST.cleared = clear(b, changed, before);
  EMPRESS_DEN_LAST.gone = EMPRESS_DEN_LAST.cleared.solids.map((s) => ({ box: boxes.get(s.id)! }));
  EMPRESS_DEN_LAST.corners = empressDenCorners(b.terrain.heights, b.terrain, before);
  return EMPRESS_DEN_LAST.cells;
}

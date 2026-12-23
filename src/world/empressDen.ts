// THE CLEARING FOR THE DEN beside the Dragon Empress's castle (the user approved the den; the lead: radius 15 m round (62, 248), level at 29.9): a LATE
// ground edit (`deferLateTerrain`), so nothing outside its own cells changes, and nothing further than 22 m from its middle.
//  - THE FLOOR is level; where the hill's low foot stands beside it (up to 5 m higher) the ground runs out gently between 18 and 21.5 m.
//  - HIGH GROUND IS NEVER RAMPED: on most seeds the thousand gates' cliff (41.5, the ground beyond the Empress) comes right up to the circle. There the
//    floor ends at one sheer face; a point left halfway up it, or standing out of it like a nose or a thin corner, goes down to the floor too.
//  - THE RIVER's BANK (x 48 and less) and the ground north of z 262 stay; from z 256 on nothing rises (the cliff's foot).
import type { Box3 } from '../core/math';
import type { LevelBuilder } from './builder';

export const EMPRESS_DEN_ON = { on: false };
export const EMPRESS_DEN = { x: 62, z: 248, y: 29.9, r: 15, flat: 18, out: 21.5, low: 5, bank: 48, north: 262, foot: 256 } as const;
/** Its rock, declared to the ground's validators (`ReliefInfo.declared`), a cell round every vertex it may move: the cliff beside the floor is steeper than
 *  70 degrees on purpose. */
export const EMPRESS_DEN_FACES = { kind: 'cliff' as const, name: "the clearing for the den beside the Dragon Empress's castle", rect: { x0: 48, x1: 86, z0: 224, z1: 272 } };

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
  // (a corner of the cliff one vertex thin, between the new floor and low ground beside it: the validators' blade, `terrainRibs`, 60 degrees on both sides.
  //  North of `D.north` the gates' wood plants by its cell's ground: leave the cliff vertex at `D.north` up where that leaves no blade; any other goes down)
  const steep = Math.tan(Math.PI / 3) * cs;
  const axes = [[1, 1], [g.cols, 1], [g.cols + 1, Math.SQRT2], [g.cols - 1, Math.SQRT2]] as const;
  const blade = (h: (i: number) => number, i: number) => axes.some(([s, w]) => Math.min(h(i) - h(i - s), h(i) - h(i + s)) > steep * w);
  const first = Float64Array.from({ length: H.length }, (_, i) => was.get(i) ?? H[i]);
  const newBlades = (h: (i: number) => number) => box.filter(([, , i]) => h(i) > 33 && blade(h, i) && !blade((k) => first[k], i));
  if (newBlades((k) => H[k]).some(([, z]) => z > D.north)) {
    const up = Float64Array.from(H);
    for (let round = 0; round < 2; round++)
      for (const [, , i] of newBlades((k) => up[k]))
        for (const [s, w] of axes) {
          if (Math.min(up[i] - up[i - s], up[i] - up[i + s]) <= steep * w) continue;
          const pick = [i - s, i + s].filter((k) => first[k] > 33 && up[k] < first[k] - 0.5 && g.originZ + Math.floor(k / g.cols) * cs <= D.north && Math.hypot(g.originX + (k % g.cols) * cs - D.x, g.originZ + Math.floor(k / g.cols) * cs - D.z) > 14);
          pick.sort((p, q) => Math.hypot(g.originX + (q % g.cols) * cs - D.x, g.originZ + Math.floor(q / g.cols) * cs - D.z) - Math.hypot(g.originX + (p % g.cols) * cs - D.x, g.originZ + Math.floor(p / g.cols) * cs - D.z));
          if (pick.length) up[pick[0]] = first[pick[0]];
        }
    if (!newBlades((k) => up[k]).length) for (const [, , i] of box) H[i] = up[i];
  }
  for (let round = 0; round < 3; round++) for (const [, , i] of newBlades((k) => H[k])) H[i] = D.y;
  const changed = new Uint8Array(g.cols * g.rows);
  for (const [, , i] of box) if (Math.abs(H[i] - was.get(i)!) > 0.01) changed[i] = 1;
    else H[i] = was.get(i)!;
  return changed;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number }[]; structures: number[] };
/** The last build's edit: for the tests; and for the Empress's woods, which decide by the place as it was, `moved` (each vertex the edit changed, its
 *  height before and after; journey/empressWoods.ts checks that they match the ground it is given) and `gone` (the trunks and rocks it took away). */
export const EMPRESS_DEN_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null; moved: { i: number; was: number; now: number }[]; gone: { box: Box3 }[] } = { cells: 0, cleared: null, moved: [], gone: [] };

export function applyEmpressDen(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(EMPRESS_DEN_LAST, { cells: 0, cleared: null, moved: [], gone: [] });
  if (!EMPRESS_DEN_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights);
  const changed = shapeEmpressDen(b.terrain.heights, b.terrain);
  EMPRESS_DEN_LAST.cells = changed.reduce((n, v) => n + v, 0);
  changed.forEach((c, i) => { if (c) EMPRESS_DEN_LAST.moved.push({ i, was: before[i], now: b.terrain.heights[i] }); });
  const boxes = new Map(b.solids.map((s) => [s.id, structuredClone(s.box)]));
  EMPRESS_DEN_LAST.cleared = clear(b, changed, before);
  EMPRESS_DEN_LAST.gone = EMPRESS_DEN_LAST.cleared.solids.map((s) => ({ box: boxes.get(s.id)! }));
  return EMPRESS_DEN_LAST.cells;
}

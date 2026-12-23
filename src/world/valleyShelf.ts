// THE BROKEN SHELVES: the valley's west side was raised to keep him inside the hunters' area (`westFoot` in `forestGround.ts`), and
// in two places that rise ends flat: between x -62 and -48, z 562 and 592 at about y 79.5, 13 m over the valley's floor, and further north,
// between x -64 and -52, z 622 and 636, at about y 80.7. From the lookout the first is a white terrace with a few old bamboo stems on it, and
// nothing in this valley looks like that; the second is one of the same kind. Their tops are broken into slabs of rock: they dip to the
// south-west, climb about 3 m a cell twice and then drop; beside the rock in the south of the first they stay low. UPWARDS ONLY, by 1 to 6 m:
// FROM BELOW he gets onto none of these shelves, and a slab lower than the old top would be a step for him. Only what lies in a shelf's height
// band is the shelf: the face below it and the rock above it stay as they are.
//
// FROM ABOVE it is another matter with the second: it lies about 25 m from the upper valley (y 78.5, north of z 656), and from there he can come
// over onto it, today as before. The slabs open nothing new there (checked on paper, seeds 1 to 3).
//
// Two more flat tops showed as light lines from the lookout, to the south: the rock shoulder at the old fall in the east (x 90 to 128, z 532 to 540,
// y 88 to 90), and a small one over the south-west corner (x -54 to -42, z 550 to 560). They get the same slabs; nobody gets onto the shoulder
// from the valley or from the Ronin's side, before or after (the step rule on paper, seeds 1 to 3).
//
// ORDER: after the lift, whose west end closes the valley beside them, and after the hollow behind the graves (`newValley.ts`); before all that is
// built on the finished ground, and before the hunters are laid. Like the hollow it does not ask for the gorge.
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { NORTH_LIFT, NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';

type Shelf = {
  /** the vertices it may raise, edges included */
  box: { x0: number; x1: number; z0: number; z1: number };
  /** … and of those the ones that lie this high before the step (m): the flat top */
  band: { y0: number; y1: number };
  /** beside the rock in the south, up to this z: this much up, and up to `rough` more. Without it the slabs lie over all of the shelf */
  south?: { z1: number; up: number; rough: number };
};
const SHELVES: Shelf[] = [
  // the first: the long one in the south, its south end beside the rock
  { box: { x0: -62, x1: -48, z0: 562, z1: 592 }, band: { y0: 79.0, y1: 80.1 }, south: { z1: 566, up: 1, rough: 0.8 } },
  // the second: 30 m north of it, the last flat ground before the rib that closes the west end (z 638)
  { box: { x0: -64, x1: -52, z0: 622, z1: 636 }, band: { y0: 80.0, y1: 81.6 } },
  // the third, ON THE EAST SIDE: the top of the rock shoulder at the old fall (`forestGround.ts` (2)), which keeps him from coming up the river
  // round the Ronin; it stands 14 m and more over all he can stand on beside it, on both sides of it, and only grows
  { box: { x0: 90, x1: 128, z0: 532, z1: 540 }, band: { y0: 88.0, y1: 90.7 } },
  // the fourth: a small one south of the first, on the rock over the valley's south-west corner
  { box: { x0: -54, x1: -42, z0: 550, z1: 560 }, band: { y0: 87.4, y1: 88.6 } },
];
export const VALLEY_SHELF = {
  on: true,
  shelves: SHELVES,
  /** the slabs: the three steps of one (m up), the roughness on them (half of it up, half down), and the least and the most in all */
  slabs: { up: [1, 3.6, 5.6], rough: 0.8, least: 1, most: 6 },
  /** THE SHELF IS CLOSED FROM BELOW, NOT BY THE RIB: nobody gets onto it (valleyShelf.test, row e), and whoever stands there has come down from the upper
   *  valley. The rib closes only the way over the top. Round its east end, x -50, the real player set down on the shelf gets into the upper valley 4, 11 and 4
   *  times in 3,000 on seeds 1, 2 and 3, with two Phase steps; the lead accepts that. ANYTHING NEW within reach of the shelf from below (a post, a boulder, a
   *  trunk) means running row (e) again, and if his feet come within 3 m of the shelf there, the east end has to be closed.
   *  THE RIB north of the second shelf (`NORTH_LIFT.westEnd.rib`) was set 11 m over the shelf's flat
   *  top, and the slabs took up to 6 m of that. So it is set again, over the slabs: its crest `over` m above the highest one within `near` m along it, from its
   *  first row to the last before the line; `rough` on top. (Behind it the lifted rock stands at 94.8: it shows a metre or two over that) */
  rib: { on: true, shelf: 1, x0: -66, x1: -52, z0: 638, over: 8.6, near: 4, rough: 0.8 },
};
/** `edited`: every vertex it raised; `rib`: those of them that are the rib's */
export type ValleyShelfRecord = { edited: number[]; rib: number[]; removed: number[]; standing: string[] };
export const VALLEY_SHELF_OF = new WeakMap<Level, ValleyShelfRecord>();

/** 0 … 1, uneven from vertex to vertex, the same on every seed */
const rough = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 1.7 + z * 0.43) * Math.sin(z * 1.13 - x * 0.37 + 0.9);
/** slabs that dip to the south-west: up about 3 m a cell twice, then a drop; low beside the rock in the south, where the shelf has some */
const rise = (x: number, z: number, { south }: Shelf) => {
  const { slabs } = VALLEY_SHELF;
  if (south && z <= south.z1) return south.up + south.rough * rough(x, z);
  const k = (((Math.floor(x / 2) + 2 * Math.floor(z / 2) + Math.trunc(2 * Math.sin(z * 0.31))) % 3) + 3) % 3;
  return Math.max(slabs.least, Math.min(slabs.most, slabs.up[k] + slabs.rough * (rough(x, z) - 0.5)));
};

export function valleyShelf(level: Level, rec?: StretchRecord): void {
  const S = VALLEY_SHELF;
  if (!S.on || !NORTH_LIFT_OF.has(level) || VALLEY_SHELF_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const edited = new Set<number>();
  // (every height, of all shelves, is read before the first vertex moves)
  const up: [number, number][] = [];
  for (const shelf of S.shelves) {
    const { box, band } = shelf;
    for (let z = box.z0; z <= box.z1; z += cs)
      for (let x = box.x0; x <= box.x1; x += cs) {
        const i = at(x, z);
        if (H[i] >= band.y0 && H[i] <= band.y1) up.push([i, H[i] + rise(x, z, shelf)]);
      }
  }
  for (const [i, y] of up) {
    H[i] = y;
    edited.add(i);
  }
  // NO TROUGH AT THE RIB'S FOOT: on the second shelf's northernmost row (z = 636), a slab dipping lower than row z = 634 right
  // against the sheer rib (z = 638) made a V-pocket where falling players hung until the rescue clock fetched them (176 of 2015 on seed 1).
  // Raising those dips to row z = 634's height keeps them within the slabs' peak (the rib does not rise) and leaves 0 held.
  if (S.rib.on) {
    const { box } = S.shelves[S.rib.shelf];
    for (let x = box.x0; x <= box.x1; x += cs) {
      const i = at(x, box.z1), south = H[at(x, box.z1 - cs)];
      if (edited.has(i) && H[i] < south) H[i] = south;
    }
  }
  // THE RIB, over the slabs as they now stand
  const rib: number[] = [];
  const R = S.rib;
  if (R.on) {
    const { box } = S.shelves[R.shelf];
    const slabs: [number, number][] = [];
    for (let z = box.z0; z <= box.z1; z += cs) for (let x = box.x0; x <= box.x1; x += cs) if (edited.has(at(x, z))) slabs.push([x, H[at(x, z)]]);
    for (let x = R.x0; x <= R.x1; x += cs) {
      const top = Math.max(-Infinity, ...slabs.filter(([a]) => Math.abs(a - x) <= R.near).map(([, y]) => y));
      for (let z = R.z0; z < NORTH_LIFT.z; z += cs) {
        const i = at(x, z);
        const y = top + R.over + R.rough * rough(x, z);
        if (y > H[i] + 0.01) (H[i] = y), edited.add(i), rib.push(i);
      }
    }
  }
  // (all of it is rock, the few level places too; round it what has become steep)
  if (t.paint) {
    const hf = new Heightfield(t);
    for (const i of edited) t.paint[i] = 2;
    for (const i of edited) for (const j of [i - 1, i + 1, i - t.cols, i + t.cols]) if (hf.slopeDeg(t.originX + (j % t.cols) * cs, t.originZ + Math.floor(j / t.cols) * cs) > 35) t.paint[j] = 2;
  }

  // what stood there: trunks, rocks and decor go (the old stems); anything built, and any enemy, is reported
  const replaced = rec ? (rec.replaced ??= []) : [];
  const by = 'the broken shelf in the west';
  const on = (x: number, z: number) => {
    const k = Math.floor((z - t.originZ) / cs) * t.cols + Math.floor((x - t.originX) / cs);
    return [0, 1, t.cols, t.cols + 1].some((o) => edited.has(k + o));
  };
  const removed: number[] = [];
  const standing: string[] = [];
  level.solids = level.solids.filter((s) => {
    const { min, max } = s.box;
    const nx = Math.max(1, Math.ceil(max.x - min.x));
    const nz = Math.max(1, Math.ceil(max.z - min.z));
    let hit = false;
    for (let i = 0; !hit && i <= nx; i++) for (let j = 0; !hit && j <= nz; j++) hit = on(min.x + ((max.x - min.x) * i) / nx, min.z + ((max.z - min.z) * j) / nz);
    if (!hit) return true;
    if (s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) return removed.push(s.id), replaced.push({ kind: 'solid', id: s.id, by, removed: true }), false;
    standing.push(`${s.tag ?? s.material} #${s.id}`);
    return true;
  });
  level.decor = level.decor.filter((d) => !on(d.pos.x, d.pos.z) || (replaced.push({ kind: 'decor', id: d.id, by, removed: true }), false));
  for (const e of level.spawns.enemies) if (on(e.pos.x, e.pos.z)) standing.push(`enemy at (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)})`);
  VALLEY_SHELF_OF.set(level, { edited: [...edited], rib, removed, standing });
}

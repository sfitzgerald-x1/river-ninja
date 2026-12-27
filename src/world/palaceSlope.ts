// THE HILLSIDE OUTSIDE THE PALACE's WEST WALLS (the mechanics lead and the captain, 2026-12-22; the palace owner's measurements): it came down
// to the walls as a gentle slope, up which he walked beside the audience hall to 82 m and more, over the hall's coping (81), and jumped
// past gates 2, 3 and 4. THE RULE: no ground he can stand on within 40 m of the outer face of a court's wall is higher than that
// wall's coping less 8.2 m.
//  HOW: row by row, the hill's gentle foot comes down to an almost level floor, 69 – 70 m, back to where the hill behind it is steep by itself;
//  there the hill stands straight up over the floor. (Level, because at the foot of a face his feet stand higher than the floor before it.)
//  Up to 92 m the face rises 59° and more a cell: a natural ledge in it goes (seed 3 had one at 90 m). Nothing is raised, no wall is built, nothing here is a slide-off stone. The
//  ground inside the walls is not touched; outside, it goes down beside them too, never to their foundations (the ends of three walls
//  stood in the slope, level with their own copings).
// A step of the palace's own ground: the last thing `applyPalaceGround` does. Stretched coordinates.
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { AUTUMN_WIDER_ON } from './journey/palace/autumnWider';
import type { StretchRecord } from './stretch';

export const PALACE_SLOPE_ON = { on: true };
/** The courts' outer walls on the west side: x0, z0, x1, z1, the top of the coping (the palace owner's list) */
export type SlopeWall = { name: string; x0: number; z0: number; x1: number; z1: number; top: number };
export const PALACE_SLOPE = {
  walls: [
    { name: "the drill yard's west wall", x0: -40.5, z0: 788.6, x1: -39.5, z1: 822, top: 80 },
    { name: "the lane's south wall", x0: -53.5, z0: 822, x1: -39.5, z1: 823.5, top: 80 },
    { name: "the lane's west wall", x0: -41, z0: 823.5, x1: -40, z1: 831.5, top: 80 },
    { name: 'between the lane and the hall', x0: -62, z0: 831.5, x1: 24, z1: 833, top: 81 },
    { name: "the hall's west wall", x0: -42, z0: 833, x1: -41, z1: 869, top: 81 },
    { name: 'between the hall and the alleys', x0: -65, z0: 869, x1: -41, z1: 870, top: 81 },
    { name: "the alleys' west wall", x0: -58, z0: 869, x1: -57, z1: 935, top: 89.2 },
  ] as SlopeWall[],
  /** the lead's guard: a coping stands this much over what he stands on, within `reach` */
  guard: 8.2,
  reach: 40,
  /** rows; the change fades out over `ease` m north of the last (in the south the hill's own cliff ends it) */
  z0: 794,
  z1: 910,
  ease: 8,
  /** where a row starts, just outside the walls: south of `z`, and from there on (winter's west wall begins at z 853; with the wider autumn the garden's west wall begins at `wider`) */
  from: { south: -42, z: 853, wider: 823.5, north: -60 },
  limit: -98,
  /** what stands over `base` keeps `keep` of what it rises over it */
  base: 68.8,
  keep: 0.05,
  /** the face behind the floor, where it is lower than `top`, rises at least `steep` a cell; it stays `over` over the floor */
  steep: 3.3,
  top: 92,
  over: 4,
  /** the hill is wall enough where its next vertex stands `first` over the floor and it goes on rising `rise` a cell */
  first: 5,
  rise: 2.6,
};
/** the highest he may stand at (x, z), Infinity out of every wall's reach */
export function slopeLimit(x: number, z: number): number {
  const S = PALACE_SLOPE;
  return S.walls.reduce((m, w) => (Math.hypot(Math.max(w.x0 - x, 0, x - w.x1), Math.max(w.z0 - z, 0, z - w.z1)) <= S.reach ? Math.min(m, w.top - S.guard) : m), Infinity);
}
export interface PalaceSlopeRecord { edited: number[]; floor: [z: number, x: number][]; open: number[]; removed: { solids: number[]; decor: number }; seated: number; structures: string[]; spawns: string[] }
export const PALACE_SLOPE_OF = new WeakMap<Level, PalaceSlopeRecord>();

type Grid = { heights: { [i: number]: number; length: number }; originX: number; originZ: number; cellSize: number; cols: number; rows: number };
/** the ground alone, in place: the vertices it changed, each row's last floor vertex, and rows with no hill steep enough inside `limit` */
export function shapePalaceSlope(t: Grid, opts?: { fallback?: boolean; wider?: boolean }): { changed: Uint8Array; floor: [number, number][]; open: number[] } {
  const S = PALACE_SLOPE;
  const fallback = opts?.fallback ?? true;
  const north = opts?.wider ?? AUTUMN_WIDER_ON.on ? S.from.wider : S.from.z;
  const cs = t.cellSize;
  const was = Float64Array.from(t.heights as ArrayLike<number>);
  const changed = new Uint8Array(was.length);
  const floor: [number, number][] = [];
  const open: number[] = [];
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  // Two-pass floor edge `f(z)`: first find each row's natural steep face, then limit adjacent-row jumps to 1 cell (`cs`) so no step between two rows leaves a standable saddle (e.g. z 884/886 or 896/898).
  const zs: number[] = [];
  for (let z = S.z0; z < S.z1 + S.ease; z += cs) zs.push(z);
  const x0s = zs.map((z) => (z >= north ? S.from.north : S.from.south));
  const fs = zs.map((z, idx) => {
    const x0 = x0s[idx];
    const h = (x: number) => was[at(x, z)];
    const low = (y: number) => (y <= S.base ? y : S.base + (y - S.base) * S.keep);
    let f = x0;
    while (f > S.limit && !(h(f - cs) - low(h(f)) >= S.first && h(f - 2 * cs) - h(f - cs) >= S.rise && h(f - 3 * cs) - h(f - 2 * cs) >= S.rise)) f -= cs;
    return f <= S.limit ? (fallback ? Math.min(x0, -72) : S.limit) : f;
  });
  for (let i = 1; i < fs.length; i++) if (fs[i] > S.limit && fs[i - 1] > S.limit) fs[i] = Math.min(fs[i], fs[i - 1] + cs);
  for (let i = fs.length - 2; i >= 0; i--) if (fs[i] > S.limit && fs[i + 1] > S.limit) fs[i] = Math.min(fs[i], fs[i + 1] + cs);
  for (let i = 1; i < fs.length - 1; i++) if (fs[i] > S.limit && fs[i - 1] > S.limit && fs[i + 1] > S.limit && fs[i] < fs[i - 1] && fs[i] < fs[i + 1]) fs[i] = Math.min(fs[i - 1], fs[i + 1]);
  for (let idx = 0; idx < zs.length; idx++) {
    const z = zs[idx], x0 = x0s[idx];
    const w = z <= S.z1 ? 1 : 1 - (z - S.z1) / S.ease;
    const h = (x: number) => was[at(x, z)];
    const low = (y: number) => (y <= S.base ? y : S.base + (y - S.base) * S.keep);
    if (fs[idx] <= S.limit) {
      open.push(z);
      continue;
    }
    const f = Math.max(S.limit + cs, fs[idx]);
    floor.push([z, f]);
    for (let x = f; x <= x0; x += cs) {
      const y = h(x) + (low(h(x)) - h(x)) * w;
      if (h(x) - y < 0.02) continue;
      t.heights[at(x, z)] = y;
      changed[at(x, z)] = 1;
    }
    if (z > S.z1) continue; // (north of the last row the change only fades out)
    let a = f - cs;
    while (a > S.limit && h(a) < S.top) a -= cs;
    for (let x = a + cs; x < f; x += cs) {
      const y = Math.min(h(x), t.heights[at(x - cs, z)] - S.steep);
      if (h(x) - y < 0.02 || y < t.heights[at(f, z)] + S.over) continue;
      t.heights[at(x, z)] = y;
      changed[at(x, z)] = 1;
    }
    // Check the finished ground behind `f`: from the floor up to `S.top` (92 m), every step must rise steeply (`first`, then `rise` per cell); otherwise flag the row in `open`.
    const g = (x: number) => t.heights[at(x, z)];
    const wall = g(f - cs) - g(f) >= S.first && (g(f - cs) >= S.top || (g(f - 2 * cs) - g(f - cs) >= S.rise && (g(f - 2 * cs) >= S.top || g(f - 3 * cs) - g(f - 2 * cs) >= S.rise)));
    if (!wall) open.push(z);
  }
  return { changed, floor, open };
}

/** `wider`: the garden's west wall stands from z 823.5 on (`AUTUMN_WIDER_ON`; not in a comparison build without the garden) */
export function applyPalaceSlope(level: Level, rec: StretchRecord, wider = AUTUMN_WIDER_ON.on): void {
  if (!PALACE_SLOPE_ON.on) return;
  const t = level.terrain;
  const { changed, floor, open } = shapePalaceSlope(t, { wider });
  const cs = t.cellSize;
  const C = t.cols;
  const hf = new Heightfield(t);
  const onCell = (x: number, z: number) => {
    const c = Math.floor((x - t.originX) / cs);
    const r = Math.floor((z - t.originZ) / cs);
    return [0, 1].some((a) => [0, 1].some((b) => c + a >= 0 && r + b >= 0 && c + a < C && r + b < t.rows && changed[(r + b) * C + c + a] === 1));
  };
  const touches = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => {
    for (let x = b.min.x; x < b.max.x + 0.5; x += 0.5) for (let z = b.min.z; z < b.max.z + 0.5; z += 0.5) if (onCell(Math.min(x, b.max.x), Math.min(z, b.max.z))) return true;
    return false;
  };
  // (paint: the floor's ground plain, the face behind it rock)
  if (t.paint) for (let i = 0; i < changed.length; i++) if (changed[i]) t.paint[i] = hf.slopeDeg(t.originX + (i % C) * cs, t.originZ + Math.floor(i / C) * cs) > 45 ? 2 : 0;
  const replaced = (rec.replaced ??= []);
  const by = "the hillside outside the palace's west walls";
  const removed = { solids: [] as number[], decor: 0 };
  const structures: string[] = [];
  level.solids = level.solids.filter((s) => {
    if (!touches(s.box)) return true;
    if (s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) {
      removed.solids.push(s.id);
      replaced.push({ kind: 'solid', id: s.id, by, removed: true });
      return false;
    }
    structures.push(`#${s.id} ${s.tag ?? s.material}`);
    return true;
  });
  // (plants go down with the ground they stand on; on the new face they are gone)
  let seated = 0;
  level.decor = level.decor.filter((d) => {
    if (!onCell(d.pos.x, d.pos.z)) return true;
    if (hf.slopeDeg(d.pos.x, d.pos.z) <= 35) {
      d.pos.y = hf.height(d.pos.x, d.pos.z);
      seated++;
      replaced.push({ kind: 'decor', id: d.id, by });
      return true;
    }
    removed.decor++;
    replaced.push({ kind: 'decor', id: d.id, by, removed: true });
    return false;
  });
  // (its faces declared, as the palace ground's: a cell any of whose corners it changed, and the cells beside them)
  const info = RELIEF_OF.get(level);
  if (info) {
    const prev = info.extraFeature;
    info.extraFeature = (x, z) => prev?.(x, z) || [-cs, 0, cs].some((a) => [-cs, 0, cs].some((b) => onCell(x + a, z + b)));
  }
  const spawns = level.spawns.enemies.filter((e) => onCell(e.pos.x, e.pos.z)).map((e) => String(e.id));
  PALACE_SLOPE_OF.set(level, { edited: [...changed.keys()].filter((i) => changed[i]), floor, open, removed, seated, structures, spawns });
}

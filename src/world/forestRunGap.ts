// THE WALLED RUN GAP, TAKEN OUT OF THE FOREST (the user's own play, the captain's b702dc27: "a weird structure on the right of
// the canyon in the bamboo maze"). Two rock faces with a sunken channel between them stood on the forest's west side (GS → GN,
// x −42 … −32, z 572 … 608 on the seeds that have it): main's wall-run piece from before the maze. The faces go, and the channel
// is filled to the floor beside it, row by row from rim to rim.
//
// LAST OF ALL (after every leg's post-stretch jobs, the hunt's among them): the hunters, trails, canes and ids are placed on the
// level as it was, so nothing outside the patch can move. Only records standing on filled ground change: they are lifted with it.
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { FOREST_GROUND_OF, FOREST_GROUND_ON } from './forestGround';
import type { StretchRecord } from './stretch';

export const FOREST_RUN_GAP = {
  /** the switch (its test compares the build with it off) */
  out: true,
  /** the rims' columns, and the rows between which a pit is filled; what lies outside is never written */
  x0: -44,
  x1: -30,
  z0: 570,
  z1: 610,
} as const as { out: boolean; x0: number; x1: number; z0: number; z1: number };

export type RunGapRecord = { faces: number[]; filled: number[]; deepest: number; lifted: number };
export const FOREST_RUN_GAP_OF = new WeakMap<Level, RunGapRecord>();

export function closeRunGap(level: Level, rec?: StretchRecord): void {
  const G = FOREST_RUN_GAP;
  if (!G.out || !FOREST_GROUND_ON.on || !FOREST_GROUND_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const I = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  // (a face between the rims that reaches into the rows: seed 8's end at z 612)
  const inPatch = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => b.min.x >= G.x0 - 0.01 && b.max.x <= G.x1 + 0.01 && b.max.z > G.z0 && b.min.z < G.z1;
  // (by tag and place, never by id: the spur's slit boxes, at x 58 … 71, are another thing)
  const faces = level.solids.filter((s) => s.tag === 'runnable' && inPatch(s.box)).map((s) => s.id);
  const was = new Heightfield({ ...t, heights: Array.from(H) });
  const fill = new Map<number, number>();
  let deepest = 0;
  for (let z = G.z0; z <= G.z1 + 1e-9; z += cs) {
    const a = H[I(G.x0, z)];
    const b = H[I(G.x1, z)];
    for (let x = G.x0 + cs; x < G.x1 - 1e-9; x += cs) {
      const h = a + ((b - a) * (x - G.x0)) / (G.x1 - G.x0);
      const d = h - H[I(x, z)];
      deepest = Math.max(deepest, d);
      if (d > 0.05) fill.set(I(x, z), h);
    }
  }
  // (plain floor already: no face, and nothing more than 2 m under its rims)
  if (!faces.length && deepest <= 2) return;
  for (const [i, h] of fill) {
    H[i] = h;
    if (t.paint) t.paint[i] = t.paint[I(G.x0, t.originZ + Math.floor(i / t.cols) * cs)];
  }
  const now = new Heightfield(t);
  const gone = new Set(faces);
  level.solids = level.solids.filter((s) => !gone.has(s.id));
  const by = 'the run gap taken out';
  const replaced = rec ? (rec.replaced ??= []) : [];
  for (const id of faces) replaced.push({ kind: 'solid', id, by, removed: true });
  // WHAT STOOD ON THE FILLED GROUND is lifted with it
  let lifted = 0;
  const rise = (x: number, z: number) => (x > G.x0 && x < G.x1 && z > G.z0 - cs && z < G.z1 + cs ? now.height(x, z) - was.height(x, z) : 0);
  const lift = (p: { x: number; y: number; z: number }): boolean => {
    const d = rise(p.x, p.z);
    if (Math.abs(d) < 1e-6) return false;
    p.y += d;
    lifted++;
    return true;
  };
  for (const d of level.decor) if (lift(d.pos)) replaced.push({ kind: 'decor', id: d.id, by });
  for (const s of level.solids) {
    const d = rise((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
    if (Math.abs(d) < 1e-6 || s.box.max.x - s.box.min.x > G.x1 - G.x0) continue;
    s.box.min.y += d;
    s.box.max.y += d;
    lifted++;
    replaced.push({ kind: 'solid', id: s.id, by });
  }
  for (const p of level.pickups ?? []) lift(p.pos);
  for (const p of level.paths ?? []) for (const q of p.points) lift(q);
  for (const h of level.hunts ?? []) for (const c of [...((h as { clearings?: { pos: { x: number; y: number; z: number } }[] }).clearings ?? []), ...(h.glades ?? [])]) lift(c.pos);
  const g = FOREST_GROUND_OF.get(level)!;
  g.edited.push(...[...fill.keys()].filter((i) => !g.edited.includes(i)));
  g.removed.solids.push(...faces);
  FOREST_RUN_GAP_OF.set(level, { faces, filled: [...fill.keys()], deepest, lifted });
}

type Job = (level: Level, parts: never, rec: StretchRecord | undefined) => void;
const lastJob: Job = (level, _parts, rec) => closeRunGap(level, rec);
/** Registers `closeRunGap` as the LAST post-stretch job of the last leg (moved to the end if already there); a level without
 *  legs has no later job to wait for: done at once. */
export function runGapLast(level: Level, legs: unknown[] | undefined, rec: StretchRecord): void {
  const leg = legs?.[legs.length - 1] as { postStretch?: Job[] } | undefined;
  if (!leg) return closeRunGap(level, rec);
  const jobs = (leg.postStretch ??= []);
  const k = jobs.indexOf(lastJob);
  if (k >= 0) jobs.splice(k, 1);
  jobs.push(lastJob);
}

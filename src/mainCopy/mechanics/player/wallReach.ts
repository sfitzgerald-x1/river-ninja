// M-WALL — the motor's measured WALL-RUN reach (lead request; the level's wall-run sections). Fixtures + measuring
// helpers, all through the jumpkit driver `wallRun` (the same patterns the level's tests play). wallReach.test.ts
// re-measures the table (wallReachTable.ts) — a cheap subset always, the jittered sweeps behind MEASURE=1.
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { wallRun, type Jitter, type WallRunOpts, type WallRunResult } from './jumpkit';
import { rig, type Rig } from './testkit';

let ids = 47_000;
export const W = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({
  id: ids++,
  box: box3(x0, y0, z0, x1, y1, z1),
  material: 'plaster',
  ...extra,
});
/** Flat ground at `floor` (default 0) under the given solids. */
export const level =
  (solids: Solid[], floor = 0, terrain?: (x: number, z: number) => number) =>
  (l: Level): void => {
    l.terrain = terrainFromFn(-60, -60, 1, 121, 181, terrain ?? (() => floor));
    l.rivers = [];
    l.zones = [];
    l.solids = solids;
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
/** The standard runnable face: x = 1 (normal −x, he runs on the x < 1 side) along +z from z 0 to `len`, `h` tall above
 *  y 0, 0.6 m thick. */
export const face = (len = 40, h = 10, extra: Partial<Solid> = {}): Solid => W(1, -40, 0, 1.6, h, len, extra);
export const FACE: WallRunOpts['wall'] = { from: { x: 1, z: 0 }, to: { x: 1, z: 40 } };
/** The approach start for an entry at `deg` to the face plane (aimed 2.5 m along it). */
export const start = (deg: number, back = 7) => {
  const a = (deg * Math.PI) / 180;
  return { x: 1 - back * Math.sin(a), y: 0, z: 2.5 - back * Math.cos(a) };
};
/** The approach deck (top 0) for runs over a pit: x −12…1, z −20…3 (the floor of the level is far below). */
export const DECK = (): Solid => W(-12, -40, -20, 1, 0, 3, { material: 'stone' });

export function runOn(solids: Solid[], o: Omit<WallRunOpts, 'wall'> & { wall?: WallRunOpts['wall']; deg?: number; floor?: number }): { r: Rig; res: WallRunResult } {
  const r = rig(start(o.deg ?? 30), { level: level(solids, o.floor ?? 0) });
  const res = wallRun(r.sim, r.p, { wall: FACE, ...o });
  return { r, res };
}

// ================================================================================================= 1. the run itself
/** Along the standard face from an entry: metres along, feet height change, seconds. */
export function along(entry: 'sprint' | 'run' | 'jump', deg = 30, j?: Jitter) {
  const { res } = runOn([face()], { entry, exit: 'none', deg, jitter: j });
  return { ran: res.ran, length: res.ranAlong, dy: res.runDy, time: res.runTime };
}
/** The approach angles (deg to the face plane, 5° steps) that start an along-run for an entry. */
export function angleWindow(entry: 'sprint' | 'run' | 'jump') {
  const ok = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75].filter((d) => along(entry, d).length > 2);
  return { min: ok.length ? Math.min(...ok) : 0, max: ok.length ? Math.max(...ok) : 0 };
}
/** The lowest face (top above the approach ground) that starts a run, for an entry (5 cm resolution). */
export function minFaceHeight(entry: 'sprint' | 'jump') {
  for (let h = 1.0; h <= 4; h += 0.05) {
    const { res } = runOn([face(40, h)], { entry, exit: 'none' });
    if (res.ran && res.ranAlong > 2) return Math.round(h * 100) / 100;
  }
  return NaN;
}

// ================================================================================================= 2. exits
/** The run over a pit (floor far below): the deck, the standard face 40 m long. */
const pit = (extra: Solid[] = []) => [DECK(), face(), ...extra];
/** The feet height where he leaves the face for an exit (the reference for the landing levels). */
const exitY = new Map<string, number>();
export function exitHeight(exit: 'kick' | 'jumpOff', len = 40): number {
  const key = `${exit}|${len}`;
  const c = exitY.get(key);
  if (c !== undefined) return c;
  const { res } = runOn([DECK(), face(len)], { wall: { from: { x: 1, z: 0 }, to: { x: 1, z: len } }, entry: 'jump', exit, target: exit === 'kick' ? { x: -20, z: 20 } : { x: 1, z: len + 20 }, double: false, dash: false, floor: -30 });
  const y = res.exitAt?.y ?? NaN;
  exitY.set(key, y);
  return y;
}
/** Kick away: a landing deck parallel to the face at distance `D` (its edge at x = 1 − D), top `rel` relative to the
 *  feet at the kick; can he land standing on it? (`full`: with the double jump and dash at these ticks, else the kick alone) */
export function kickLands(D: number, rel: number, full: boolean, j?: Jitter, djTick?: number, dashTick?: number): boolean {
  const top = exitHeight('kick') + rel;
  const solids = pit([W(-40, -40, 6, 1 - D, top, 70, { material: 'stone' })]); // (beyond the approach deck)
  const r = rig(start(30), { level: level(solids, -30) });
  const res = wallRun(r.sim, r.p, { wall: FACE, entry: 'jump', exit: 'kick', target: { x: 1 - D - 6, z: 20 }, double: full, dash: full, djTick, dashTick, jitter: j });
  return !!res.firstGround && res.firstGround.x < 1 - D + 1e-6 && Math.abs(res.firstGround.y - top) < 0.1;
}
/** Jump off the face's END (a face `len` long), then a deck after `G` m along, top `rel` relative to the run's feet. */
export function jumpOffLands(G: number, rel: number, full: boolean, len = 8, j?: Jitter, djTick?: number, dashTick?: number): boolean {
  const top = exitHeight('jumpOff', len) + rel;
  const solids = [DECK(), face(len), W(-6, -40, len + G, 6, top, len + G + 30, { material: 'stone' })];
  const r = rig(start(30), { level: level(solids, -30) });
  const res = wallRun(r.sim, r.p, { wall: { from: { x: 1, z: 0 }, to: { x: 1, z: len } }, entry: 'jump', exit: 'jumpOff', target: { x: -1, z: len + G + 8 }, double: full, dash: full, djTick, dashTick, jitter: j });
  return !!res.firstGround && res.firstGround.z > len + G - 1e-6 && Math.abs(res.firstGround.y - top) < 0.1;
}
/** Largest x in [lo, hi] for which ok(x) holds (assumes monotone), to `res`. */
export function bisect(ok: (x: number) => boolean, lo: number, hi: number, res = 0.05): number {
  if (!ok(lo)) return 0;
  while (hi - lo > res) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return Math.round(lo * 100) / 100;
}

/** THE GORGE (the level's required section): an approach deck ending at z 0 (top 0), a runnable face along the whole gap
 *  (z −2 … G + 4), the far deck from z = G (top `rel`), a pit between. Does he cross it — wall run, then (full) the
 *  double jump and dash once the run ends — and stand on the far deck? */
export function gorgeCrosses(G: number, entry: 'sprint' | 'run' | 'jump', full: boolean, rel = 0, j?: Jitter): boolean {
  const solids = [W(-12, -40, -20, 1, 0, 0, { material: 'stone' }), W(1, -40, -2, 1.6, 10, G + 4), W(-12, -40, G, 1, rel, G + 30, { material: 'stone' })];
  // (the approach: 30° to the face, aimed at its point z −0.5 — the deck's edge is 0.5 m further on)
  const r = rig({ x: 1 - 3.5, y: 0, z: -0.5 - 6.06 }, { level: level(solids, -30) });
  const res = wallRun(r.sim, r.p, { wall: { from: { x: 1, z: -2 }, to: { x: 1, z: G + 4 } }, entry, exit: 'jumpOff', target: { x: -1, z: G + 8 }, double: full, dash: full, aimAlong: 1.5, jitter: j });
  return !!res.firstGround && res.firstGround.z >= G - 1e-6 && Math.abs(res.firstGround.y - rel) < 0.1;
}

// ================================================================================================= 3. wall → opposite wall
/** A slot of width `w` (faces x = 1 and x = 1 − w), `h` tall, over a pit; run-kick-run up to `n` exchanges: how many
 *  runs he chained, the feet height of each run's start, the highest feet. */
export function slot(w: number, n = 8, h = 30, kickAfter = 0.3, j?: Jitter) {
  const solids = [DECK(), face(60, h), W(1 - w - 0.6, -40, 4, 1 - w, h, 60)];
  const r = rig(start(30), { level: level(solids, -30) });
  const ys: number[] = [];
  let maxY = r.p.pos.y;
  let side = 0;
  let res = wallRun(r.sim, r.p, { wall: FACE, entry: 'jump', exit: 'toWall', kickAfter, jitter: j });
  if (res.ran) ys.push(res.ended.y);
  maxY = Math.max(maxY, res.ended.y);
  let runs = res.ran ? 1 : 0;
  while (res.onWall && runs < n) {
    runs++;
    side ^= 1;
    ys.push(r.p.pos.y);
    const x = side ? 1 - w : 1;
    const other = side ? 1 : 1 - w;
    void other;
    res = wallRun(r.sim, r.p, { wall: { from: { x, z: r.p.pos.z - 1 }, to: { x, z: 60 } }, entry: 'onWall', exit: 'toWall', kickAfter, jitter: j && { ...j, seed: (j.seed ?? 1) * 31 + runs } });
    maxY = Math.max(maxY, r.p.pos.y);
  }
  return { runs, ys, maxY };
}

// ================================================================================================= 4. shapes
/** An OUTSIDE corner: the face ends at z `len` and turns away (+x); an INSIDE corner: a face across the run at z `len`. */
export function corner(kind: 'outside' | 'inside', len = 6) {
  const solids = kind === 'outside' ? [W(1, -40, 0, 8, 10, len)] : [face(len + 0.6), W(-10, -40, len, 1.6, 10, len + 0.6)];
  const { r, res } = runOn(solids, { entry: 'jump', exit: 'none' });
  return { ranAlong: res.ranAlong, mode: r.p.motor.mode, after: { ...r.p.pos }, grounded: r.p.motor.grounded };
}
/** A 0.3 m ledge (a horizontal sill along the face at feet + `at`) or a pilaster (a 0.5 m-wide rib 0.3 m deep) at z 6. */
export function feature(kind: 'ledge' | 'pilaster', at = 1.0) {
  const extra = kind === 'ledge' ? [W(0.7, -40, 0, 1, at, 40)] : [W(0.7, -40, 6, 1, 10, 6.5)];
  const { res } = runOn([face(), ...extra], { entry: 'jump', exit: 'none' });
  return { ranAlong: res.ranAlong, time: res.runTime };
}
/** A face leaning `deg` off vertical ('out': overhanging toward him, 'in': leaning back), built as `course`-m courses
 *  (axis-aligned boxes: the only shape the motor runs on), the lowest course from below the ground to `course`. */
export function tilted(deg: number, dir: 'in' | 'out', course = 2) {
  const solids: Solid[] = [];
  const s = Math.tan((deg * Math.PI) / 180) * course * (dir === 'out' ? -1 : 1);
  solids.push(W(1, -40, 0, 3.6, course, 40));
  for (let k = 1; k < 12; k++) solids.push(W(1 + k * s, k * course, 0, 3.6 + k * s, (k + 1) * course, 40));
  const { res } = runOn(solids, { entry: 'jump', exit: 'none' });
  return { ranAlong: res.ranAlong, time: res.runTime };
}
/** A curved face of radius `R` ('concave': curving toward him, 'convex': away), built as `seg`-m plan segments
 *  (axis-aligned boxes), straight for the first 3 m. */
export function curved(R: number, kind: 'concave' | 'convex', seg = 2) {
  const solids: Solid[] = [W(1, -40, 0, 4, 10, 3)];
  for (let z = 3; z < 30; z += seg) {
    const c = z + seg / 2 - 3;
    const sag = R - Math.sqrt(Math.max(0, R * R - c * c));
    const x = 1 + (kind === 'concave' ? -sag : sag);
    solids.push(W(x, -40, z, x + 3, 10, z + seg));
  }
  const { res } = runOn(solids, { entry: 'jump', exit: 'none' });
  return { ranAlong: res.ranAlong, time: res.runTime };
}
/** Runnable or not by solid kind: a tag / material / shape on the standard face (or terrain: a heightfield cliff). */
export function runnable(kind: 'plaster' | 'rock' | 'cliff' | 'fort-wall' | 'climbable' | 'trunk' | 'cylinder' | 'post' | 'terrain') {
  if (kind === 'terrain') {
    const r = rig(start(30), { level: level([], 0, (x) => (x >= 1 ? 10 : 0)) });
    return wallRun(r.sim, r.p, { wall: FACE, entry: 'jump', exit: 'none', maxTicks: 200 }).ranAlong > 1;
  }
  const extra: Partial<Solid> =
    kind === 'rock' ? { material: 'stone', tag: 'rock' } :
    kind === 'cliff' ? { material: 'stone', tag: 'cliff' } :
    kind === 'fort-wall' ? { material: 'stone', tag: 'fort-wall' } :
    kind === 'climbable' ? { climbable: true } :
    kind === 'trunk' ? { tag: 'trunk' } :
    kind === 'cylinder' ? { shape: 'cylinder' } : {};
  const solids = kind === 'post' ? [W(1, -40, 2, 2, 10, 3)] : kind === 'cylinder' ? [W(1, -40, 0, 9, 10, 8, extra)] : [face(40, 10, extra)];
  const { res } = runOn(solids, { entry: 'jump', exit: 'none', maxTicks: 200 });
  return res.ranAlong > 1;
}

// THE FOREST's BROOK RUNS INTO THE RIVER IN THE OPEN (the user, of the round tarn: "this should just connect to the wider
// river"; his new valley has no ridge between them). One flowing record from its spring to the river: past (40, 622) it winds and
// widens a little, comes down its last 2.6 m evenly (no fall, no still water: nothing for a seam to show at), and meets the
// river at the river's own level. Its bed and banks are DUG to it inside `patch` — no ground is raised (with
// `fill`: the bed itself, under the water) (the cliff's height is set from the highest place a body walks near its foot: the terrain
// coder's condition) — and no vertex of the
// river's channel moves. What stood on the dug ground goes, listed in the stretch's `replaced`.
// Call after the valley's ground is shaped, before the bridges and the lift.
import type { Level, River } from '../core/contract';
import { riverSample } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { STRETCH_OF } from './stretch';

export const FOREST_BROOK = {
  patch: { x0: 38, x1: 70, z0: 610, z1: 632 },
  /** the line's knots: x, z, width, inside the old brook's banks. The last stretch, from the last knot to the river's centre, is
   *  straight and level: the drawn join needs it to start 3 m before the river's edge and to stay narrower than half the river */
  knots: [
    [40, 622, 3],
    [44.5, 621.6, 3.5],
    [49, 620.7, 4.4],
    [53.5, 621.4, 3.8],
    [58, 620.8, 4.8],
    [62, 621.1, 5.1],
    [66.6, 621, 4.5],
  ] as readonly (readonly [number, number, number])[],
  /** it stands at the river's level from here on: the ground beside it is that low from here */
  levelFrom: 60,
  /** its bed, this far under its surface: dug to it */
  depth: 0.4,
  /** … and FILLED to it, under the water only, where the old bed (and the pit under the old fall) lies deeper: up to 1.8 m on
   *  some seeds, past the 0.8 m a hunter wades, so a hiding place, and the water's edge hung over the ground beside the holes.
   *  The whole brook, from its spring (x −14, its round end 1.5 m further): the terrain coder's yes, 9329f3a8 */
  fill: true as boolean,
  fillFrom: -16,
  /** the bed rises to the waterline over `shelve` m; beyond it the bank rises at most `bank` m per m (27°) */
  shelve: 1.4,
  bank: 0.5,
  /** THE LANDINGS of the plank bridge (`forestBridges.ts`, 'forest-bridge-brook'): inside this box both banks are cut down to one
   *  level, the lowest of the ground at the deck's two ends (never under `over` m above the water), and rise from it by at most
   *  `rise` m per m around it. Cut only, never raised. */
  landing: { x0: 56, x1: 60, z0: 614, z1: 628, ends: [616.5, 625.1], over: 0.3, rise: 0.35 },
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The line through the knots, a point every ≈ 0.8 m: x, z, width, and how far along it (0 … 1). */
export function brookLine(): { x: number; z: number; w: number; at: number }[] {
  const K = FOREST_BROOK.knots;
  const spline = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const out: { x: number; z: number; w: number; at: number }[] = [];
  for (let i = 0; i + 1 < K.length; i++) {
    const [p, a, b, q] = [K[Math.max(0, i - 1)], K[i], K[i + 1], K[Math.min(K.length - 1, i + 2)]];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8);
    for (let k = i ? 1 : 0; k <= n; k++) {
      const v = (j: 0 | 1 | 2) => r3(spline(p[j], a[j], b[j], q[j], k / n));
      out.push({ x: v(0), z: v(1), w: v(2), at: 0 });
    }
  }
  let run = 0;
  for (let i = 1; i < out.length; i++) out[i].at = run += Math.hypot(out[i].x - out[i - 1].x, out[i].z - out[i - 1].z);
  for (const q of out) q.at /= run;
  return out;
}

export interface BrookRecord {
  /** the vertices it shaped, each with the height it had */
  edited: { i: number; was: number }[];
}
export const FOREST_BROOK_OF = new WeakMap<Level, BrookRecord>();

export function openForestBrook(level: Level): void {
  const B = FOREST_BROOK;
  const brook = level.rivers.find((rv) => rv.points.length >= 2 && Math.abs(rv.points[0].x + 14) < 0.5 && Math.abs(rv.points[0].y - 625) < 0.5);
  const [mx, mz] = [75, 621];
  const main = level.rivers.find((rv) => {
    const s = rv !== brook && rv.flow > 0 && Math.max(...rv.widths) > 8 ? riverSample(rv, mx, mz) : null;
    return !!s && s.dist < 1;
  });
  if (!brook || !main || FOREST_BROOK_OF.has(level)) return;
  const river = riverSample(main, mx, mz)!.surfaceY;
  const line = brookLine();
  const i0 = brook.points.findIndex((p) => p.x > B.knots[0][0] - 0.5);
  const y0 = i0 < 0 ? brook.surfaceY[brook.surfaceY.length - 1] : brook.surfaceY[i0];
  // (it comes down fastest at the top and eases to the river's level: no kink where the level stretch begins)
  const flat = line.find((q) => q.x >= B.levelFrom)!.at;
  const y = (at: number) => river + (y0 - river) * Math.max(0, 1 - at / flat) ** 1.2;
  const kept = brook.points.map((p, i) => ({ p, w: brook.widths[i], s: brook.surfaceY[i] })).filter((q) => q.p.x < B.knots[0][0] - 0.5);
  brook.points = [...kept.map((q) => q.p), ...line.map((q) => ({ x: q.x, y: q.z })), { x: mx, y: mz }];
  brook.widths = [...kept.map((q) => q.w), ...line.map((q) => q.w), line[line.length - 1].w];
  brook.surfaceY = [...kept.map((q) => q.s), ...line.map((q) => y(q.at)), river];
  // (its old mouth: the little fall and the reach below it — and the tarn, where it still stands — go)
  level.falls = (level.falls ?? []).filter((f) => !(Math.abs(f.lip.x - 58) < 0.6 && Math.abs(f.lip.z - 621) < 0.6));
  level.rivers = level.rivers.filter((rv) => rv === brook || !rv.points.every((p) => p.x > 38 && p.x < 76 && p.y > 610 && p.y < 632));

  const t = level.terrain;
  const cs = t.cellSize;
  const old = Float64Array.from(t.heights);
  const run: River = { ...brook, points: brook.points.slice(kept.length), widths: brook.widths.slice(kept.length), surfaceY: brook.surfaceY.slice(kept.length) };
  const edited: number[] = [];
  for (let z = B.patch.z0; z <= B.patch.z1; z += cs)
    for (let x = B.patch.x0; x <= B.patch.x1; x += cs) {
      const inRiver = riverSample(main, x, z)!;
      if (inRiver.dist <= inRiver.halfWidth + 0.5) continue;
      const i = Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
      const s = riverSample(run, x, z)!;
      const out = s.dist - s.halfWidth;
      if (x <= B.knots[0][0] && out > 0) continue;
      const h = out <= 0 ? s.surfaceY - Math.max(0.02, B.depth * Math.min(1, -out / B.shelve)) : s.surfaceY + 0.08 + B.bank * out;
      if (h < old[i] - 1e-6 || (B.fill && out < 0 && h > old[i] + 1e-6)) {
        t.heights[i] = h;
        edited.push(i);
      }
    }
  // (upstream of the new line: the old one's bed, filled under its water and nothing else)
  const up: River = { ...brook, points: brook.points.slice(0, kept.length + 1), widths: brook.widths.slice(0, kept.length + 1), surfaceY: brook.surfaceY.slice(0, kept.length + 1) };
  for (let z = B.patch.z0; z <= B.patch.z1; z += cs)
    for (let x = Math.ceil(B.fillFrom / cs) * cs; B.fill && x < B.knots[0][0]; x += cs) {
      const i = Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
      const s = riverSample(up, x, z)!;
      const h = s.surfaceY - Math.max(0.02, B.depth * Math.min(1, (s.halfWidth - s.dist) / B.shelve));
      if (s.dist < s.halfWidth && h > t.heights[i] + 1e-6) (t.heights[i] = h), edited.push(i);
    }
  // (the plank bridge's landings)
  const N = B.landing;
  const dug = new Heightfield(t);
  let level0 = Infinity;
  for (const z of N.ends) for (let x = N.x0 + 0.75; x <= N.x1 - 0.75 + 1e-6; x += 0.25) level0 = Math.min(level0, dug.height(x, z));
  const nx = (N.x0 + N.x1) / 2;
  level0 = Math.max(level0, riverSample(run, nx, line.reduce((b, q) => (Math.abs(q.x - nx) < Math.abs(b.x - nx) ? q : b)).z)!.surfaceY + N.over);
  for (let z = B.patch.z0; z <= B.patch.z1; z += cs)
    for (let x = B.patch.x0; x <= B.patch.x1; x += cs) {
      const inRiver = riverSample(main, x, z)!;
      if (inRiver.dist <= inRiver.halfWidth + 0.5) continue;
      const i = Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
      let h = level0 + N.rise * Math.hypot(Math.max(N.x0 - x, 0, x - N.x1), Math.max(N.z0 - z, 0, z - N.z1));
      // (the bank's first row stays `over` above the water beside it, which stands higher upstream: seed 11)
      const s = riverSample(run, x, z)!;
      if (s.dist > s.halfWidth && s.dist < s.halfWidth + 1) h = Math.max(h, s.surfaceY + N.over);
      if (h < t.heights[i] - 1e-6) (t.heights[i] = h), edited.includes(i) || edited.push(i);
    }
  // (what stood on ground that moved: judged by the ground under it, so a plant on an untouched bank beside the filled bed stays)
  const was = new Heightfield({ ...t, heights: Array.from(old) });
  const now = new Heightfield(t);
  const on = (x: number, z: number) => Math.abs(now.height(x, z) - was.height(x, z)) > 0.02;
  const rec = STRETCH_OF.get(level);
  const replaced = rec ? (rec.replaced ??= []) : [];
  const by = 'the open brook';
  level.solids = level.solids.filter((q) => {
    const natural = q.tag === 'trunk' || (q.material === 'rock' && (q.tag === undefined || q.tag === 'rock'));
    if (!natural || !on((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2)) return true;
    replaced.push({ kind: 'solid', id: q.id, by, removed: true });
    return false;
  });
  level.decor = level.decor.filter((d) => {
    if (!on(d.pos.x, d.pos.z)) return true;
    replaced.push({ kind: 'decor', id: d.id, by, removed: true });
    return false;
  });
  FOREST_BROOK_OF.set(level, { edited: edited.map((i) => ({ i, was: old[i] })) });
}

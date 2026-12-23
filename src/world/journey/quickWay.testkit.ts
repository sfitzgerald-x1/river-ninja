// THE QUICKEST WAY ROUND, on paper: where would a player who knows the map run, if not by the road? (TEST TOOL. The user: "force you
// along the road to face the enemies"; Sol's review of #513: a gap in the slow ground that a hand-drawn route misses.)
//
//   const map = quickMap(new Sim(level), { x0, z0, x1, z1 });
//   const way = quickWay(map, from, to, { blocked: (x, z) => nearTheRoad(x, z) });   // null: no way on foot
//   const road = quickWay(map, from, to, { blocked: (x, z) => !nearTheRoad(x, z) }); // the road by the same ruler
//   expect(way === null || way.secs > road!.secs, wayText(way)).toBe(true);
//
// Compare its times only with its own: it runs at full sprint wherever the ground is clear, water included, and turns at no cost.
// Block the trail only if a way ALONG the trail is allowed to be quick; left open, a slit from one bend to the next is found too.
//
// HOW NARROW A GAP IT FINDS: straight strips of clear ground 0.5 m wide and wider, wherever they lie and at any angle, with the default
// cell of 0.25 m (quickWay.test.ts holds that; a larger `cell` is faster and gives it up). It does not look for narrower ones: it reads
// the middle of each cell, and a narrower strip can fall between two. A pass is no proof against those.
//
// WHAT ELSE IT DOES NOT KNOW: jumps, climbs, wall-runs, ledges and Phase. A way it finds is a CANDIDATE: send the real player along it
// before you call it open.
import { MAX_WALK_SLOPE_DEG, type Level } from '../../core/contract';
import type { Sim } from '../../core/sim';
import { denseDepth } from '../../mechanics/shared/growth';

export type XZ = readonly [number, number];
export interface Bounds { x0: number; z0: number; x1: number; z1: number }

/** m/s: the player's sprint on clear ground, his run at the full depth of dense growth (m), and the way between them */
const SPRINT = 12.5;
const IN_GROWTH = 4.7;
const FULL_DEPTH = 2.5;
/** m of rise per m he runs up without a jump. It is the GROUND's slope that stops him, whichever way he crosses it (physics.ts): a
 *  steep bank is not climbed at a slant either. Going down, any drop */
const RISE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const PROBE = 0.35;
/** m: a solid lower than this over the ground is stepped onto; one that starts higher than `HEAD` is passed under */
const STEP = 0.5;
const HEAD = 1.7;
/** m: kept from a solid's side. A little less than his own radius, so a gap he can just pass is not missed */
const SIDE = 0.3;

export interface QuickMap {
  bounds: Bounds;
  cell: number;
  cols: number;
  rows: number;
  /** m: the ground, or the deck of a bridge */
  height: Float64Array;
  /** 1: a solid stands there */
  solid: Uint8Array;
  /** 1: ground too steep to walk up */
  steep: Uint8Array;
  /** m: how deep in dense growth */
  depth: Float64Array;
}
export interface QuickWay { secs: number; path: XZ[] }

const isDeck = (s: Level['solids'][number]) => /bridge|deck/.test(s.tag ?? '');

/** @param depth in place of the level's own: to show that a slit cut through the growth would be caught */
export function quickMap(sim: Sim, bounds: Bounds, o: { cell?: number; depth?: (x: number, z: number) => number } = {}): QuickMap {
  const cell = o.cell ?? 0.25;
  const cols = Math.ceil((bounds.x1 - bounds.x0) / cell);
  const rows = Math.ceil((bounds.z1 - bounds.z0) / cell);
  const m: QuickMap = { bounds, cell, cols, rows, height: new Float64Array(cols * rows), solid: new Uint8Array(cols * rows), steep: new Uint8Array(cols * rows), depth: new Float64Array(cols * rows) };
  const x = (c: number) => bounds.x0 + (c + 0.5) * cell;
  const z = (r: number) => bounds.z0 + (r + 0.5) * cell;
  const th = (a: number, b: number) => sim.physics.terrainHeight(a, b);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      m.height[i] = th(x(c), z(r));
      if (Math.hypot(th(x(c) + PROBE, z(r)) - th(x(c) - PROBE, z(r)), th(x(c), z(r) + PROBE) - th(x(c), z(r) - PROBE)) / (2 * PROBE) > RISE) m.steep[i] = 1;
    }
  const over = (s: Level['solids'][number], side: number, f: (i: number) => void) => {
    const c1 = Math.min(cols - 1, Math.floor((s.box.max.x + side - bounds.x0) / cell - 0.5));
    const r1 = Math.min(rows - 1, Math.floor((s.box.max.z + side - bounds.z0) / cell - 0.5));
    for (let r = Math.max(0, Math.ceil((s.box.min.z - side - bounds.z0) / cell - 0.5)); r <= r1; r++)
      for (let c = Math.max(0, Math.ceil((s.box.min.x - side - bounds.x0) / cell - 0.5)); c <= c1; c++) f(r * cols + c);
  };
  for (const s of sim.level.solids) if (isDeck(s)) over(s, 0, (i) => { if (s.box.max.y >= m.height[i]) { m.height[i] = s.box.max.y; m.steep[i] = 0; } });
  for (const s of sim.level.solids) if (!isDeck(s)) over(s, SIDE, (i) => { if (s.box.max.y > m.height[i] + STEP && s.box.min.y < m.height[i] + HEAD) m.solid[i] = 1; });
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) m.depth[r * cols + c] = o.depth ? o.depth(x(c), z(r)) : denseDepth(sim, { x: x(c), y: m.height[r * cols + c], z: z(r) });
  return m;
}

/** the cells one step away, and a knight's move away (so a line at any angle is measured within 3 %) */
const STEPS: [number, number][] = [];
for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) if ((r || c) && Math.abs(r) + Math.abs(c) !== 4 && !(Math.abs(r) === 2 && !c) && !(Math.abs(c) === 2 && !r)) STEPS.push([r, c]);

/** the quickest way from `from` to within `reach` m of `to` that never enters `blocked`; null when there is none on foot */
export function quickWay(m: QuickMap, from: XZ, to: XZ, o: { blocked?: (x: number, z: number) => boolean; reach?: number; pace?: number } = {}): QuickWay | null {
  const { cols, rows, cell, bounds: b } = m;
  const reach = o.reach ?? 2.5;
  const px = (i: number) => b.x0 + ((i % cols) + 0.5) * cell;
  const pz = (i: number) => b.z0 + (Math.floor(i / cols) + 0.5) * cell;
  const shut = new Uint8Array(m.solid);
  if (o.blocked) for (let i = 0; i < shut.length; i++) if (!shut[i] && o.blocked(px(i), pz(i))) shut[i] = 1;
  const top = o.pace ?? SPRINT; // m/s on clear ground: his sprint, or a slower pace the test asks for (not under the growth's own 4.7)
  const pace = (i: number) => top + (IN_GROWTH - top) * Math.min(1, m.depth[i] / FULL_DEPTH);
  const best = new Float64Array(cols * rows).fill(Infinity);
  const back = new Int32Array(cols * rows).fill(-1);
  // (a binary heap of [seconds, cell]; an entry that has been bettered since is skipped)
  const heap: [number, number][] = [];
  const push = (e: [number, number]) => {
    let i = heap.push(e) - 1;
    while (i > 0) { const up = (i - 1) >> 1; if (heap[up][0] <= heap[i][0]) break; [heap[up], heap[i]] = [heap[i], heap[up]]; i = up; }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let k = i;
        for (const q of [2 * i + 1, 2 * i + 2]) if (q < heap.length && heap[q][0] < heap[k][0]) k = q;
        if (k === i) break;
        [heap[k], heap[i]] = [heap[i], heap[k]];
        i = k;
      }
    }
    return top;
  };
  const start = Math.floor((from[1] - b.z0) / cell) * cols + Math.floor((from[0] - b.x0) / cell);
  best[start] = 0;
  push([0, start]);
  while (heap.length) {
    const [t, i] = pop();
    if (t > best[i]) continue;
    if (Math.hypot(px(i) - to[0], pz(i) - to[1]) < reach) {
      const path: XZ[] = [];
      for (let k = i; k >= 0; k = back[k]) path.push([px(k), pz(k)]);
      return { secs: t, path: path.reverse() };
    }
    const c = i % cols;
    const r = Math.floor(i / cols);
    for (const [dr, dc] of STEPS) {
      if (c + dc < 0 || c + dc >= cols || r + dr < 0 || r + dr >= rows) continue;
      const k = i + dr * cols + dc;
      if (shut[k]) continue;
      // (a knight's move passes between two cells: neither may be shut, or it would slip through a thin wall)
      if (Math.abs(dr) + Math.abs(dc) === 3 && (shut[i + Math.trunc(dr / 2) * cols + Math.trunc(dc / 2)] || shut[i + Math.sign(dr) * cols + Math.sign(dc)])) continue;
      if (Math.abs(dr) + Math.abs(dc) === 2 && shut[i + dr * cols] && shut[i + dc]) continue;
      const d = Math.hypot(dr, dc) * cell;
      const up = m.height[k] - m.height[i];
      if (up > RISE * d || (up > 0.02 && m.steep[k])) continue;
      const next = t + (2 * d) / (pace(i) + pace(k));
      if (next < best[k]) { best[k] = next; back[k] = i; push([next, k]); }
    }
  }
  return null;
}

/** for a test's message: its seconds and a point about every `every` m */
export function wayText(w: QuickWay | null, every = 12): string {
  if (!w) return 'no way on foot';
  const out: string[] = [];
  let since = Infinity;
  w.path.forEach((p, i) => {
    if (i) since += Math.hypot(p[0] - w.path[i - 1][0], p[1] - w.path[i - 1][1]);
    if (since >= every || i === w.path.length - 1) { out.push(`(${p[0].toFixed(0)}, ${p[1].toFixed(0)})`); since = 0; }
  });
  return `${w.secs.toFixed(1)} s by ${out.join(' ')}`;
}

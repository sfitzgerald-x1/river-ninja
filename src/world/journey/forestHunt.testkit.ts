// THE HUNTERS' FOREST's MEASURES (the design's, `hex3.py`): the floor grid, each pace's notice masks, the least-noticed
// crossing (a Dijkstra over 1 m floor cells: its length + 1000 × the hunters newly in notice per cell). For the forest's test
// and for the hunt's rows (the boss coder).
import { expect } from 'vitest';
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { PhysicsWorld } from '../../core/physics';
import { FOREST_HUNT, huntReach } from './forestHunt';

export const RAD = { walk: [9, 12], sprint: [14, 16], sneak: [3, 3] } as const;

export interface Grid {
  x0: number;
  z0: number;
  C: number;
  R: number;
  floor: Uint8Array;
  h: Float64Array;
  onTrail: Uint8Array;
  glade: Uint8Array;
}
export function grid(L: Level): Grid {
  const hunt = L.hunts!.find((q) => q.id === FOREST_HUNT.id)!;
  const hf = new Heightfield(L.terrain);
  const xs = hunt.bounds.map((p) => p.x);
  const zs = hunt.bounds.map((p) => p.z);
  const x0 = Math.floor(Math.min(...xs));
  const z0 = Math.floor(Math.min(...zs));
  const C = Math.ceil(Math.max(...xs)) - x0;
  const R = Math.ceil(Math.max(...zs)) - z0;
  const floor = new Uint8Array(C * R);
  const h = new Float64Array(C * R);
  const onTrail = new Uint8Array(C * R);
  const glade = new Uint8Array(C * R);
  // (the floor: the walker's — every cell a body stands on or wades between the open edges, the strip along the walls' feet
  // counted (the lead's ruling); the hunt's bounds run past it into rock and deep water, which no measure counts)
  const reach = huntReach(L);
  const trails = (L.paths ?? []).filter((p) => hunt.trails.includes(p.id));
  const half = hunt.trailHalf ?? 2.5;
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const x = x0 + c + 0.5;
      const z = z0 + r + 0.5;
      const k = r * C + c;
      h[k] = hf.height(x, z);
      floor[k] = reach.has(x, z) ? 1 : 0;
      if (!floor[k]) continue;
      if ((hunt.glades ?? []).some((g) => Math.hypot(g.pos.x - x, g.pos.z - z) <= g.radius)) glade[k] = 1;
      let on = (hunt.clearings ?? []).some((q) => Math.hypot(q.pos.x - x, q.pos.z - z) <= q.radius) || !!glade[k];
      for (const p of trails) {
        if (on) break;
        for (let i = 0; i + 1 < p.points.length && !on; i++) {
          const a = p.points[i];
          const b = p.points[i + 1];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
          if (Math.hypot(x - a.x - t * dx, z - a.z - t * dz) <= half) on = true;
        }
      }
      onTrail[k] = on ? 1 : 0;
    }
  return { x0, z0, C, R, floor, h, onTrail, glade };
}
/** per cell, the hunters in notice of a player there at this pace (a bitmask over the hunters' order) */
/** `margin`: metres added to the notice radius (a route the real player follows needs clearance: the boss coder's sneak row) */
export function masks(G: Grid, posts: { x: number; z: number; yaw?: number }[], pace: 'walk' | 'sprint' | 'sneak', margin = 0): bigint[] {
  const [on0, off0] = RAD[pace];
  const on = on0 + margin;
  const off = off0 + margin;
  const out: bigint[] = new Array(G.C * G.R).fill(0n);
  for (let r = 0; r < G.R; r++)
    for (let c = 0; c < G.C; c++) {
      const k = r * G.C + c;
      if (!G.floor[k] || G.glade[k]) continue;
      const x = G.x0 + c + 0.5;
      const z = G.z0 + r + 0.5;
      const rad = G.onTrail[k] ? on : off;
      let m = 0n;
      posts.forEach((p, i) => {
        if (Math.hypot(p.x - x, p.z - z) > rad) return;
        // (a sneak is heard only from the hunter's FRONT half: its post's yaw ± 90° — the contract's NOTICE)
        if (pace === 'sneak' && p.yaw !== undefined && Math.sin(p.yaw) * (x - p.x) + Math.cos(p.yaw) * (z - p.z) < 0) return;
        m |= 1n << BigInt(i);
      });
      out[k] = m;
    }
  return out;
}
export const pop = (m: bigint) => {
  let n = 0;
  while (m) {
    m &= m - 1n;
    n++;
  }
  return n;
};
/** where a crossing of the maze ends: before the climb's opening, on the hunt's edge */
export const CROSSED = { x: 102, z: 645 } as const;
/** the least-noticed crossing from (sx, sz) to `to`: its points, length, woken in the first 45 m and in all */
export function leastNoticed(G: Grid, M: bigint[], sx: number, sz: number, to: { x: number; z: number } = CROSSED): { len: number; first45: number; woken: number; points: { x: number; z: number }[] } {
  const N = G.C * G.R;
  const D = new Float64Array(N).fill(Infinity);
  const P = new Int32Array(N).fill(-1);
  const src = Math.floor(sz - G.z0) * G.C + Math.floor(sx - G.x0);
  D[src] = 0;
  // a binary heap of [dist, cell]
  const heap: [number, number][] = [[0, src]];
  const push = (e: [number, number]) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const popH = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const NB: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  let goal = -1;
  while (heap.length) {
    const [d, u] = popH();
    if (d > D[u]) continue;
    const r = Math.floor(u / G.C);
    const c = u % G.C;
    if (Math.hypot(G.x0 + c + 0.5 - to.x, G.z0 + r + 0.5 - to.z) < 2) {
      goal = u;
      break;
    }
    for (const [dc, dr, w] of NB) {
      const a = r + dr;
      const b = c + dc;
      if (a < 0 || b < 0 || a >= G.R || b >= G.C) continue;
      const v = a * G.C + b;
      if (!G.floor[v] || Math.abs(G.h[v] - G.h[u]) > 1.0) continue;
      if (dc && dr && !(G.floor[r * G.C + b] && G.floor[a * G.C + c])) continue;
      const nd = d + w + 1000 * pop(M[v] & ~M[u]);
      if (nd < D[v]) {
        D[v] = nd;
        P[v] = u;
        push([nd, v]);
      }
    }
  }
  expect(goal, 'a crossing reaches the climb').toBeGreaterThanOrEqual(0);
  const path: number[] = [];
  for (let u = goal; u >= 0; u = P[u]) path.push(u);
  path.reverse();
  let len = 0;
  let seen = 0n;
  let first45 = 0;
  for (let i = 0; i < path.length; i++) {
    if (i) {
      const a = path[i - 1];
      const b = path[i];
      len += Math.hypot((a % G.C) - (b % G.C), Math.floor(a / G.C) - Math.floor(b / G.C));
    }
    seen |= M[path[i]];
    if (len <= 45) first45 = pop(seen);
  }
  return { len, first45, woken: pop(seen), points: path.map((u) => ({ x: G.x0 + (u % G.C) + 0.5, z: G.z0 + Math.floor(u / G.C) + 0.5 })) };
}
/** WHO ELSE WATCHES THE MAZE (the lead: "a walk that meets a camp and a blue is not quiet"): the camps, blues and ronin below the
 *  cliff, one group each, where they are to stand and look. PLANNED: they come with their own commit; from then on the level says it. */
export const WATCHERS: readonly { name: string; eyes: readonly { x: number; z: number; to: readonly [number, number]; range: number }[] }[] = [
  { name: 'camp 1', eyes: [{ x: -24, z: 598, to: [-25, 584], range: 16 }, { x: -18, z: 594, to: [-14, 609], range: 16 }] },
  { name: 'camp 2', eyes: [{ x: 28, z: 640.5, to: [9, 641], range: 16 }, { x: 25, z: 643.5, to: [25, 630], range: 16 }, { x: 28, z: 636.5, to: [42, 641], range: 16 }] },
  { name: 'camp 3', eyes: [{ x: 95, z: 612.5, to: [90, 628], range: 14 }] },
  { name: 'blue 1', eyes: [{ x: -8, z: 577, to: [10, 576], range: 14 }] },
  { name: 'blue 2', eyes: [{ x: 66, z: 630, to: [56, 642], range: 14 }] },
  { name: 'the ronin at the side trail', eyes: [{ x: 7, z: 593.3, to: [18, 588], range: 14 }] },
  { name: 'the ronin before shrine 2', eyes: [{ x: 0.5, z: 622, to: [1, 613], range: 14 }] },
  { name: 'the ronin past the glade', eyes: [{ x: -37.8, z: 633.7, to: [-50, 621], range: 14 }] },
];
/** Per cell, the watchers (one bit each, in their order) who SEE him there (the shared perception's rules: the range, 50° to each
 *  side of where they look, a clear line; within 6 m in the thick growth) or hear him (3 m at a walk, 10 m at a sprint). */
export function watched(L: Level, G: Grid, pace: 'walk' | 'sprint' | 'sneak'): bigint[] {
  const phys = new PhysicsWorld(L);
  const out: bigint[] = new Array(G.C * G.R).fill(0n);
  const ear = { walk: 3, sprint: 10, sneak: 0 }[pace];
  WATCHERS.forEach(({ eyes }, bit) => {
    for (const e of eyes) {
      const eye = { x: e.x, y: phys.terrainHeight(e.x, e.z) + 1.6, z: e.z };
      const n = Math.hypot(e.to[0] - e.x, e.to[1] - e.z);
      const [fx, fz] = [(e.to[0] - e.x) / n, (e.to[1] - e.z) / n];
      for (let r = 0; r < G.R; r++)
        for (let c = 0; c < G.C; c++) {
          const k = r * G.C + c;
          if (!G.floor[k]) continue;
          const [dx, dz] = [G.x0 + c + 0.5 - e.x, G.z0 + r + 0.5 - e.z];
          const d = Math.hypot(dx, dz);
          if (d > e.range) continue;
          let on = d <= ear;
          if (!on && d <= (G.onTrail[k] ? e.range : 6) && (d < 0.3 || (dx * fx + dz * fz) / d >= Math.cos((50 * Math.PI) / 180)))
            on = [1.6, 0.9, 0.35].some((h) => phys.lineOfSight(eye, { x: e.x + dx, y: G.h[k] + h, z: e.z + dz }));
          if (on) out[k] |= 1n << BigInt(bit);
        }
    }
  });
  return out;
}
/** two sets of masks as one: the second's bits after the first's `n` */
export const both = (a: bigint[], b: bigint[], n: number): bigint[] => a.map((m, k) => m | (b[k] << BigInt(n)));
/** who noticed him along a route: how many of the first `n` bits (the hunters), and which watchers */
export function noticedOn(G: Grid, M: bigint[], points: readonly { x: number; z: number }[], n: number): { hunters: number; watchers: string[] } {
  let all = 0n;
  for (const q of points) all |= M[Math.floor(q.z - G.z0) * G.C + Math.floor(q.x - G.x0)];
  return { hunters: pop(all & ((1n << BigInt(n)) - 1n)), watchers: WATCHERS.filter((_, i) => all & (1n << BigInt(n + i))).map((w) => w.name) };
}

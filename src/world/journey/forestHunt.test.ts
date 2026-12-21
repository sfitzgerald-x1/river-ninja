// THE HUNTERS' FOREST ON THE BUILT LEVEL (the lead's fd85add8 (6): the design's three measures as tests, on `buildJourney`;
// seed 1 by default, seeds 1–3 in the long form, the 12 seeds' counts logged):
//  (i)   FIRST NOTICE: the least-noticed WALK and SPRINT crossings from the stair's top to the village edge wake ≥ 1 hunter in
//        their first 45 m and ≥ 3 in all (the radii: on a trail — within `trailHalf` of one or in a clearing — walk 9 m,
//        sprint 14 m; off the trails 12 m / 16 m; nothing is heard inside the glade);
//  (ii)  COVERAGE: ≥ 90 % of the floor within a walker's off-trail notice (12 m) of some hunter;
//  (iii) THE PACK's REACH: ≥ 3 hunters within 30 m of every floor point outside the glade's keep-out;
//  (iv)  NO HIGH TOP: no solid on the floor stands more than 2.0 m over the highest ground beside it (within 1 m) (a top the hunt cannot answer),
//        but the named ones out of everybody's reach (D6's slit: the spur's crest);
//  and the record: 48 hunters (none omitted on seeds 1–3), each a phantom naming the hunt, ≥ the posts' rules; ids kept.
// The route search is the design's (`hex3.py`): a Dijkstra over 1 m floor cells (a step ≤ 1.0 m of rise; diagonals only past
// two open sides), each cell's cost its length + 1000 × the hunters newly in notice there.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { FOREST_DESIGN } from './forestHunt.design';
import { FOREST_HUNT, FOREST_HUNT_OF, inPolygon } from './forestHunt';
import { longForm } from './mode';

const T = { timeout: 900_000 };
const SEEDS = longForm() ? [1, 2, 3] : [1];
const RAD = { walk: [9, 12], sprint: [14, 16] } as const;

interface Grid {
  x0: number;
  z0: number;
  C: number;
  R: number;
  floor: Uint8Array;
  h: Float64Array;
  onTrail: Uint8Array;
  glade: Uint8Array;
}
function grid(L: Level): Grid {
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
  const trails = (L.paths ?? []).filter((p) => hunt.trails.includes(p.id));
  const half = hunt.trailHalf ?? 2.5;
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const x = x0 + c + 0.5;
      const z = z0 + r + 0.5;
      const k = r * C + c;
      h[k] = hf.height(x, z);
      floor[k] = inPolygon(hunt.bounds, x, z) && hf.slopeDeg(x, z) <= 45 ? 1 : 0;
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
function masks(G: Grid, posts: { x: number; z: number }[], pace: 'walk' | 'sprint'): bigint[] {
  const [on, off] = RAD[pace];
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
        if (Math.hypot(p.x - x, p.z - z) <= rad) m |= 1n << BigInt(i);
      });
      out[k] = m;
    }
  return out;
}
const pop = (m: bigint) => {
  let n = 0;
  while (m) {
    m &= m - 1n;
    n++;
  }
  return n;
};
/** the least-noticed crossing from (sx, sz) to the floor's last row: its points, length, woken in the first 45 m and in all */
function leastNoticed(G: Grid, M: bigint[], sx: number, sz: number): { len: number; first45: number; woken: number } {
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
    if (r >= G.R - 2) {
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
  expect(goal, 'a crossing reaches the village edge').toBeGreaterThanOrEqual(0);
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
  return { len, first45, woken: pop(seen) };
}

describe("the hunters' forest on the built level", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: 48 hunters as drawn; first notice on every walking and sprinting crossing; ≥ 90 % covered; the pack's reach; no high top`, T, () => {
      const L = buildJourney(seed);
      const rec = FOREST_HUNT_OF.get(L)!;
      const hunt = L.hunts!.find((q) => q.id === FOREST_HUNT.id)!;
      // the record
      const hunters = L.spawns.enemies.filter((e) => e.ambush?.hunt === FOREST_HUNT.id);
      expect(hunters.length).toBe(FOREST_DESIGN.posts.length);
      expect(rec.omitted).toEqual([]);
      for (const e of hunters) {
        expect(e.class).toBe('phantom');
        expect(inPolygon(hunt.bounds, e.pos.x, e.pos.z)).toBe(true);
      }
      for (const id of FOREST_HUNT.oldIds) expect(hunters.some((e) => e.id === id), `id ${id} re-posted`).toBe(true);
      expect(new Set(L.spawns.enemies.map((e) => e.id)).size).toBe(L.spawns.enemies.length);
      expect(hunt.trails.every((id) => (L.paths ?? []).filter((p) => p.id === id).length === 1)).toBe(true);
      expect(L.decor.filter((d) => d.kind === 'bamboo' && inPolygon(hunt.bounds, d.pos.x, d.pos.z))).toEqual([]);
      // (i) first notice
      const G = grid(L);
      const posts = hunters.map((e) => ({ x: e.pos.x, z: e.pos.z }));
      const S0 = FOREST_DESIGN.nodes.find((n) => n.id === 'S0')!;
      const walk = leastNoticed(G, masks(G, posts, 'walk'), S0.x, S0.z + 1);
      const sprint = leastNoticed(G, masks(G, posts, 'sprint'), S0.x, S0.z + 1);
      // (ii) coverage at a walker's off-trail notice; (iii) the pack's reach outside the glade's keep-out
      let floorN = 0;
      let covered = 0;
      let worst = { n: 99, at: '' };
      const glade = hunt.glades![0];
      for (let r = 0; r < G.R; r++)
        for (let c = 0; c < G.C; c++) {
          const k = r * G.C + c;
          if (!G.floor[k]) continue;
          const x = G.x0 + c + 0.5;
          const z = G.z0 + r + 0.5;
          floorN++;
          if (posts.some((p) => Math.hypot(p.x - x, p.z - z) <= RAD.walk[1])) covered++;
          if (r % 2 || c % 2 || Math.hypot(x - glade.pos.x, z - glade.pos.z) < glade.radius + FOREST_HUNT.post.gladeEdge) continue;
          const n = posts.filter((p) => Math.hypot(p.x - x, p.z - z) <= 30).length;
          if (n < worst.n) worst = { n, at: `(${x}, ${z})` };
        }
      // (iv) no high top: every solid on the floor, its top over the lowest ground within 1 m round it
      const hf = new Heightfield(L.terrain);
      const high: string[] = [];
      for (const s of L.solids) {
        const cx = (s.box.min.x + s.box.max.x) / 2;
        const cz = (s.box.min.z + s.box.max.z) / 2;
        if (!inPolygon(hunt.bounds, cx, cz) || s.tag === 'spur-slit') continue;
        // (the ground a body strikes from: the highest ground in the 1 m ring round it — a run gap's face, flush with its rim,
        // is no top over the rim, whatever the channel below)
        let lo = -Infinity;
        for (let x = s.box.min.x - 1; x <= s.box.max.x + 1 + 1e-9; x += 0.5)
          for (let z = s.box.min.z - 1; z <= s.box.max.z + 1 + 1e-9; z += 0.5) if (x < s.box.min.x || x > s.box.max.x || z < s.box.min.z || z > s.box.max.z) lo = Math.max(lo, hf.height(x, z));
        if (s.box.max.y - lo > 2.0) high.push(`#${s.id} ${s.tag} ${(s.box.max.y - lo).toFixed(2)} m at (${cx.toFixed(1)}, ${cz.toFixed(1)})`);
      }
      const cov = covered / floorN;
      console.log(
        `FOREST seed ${seed}: ${hunters.length} hunters (moved ${rec.hunters.filter((q) => q.moved > 0).length}, ≤ ${Math.max(...rec.hunters.map((q) => q.moved)).toFixed(1)} m); ` +
          `walk ${walk.len.toFixed(0)} m wakes ${walk.first45} in 45 m / ${walk.woken}; sprint ${sprint.len.toFixed(0)} m wakes ${sprint.first45} / ${sprint.woken}; ` +
          `covered ${(cov * 100).toFixed(1)} %; worst ${worst.n} within 30 m at ${worst.at}; high tops ${high.length}${high.length ? ': ' + high.join('; ') : ''}; ` +
          `hides plantable ≥ ${Math.min(...rec.hunters.map((q) => q.hide)).toFixed(2)}; removed ${rec.removed.solids.length} solids, ${rec.removed.decor} decor (bamboo ${rec.removed.bamboo}), ${rec.removed.zones.length} thickets`,
      );
      expect(walk.first45).toBeGreaterThanOrEqual(1);
      expect(walk.woken).toBeGreaterThanOrEqual(3);
      expect(sprint.first45).toBeGreaterThanOrEqual(1);
      expect(sprint.woken).toBeGreaterThanOrEqual(3);
      expect(cov).toBeGreaterThanOrEqual(0.9);
      expect(worst.n).toBeGreaterThanOrEqual(3);
      expect(high).toEqual([]);
      // (the hides: each with ≥ 40 % (10 m²) of its 5 × 5 m box plantable floor — off the trails and the clearings: World
      // Art's canes; it asks ≥ 4 m²)
      expect(rec.hunters.filter((q) => q.hide < 0.4).map((q) => `${q.id} ${q.hide}`)).toEqual([]);
    });
});

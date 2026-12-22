// The sakura maze's ground (sakuraGround.ts): off, the level is what it was; on, only its own cells change, no id moves, and what
// must not move does not (the stream's bed, the berserker's court, the blue heavy's yard, the King's fort); and by the Mechanics
// Lead's rule (a 40 m leap, an 8.5 m climb, footholds counted generously: any ground under 50°, water at its surface, the top
// of every solid) nobody gets onto a crest, past either stone gate, or onto the next shelf, with the gates shut.
//   HILL_SEEDS=1,2,… picks the seeds (default 1; the long form: all 12). HILL_BASE=<dir> also compares each level, switch off,
//   with <dir>/full<seed>.json, a level saved on main.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { insideOutline, lineD, SAKURA_GROUND, SAKURA_GROUND_LAST, SAKURA_GROUND_ON } from './sakuraGround';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.HILL_SEEDS ? env.HILL_SEEDS.split(',').map(Number) : longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const build = (on: boolean, seed: number): Level => {
  SAKURA_GROUND_ON.on = on;
  return buildJourney(seed);
};
afterEach(() => void (SAKURA_GROUND_ON.on = false));
/** a level saved on main (its JSON), or null */
const saved = async (seed: number): Promise<string | null> => {
  if (!env.HILL_BASE) return null;
  const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(p: string, e: string): string };
  return fs.readFileSync(`${env.HILL_BASE}/full${seed}.json`, 'utf8');
};

/** Every place he gets to from `start` (the trail south of the ford), both stone gates shut. */
function reached(level: Level, up: number, reach = 40, start: [number, number] = [58, -250]): { x: number; z: number; y: number }[] {
  const t = level.terrain;
  const cs = t.cellSize;
  const X0 = t.originX;
  const Z0 = -280;
  const C = Math.min(t.cols, Math.round((140 - X0) / cs));
  const R = Math.round((-50 - Z0) / cs);
  const r0 = Math.round((Z0 - t.originZ) / cs);
  const T = (r: number, c: number) => t.heights[(r + r0) * t.cols + Math.max(0, Math.min(t.cols - 1, c))];
  const h = new Float64Array(R * C);
  const st = new Uint8Array(R * C);
  const flat = Math.tan((50 * Math.PI) / 180);
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const k = r * C + c;
      const y = T(r, c);
      h[k] = y;
      if (Math.hypot((T(r, c + 1) - T(r, c - 1)) / 2, (T(r + 1, c) - T(r - 1, c)) / 2) / cs < flat) st[k] = 1;
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (Math.hypot(T(r + a, c) - y, T(r, c + b) - y) / cs < flat) st[k] = 1;
    }
  for (const rv of level.rivers)
    for (let i = 1; i < rv.points.length; i++) {
      const [a, b] = [rv.points[i - 1], rv.points[i]];
      const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const m = Math.max(rv.widths[i - 1], rv.widths[i]) / 2;
      for (let r = Math.max(0, Math.ceil((Math.min(a.y, b.y) - m - Z0) / cs)); r < R && Z0 + r * cs <= Math.max(a.y, b.y) + m; r++)
        for (let c = Math.max(0, Math.ceil((Math.min(a.x, b.x) - m - X0) / cs)); c < C && X0 + c * cs <= Math.max(a.x, b.x) + m; c++) {
          const x = X0 + c * cs;
          const z = Z0 + r * cs;
          const u = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.y) * (b.y - a.y)) / l2));
          const y = rv.surfaceY[i - 1] + (rv.surfaceY[i] - rv.surfaceY[i - 1]) * u;
          const k = r * C + c;
          if (Math.hypot(x - a.x - u * (b.x - a.x), z - a.y - u * (b.y - a.y)) <= (rv.widths[i - 1] + (rv.widths[i] - rv.widths[i - 1]) * u) / 2 && h[k] < y) (h[k] = y), (st[k] = 1);
        }
    }
  const g = Float64Array.from(h);
  for (const { box: b, slideTop } of level.solids) {
    if (slideTop) continue;
    for (let r = Math.max(0, Math.ceil((b.min.z - 1 - Z0) / cs)); r < R && Z0 + r * cs <= b.max.z + 1; r++)
      for (let c = Math.max(0, Math.ceil((b.min.x - 1 - X0) / cs)); c < C && X0 + c * cs <= b.max.x + 1; c++) {
        const k = r * C + c;
        if (g[k] < b.max.y && g[k] > b.min.y - 1.5) (h[k] = Math.max(h[k], b.max.y)), (st[k] = 1);
      }
  }
  // the King's side is past the toll gate: no part of the question (he may get there by the bridge, once it opens)
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (X0 + c * cs < 19 && Z0 + r * cs > -166 && Z0 + r * cs < -104) st[r * C + c] = 0;
  // the two gates, shut, as boxes up to the crests: a leap passes one only from higher than a climb under its top
  const G = Object.values(SAKURA_GROUND.gates);
  const top = SAKURA_GROUND.ridges[0].crest;
  const hits = (ax: number, az: number, bx: number, bz: number) =>
    G.some((g) => {
      let [lo, hi] = [0, 1];
      for (const [p, q, m, M] of [[ax, bx - ax, g.x0, g.x1], [az, bz - az, g.z0, g.z1]] as const) {
        if (Math.abs(q) < 1e-9) {
          if (p < m || p > M) return false;
          continue;
        }
        const [u, v] = [(m - p) / q, (M - p) / q];
        lo = Math.max(lo, Math.min(u, v));
        hi = Math.min(hi, Math.max(u, v));
      }
      return lo <= hi;
    });
  const n = Math.floor(reach / cs);
  const off: [number, number][] = [];
  for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if ((a || b) && Math.hypot(a, b) * cs <= reach) off.push([a, b]);
  off.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
  const seen = new Uint8Array(R * C);
  const s = Math.round((start[1] - Z0) / cs) * C + Math.round((start[0] - X0) / cs);
  seen[s] = 1;
  const queue = [s];
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q];
    const c = k % C;
    const r = (k - c) / C;
    for (const [a, b] of off) {
      const rr = r + a;
      const cc = c + b;
      if (rr < 0 || cc < 0 || rr >= R || cc >= C) continue;
      const K = rr * C + cc;
      if (seen[K] || !st[K] || h[K] > h[k] + up) continue;
      const N = Math.max(Math.abs(a), Math.abs(b));
      let clear = true;
      for (let i = 1; i < N && clear; i++) if (h[(r + Math.round((a * i) / N)) * C + c + Math.round((b * i) / N)] > h[k] + up) clear = false;
      if (clear && h[k] + up <= top && hits(X0 + c * cs, Z0 + r * cs, X0 + cc * cs, Z0 + rr * cs)) clear = false;
      if (clear) (seen[K] = 1), queue.push(K);
    }
  }
  return queue.map((k) => ({ x: X0 + (k % C) * cs, z: Z0 + Math.floor(k / C) * cs, y: h[k] }));
}

describe("the sakura maze's ground", () => {
  it('is off by default', () => expect(SAKURA_GROUND_ON.on).toBe(false));

  for (const seed of SEEDS)
    it(`seed ${seed}: off, the level as it was; on, only its own cells; nobody over the ridges`, async () => {
      const S = SAKURA_GROUND;
      const off = build(false, seed);
      const main = await saved(seed);
      const offJson = JSON.stringify(off);
      if (main !== null) expect(offJson === main, 'switch off: the level saved on main').toBe(true);
      const on = build(true, seed);
      const cleared = SAKURA_GROUND_LAST.cleared!;
      const cells = SAKURA_GROUND_LAST.cells;
      const kept = SAKURA_GROUND_LAST.kept;
      // (a trunk beside a face would be a way up: World Terrain)
      expect(kept, 'the solid kept at the cliff for its id').not.toBe('trunk');
      expect(JSON.stringify(build(false, seed)) === offJson, 'off again after on').toBe(true);

      const t = off.terrain;
      const at = (l: Level, x: number, z: number) => l.terrain.heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)];
      const B = S.bounds;
      for (let i = 0; i < t.heights.length; i++) {
        if (t.heights[i] === on.terrain.heights[i]) continue;
        const x = t.originX + (i % t.cols) * t.cellSize;
        const z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
        expect(x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1, `(${x}, ${z})`).toBe(true);
      }
      // what must not move: the stream's bed, the court before the bridge, the blue heavy's yard, the King's fort
      for (const rv of off.rivers) for (const p of rv.points) if (p.y > -262 && p.y < -104) expect(at(on, p.x, p.y), `stream (${p.x}, ${p.y})`).toBe(at(off, p.x, p.y));
      for (let x = 36; x <= 50; x += 2) for (let z = -150; z <= -138; z += 2) expect(at(on, x, z), `court (${x}, ${z})`).toBe(at(off, x, z));
      for (let x = 38; x <= 52; x += 2) for (let z = -180; z <= -168; z += 2) if (Math.hypot(x - S.heavy.x, z - S.heavy.z) < S.heavy.r) expect(at(on, x, z), `yard (${x}, ${z})`).toBe(at(off, x, z));
      const fort = off.forts.find((f) => f.id === 1)!.bounds;
      for (let x = Math.ceil(fort.min.x / 2) * 2; x <= fort.max.x; x += 2) for (let z = Math.ceil(fort.min.z / 2) * 2; z <= fort.max.z; z += 2) expect(at(on, x, z), `fort (${x}, ${z})`).toBe(at(off, x, z));
      for (const k of ['rivers', 'falls', 'spawns', 'paths', 'checkpoints', 'forts', 'sections', 'pickups'] as const) expect(JSON.stringify(on[k]), k).toBe(JSON.stringify(off[k]));

      // no id moves; only trees and rocks standing on the edited cells are gone
      const was = new Map(off.solids.map((s) => [s.id, s]));
      const now = new Set(on.solids.map((s) => s.id));
      for (const s of on.solids) expect({ id: s.id, tag: s.tag }).toEqual({ id: was.get(s.id)?.id, tag: was.get(s.id)?.tag });
      expect(off.solids.filter((s) => !now.has(s.id)).map((s) => s.id).sort()).toEqual(cleared.solids.map((s) => s.id).sort());
      expect(cleared.structures).toEqual([]);
      for (const m of (on.routes ?? []).flatMap((q) => q.moves) as { solidId?: number }[]) if (m.solidId !== undefined) expect(now.has(m.solidId), `a route's solid #${m.solidId}`).toBe(true);

      // the pocket's floor is level; every raised vertex of rock stands at its crest or over it
      let low = Infinity;
      for (let x: number = B.x0; x <= B.x1; x += 2)
        for (let z: number = B.z0; z <= B.z1; z += 2) {
          const [a, b] = [at(off, x, z), at(on, x, z)];
          if (insideOutline(x, z, S.cut.outline) && b < 15) expect(b, `floor (${x}, ${z})`).toBeLessThan(S.cut.floor + 0.05); // (differences under 5 cm are left alone)
          const F = S.fill.rect; // (the filled gully is floor, not rock)
          if (b > a + 2 && !(b <= S.fill.y && x >= F.x0 && x <= F.x1 && z >= F.z0 && z <= F.z1)) low = Math.min(low, b);
        }
      expect(low).toBeGreaterThanOrEqual(S.ridges[0].crest);

      const q = reached(on, 8.5);
      const rock = (p: { x: number; z: number; y: number }) => p.y > 15 && at(on, p.x, p.z) > at(off, p.x, p.z) + 2;
      expect(q.filter(rock)).toEqual([]);
      expect(q.filter((p) => p.x > 22 && p.x < 31 && p.z > -166 && p.z < -128), 'past the gates').toEqual([]);
      expect(q.filter((p) => p.z > -64 && p.x > 20 && p.x < 74 && p.y > 19), 'the next shelf').toEqual([]);
      const margins = S.ridges.map((r) => r.crest - Math.max(...q.filter((p) => lineD(p.x, p.z, r.line) <= 43).map((p) => p.y)));
      console.log(`seed ${seed}: cells ${cells}, trees and rocks removed ${cleared.solids.length}, kept for its id: ${kept ?? 'none'}, crest margins ${margins.map((m) => m.toFixed(1)).join(' ')}; compared with main: ${main !== null}`);
      for (const m of margins) expect(m).toBeGreaterThanOrEqual(9.5);
    }, 600_000);
});

// The sakura maze's ground (sakuraGround.ts): off, the level is what it was; on, only its own cells change, no id moves, and what
// must not move does not (the stream's bed, the berserker's court, the blue heavy's yard, the King's fort); and by the Mechanics
// Lead's rule (a 40 m leap, an 8.5 m climb, footholds counted generously: any ground under 50°, water at its surface, the top
// of every solid) nobody gets from the maze onto a crest, past either stone gate, or onto the next shelf, with the gates shut; and
// NOWHERE ON A RIDGE CAN HE STAND, whichever side he comes from (every 6 cm, the motor's own rule, off the slide-off stones).
// Whether a body that touches a stone can go on from it is the Movement Audit's to measure, not this test's.
//   HILL_SEEDS=1,2,… picks the seeds (default 1; the long form: all 12). HILL_BASE=<dir> also compares each level, switch off,
//   with <dir>/full<seed>.json, a level saved on main.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import type { Box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { crestOf, insideOutline, lineD, sakuraCrestStones, SAKURA_GROUND, SAKURA_GROUND_LAST, SAKURA_GROUND_ON, standsOn } from './sakuraGround';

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
function reached(level: Level, up: number, stones: Box3[], noStand: (x: number, z: number) => boolean, reach = 40, start: [number, number] = [58, -250]): { x: number; z: number; y: number }[] {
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
  // on the ridges the fine search has decided (nowhere), and what a hop must clear there is the ground or the stone, every half metre
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (noStand(X0 + c * cs, Z0 + r * cs)) st[r * C + c] = 0;
  const hf = new Heightfield(t);
  const B = { x0: -4, z0: -192, c: 181, r: 241 };
  const bar = new Float32Array(B.c * B.r);
  for (let j = 0; j < B.r; j++) for (let i = 0; i < B.c; i++) bar[j * B.c + i] = hf.height(B.x0 + i / 2, B.z0 + j / 2);
  for (const b of stones) for (let i = Math.ceil((b.min.x - B.x0) * 2); i <= (b.max.x - B.x0) * 2; i++) for (let j = Math.ceil((b.min.z - B.z0) * 2); j <= (b.max.z - B.z0) * 2; j++) if (i >= 0 && j >= 0 && i < B.c && j < B.r) bar[j * B.c + i] = Math.max(bar[j * B.c + i], b.max.y);
  const under = (ax: number, az: number, bx: number, bz: number, y: number) => {
    const m = Math.ceil(Math.hypot(bx - ax, bz - az) * 2);
    for (let k = 1; k < m; k++) {
      const i = Math.round((ax + ((bx - ax) * k) / m - B.x0) * 2);
      const j = Math.round((az + ((bz - az) * k) / m - B.z0) * 2);
      if (i >= 0 && j >= 0 && i < B.c && j < B.r && bar[j * B.c + i] > y) return false;
    }
    return true;
  };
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
      if (clear && !under(X0 + c * cs, Z0 + r * cs, X0 + cc * cs, Z0 + rr * cs, h[k] + up)) clear = false;
      if (clear && h[k] + up <= top && hits(X0 + c * cs, Z0 + r * cs, X0 + cc * cs, Z0 + rr * cs)) clear = false;
      if (clear) (seen[K] = 1), queue.push(K);
    }
  }
  return queue.map((k) => ({ x: X0 + (k % C) * cs, z: Z0 + Math.floor(k / C) * cs, y: h[k] }));
}

describe("the sakura maze's ground", () => {
  it('is off by default', () => expect(SAKURA_GROUND_ON.on).toBe(false));

  for (const seed of SEEDS)
    it(`seed ${seed}: off, the level as it was; on, only its own cells; nobody over the ridges from the maze, and nobody can stand on them from any side`, async () => {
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

      // the pocket's floor is level
      for (let x: number = B.x0; x <= B.x1; x += 2) for (let z: number = B.z0; z <= B.z1; z += 2) if (insideOutline(x, z, S.cut.outline) && at(on, x, z) < 10) expect(at(on, x, z), `floor (${x}, ${z})`).toBeLessThan(S.cut.floor + 0.05); // (differences under 5 cm are left alone)

      // NOWHERE TO STAND ON A RIDGE: every 6 cm, off the stones (the hill's own edge beside the cut is hill, not ridge)
      SAKURA_GROUND_ON.on = true;
      const stones = sakuraCrestStones(on.terrain);
      SAKURA_GROUND_ON.on = false;
      expect(sakuraCrestStones(on.terrain), 'no stones with the switch off').toEqual([]);
      for (const b of stones) expect(Math.min(b.max.x - b.min.x, b.max.z - b.min.z)).toBeLessThanOrEqual(1.5);
      const hf = new Heightfield(on.terrain);
      const hill = S.cut.outline.slice(S.cut.hill[0], S.cut.hill[1] + 1);
      const ridgeD = (x: number, z: number) => Math.min(...S.ridges.map((r) => lineD(x, z, r.line)));
      const onRidge = (x: number, z: number) => at(on, x, z) - at(off, x, z) > 2 && at(on, x, z) > 10.5 && (ridgeD(x, z) <= 4.5 || lineD(x, z, hill) > 7);
      const near = new Map<string, Box3[]>();
      for (const b of stones) for (let i = Math.floor(b.min.x - 1); i <= b.max.x + 1; i++) for (let j = Math.floor(b.min.z - 1); j <= b.max.z + 1; j++) near.set(`${i},${j}`, [...(near.get(`${i},${j}`) ?? []), b]);
      const holds: string[] = [];
      let spots = 0;
      for (let x: number = B.x0 - 2; x <= 86; x += 2)
        for (let z: number = B.z0 - 2; z <= B.z1 + 2; z += 2) {
          if (![0, 2].some((a) => [0, 2].some((b) => onRidge(x + a, z + b)))) continue;
          for (let i = 0; i < 32; i++)
            for (let j = 0; j < 32; j++) {
              const [px, pz] = [x + i / 16, z + j / 16];
              if (hf.height(px, pz) < 10.5 || (ridgeD(px, pz) > 4.5 && lineD(px, pz, hill) <= 7) || !standsOn(hf, px, pz)) continue;
              if ((near.get(`${Math.floor(px)},${Math.floor(pz)}`) ?? []).some((b) => px > b.min.x - 0.35 && px < b.max.x + 0.35 && pz > b.min.z - 0.35 && pz < b.max.z + 0.35)) continue;
              if (spots++ < 8) holds.push(`(${px}, ${hf.height(px, pz).toFixed(1)}, ${pz})`);
            }
        }
      expect(holds, 'places to stand on a ridge, off the stones').toEqual([]);
      // the lowest place to cross each ridge, ground or stone
      const over = (x: number, z: number) => Math.max(hf.height(x, z), ...stones.filter((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z).map((b) => b.max.y));
      let lowest = Infinity;
      let byTheFort = Infinity;
      const F = S.fort;
      S.ridges.forEach((_, n) => {
        const K = crestOf(n);
        for (let k = 0; k + 1 < K.length; k++)
          for (let u = 0; u <= 1; u += 0.1) {
            const [dx, dz] = [K[k + 1][0] - K[k][0], K[k + 1][1] - K[k][1]];
            const l = Math.hypot(dx, dz);
            let hi = -Infinity;
            for (let q = -2; q <= 2; q += 0.2) hi = Math.max(hi, over(K[k][0] + dx * u - (dz / l) * q, K[k][1] + dz * u + (dx / l) * q));
            lowest = Math.min(lowest, hi);
            const [cx, cz] = [K[k][0] + dx * u, K[k][1] + dz * u];
            if (Math.hypot(Math.max(F.x0 - cx, 0, cx - F.x1), Math.max(F.z0 - cz, 0, cz - F.z1)) <= 40) byTheFort = Math.min(byTheFort, hi);
          }
      });
      expect(lowest).toBeGreaterThanOrEqual(S.ridges[0].crest);
      expect(byTheFort, "the lowest crossing within 40 m of the King's battlements (16 m): 9.5 m over them").toBeGreaterThanOrEqual(25.5);

      const q = reached(on, 8.5, stones, onRidge);
      const rock = (p: { x: number; z: number; y: number }) => p.y > 15 && at(on, p.x, p.z) > at(off, p.x, p.z) + 2;
      expect(q.filter(rock)).toEqual([]);
      expect(q.filter((p) => p.x > 22 && p.x < 31 && p.z > -166 && p.z < -128), 'past the gates').toEqual([]);
      expect(q.filter((p) => p.z > -64 && p.x > 20 && p.x < 74 && p.y > 19), 'the next shelf').toEqual([]);
      const margins = S.ridges.map((r) => r.crest - Math.max(...q.filter((p) => lineD(p.x, p.z, r.line) <= 43).map((p) => p.y)));
      console.log(`seed ${seed}: cells ${cells}, trees and rocks removed ${cleared.solids.length}, kept for its id: ${kept ?? 'none'}, lowest crossing ${lowest.toFixed(1)}, by the fort ${byTheFort.toFixed(1)}, stones ${stones.length}, crest margins ${margins.map((m) => m.toFixed(1)).join(' ')}; compared with main: ${main !== null}`);
      for (const m of margins) expect(m).toBeGreaterThanOrEqual(9.5);
    }, 600_000);
});

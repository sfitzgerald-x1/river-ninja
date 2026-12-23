// The hillside by the falls camp (fallsHill.ts): off, the level is what it was; on, only its own cells change and no id moves;
// and nobody gets from the camp onto the high ground by the Mechanics Lead's rule (a 40 m leap, an 8.5 m climb), counted
// generously: a grid vertex is a place to stand if ANY ground touching it is under 50°, water counts at its surface, and so
// does the top of every solid left standing (the hut's roof, rocks, trunks). The real player's tries are the Movement Audit's.
// SEED 8 BY NAME: there the slope this cliff closes was also the way past the DRAGON EMPRESS's seal (the Arena Audit, 2026-12-22, main
// without the cliff: from (-90, 28, -15) up by (-100, 47, -11) and (-107, 62, 1), north along the high ground, down behind her fort).
//   HILL_SEEDS=1,2,… picks the seeds (default 1 and 8; the long form: 1 to 12 and 100). HILL_BASE=<dir> also compares each level, switch off,
//   with <dir>/full<seed>.json, a level saved on main.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { buildJourney } from './ascent/journey';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { reliefFeatures, sheerFaces, terrainRibs } from './relief';
import { scanRock, standsAt, wedged } from './rockWedge.testkit';
import { FALLS_HILL, fallsHillFoot, fallsHillRock, FALLS_HILL_LAST, FALLS_HILL_ON } from './fallsHill';
import { longForm } from './journey/mode';
import { RONIN_LEDGE } from './roninLedge';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.HILL_SEEDS ? env.HILL_SEEDS.split(',').map(Number) : longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 100] : [1, 8];
const build = (on: boolean, seed: number): Level => {
  FALLS_HILL_ON.on = on;
  return buildJourney(seed);
};
/** the blades on each seed when the exemption was agreed: corners of the cliff, mostly at its ends */
const BLADES = [7, 7, 7, 8, 8, 7, 7, 7, 7, 7, 7, 8];
afterEach(() => void (FALLS_HILL_ON.on = false));
/** a level saved on main (its JSON), or null */
const saved = async (seed: number): Promise<string | null> => {
  if (!env.HILL_BASE || seed > 12) return null;
  const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(p: string, e: string): string };
  return fs.readFileSync(`${env.HILL_BASE}/full${seed}.json`, 'utf8');
};

/** Where he can get to from `start`: the highest reached ground in the gorge and on the high ground east of the cliff. */
function climb(level: Level, up: number, reach = 40, start: [number, number] = [-30, 0]): { gorge: number; high: number; camp: number } {
  const t = level.terrain;
  const cs = t.cellSize;
  const X0 = t.originX;
  const Z0 = -150;
  const C = Math.min(t.cols, Math.round((60 - X0) / cs));
  const R = Math.round((146 - Z0) / cs);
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
      if (clear) (seen[K] = 1), queue.push(K);
    }
  }
  const out = { gorge: -Infinity, high: -Infinity, camp: -Infinity };
  const S = FALLS_HILL.stream;
  for (const k of queue) {
    const x = X0 + (k % C) * cs;
    const z = Z0 + Math.floor(k / C) * cs;
    if (z > -118 && z < 10 && x > -88 && x < -60) out.camp = Math.max(out.camp, h[k]);
    // (north of the King's band; the camp's floor and its toe stand under 28)
    if (x > -90 || z < -118 || h[k] < 32) continue;
    if (z >= S.z0 && z <= S.z1) out.gorge = Math.max(out.gorge, h[k]);
    else out.high = Math.max(out.high, h[k]);
  }
  return out;
}

describe('the hillside by the falls camp', () => {
  it('is off by default', () => expect(FALLS_HILL_ON.on).toBe(false));

  for (const seed of SEEDS)
    it(`seed ${seed}: off, the level as it was; on, only its own cells; nobody reaches the high ground`, async () => {
      const off = build(false, seed);
      const main = await saved(seed);
      const offJson = JSON.stringify(off);
      if (main !== null) expect(offJson === main, 'switch off: the level saved on main').toBe(true);
      const on = build(true, seed);
      const cleared = FALLS_HILL_LAST.cleared!;
      const cells = FALLS_HILL_LAST.cells;
      expect(JSON.stringify(build(false, seed)) === offJson, 'off again after on').toBe(true);

      // the ground: only inside the declared footprint, and never the stream's
      const t = off.terrain;
      for (let i = 0; i < t.heights.length; i++) {
        if (t.heights[i] === on.terrain.heights[i]) continue;
        const x = t.originX + (i % t.cols) * t.cellSize;
        const z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
        // (the filled notches reach two steps beyond the cliff's ends)
        const cliff = x >= FALLS_HILL.stream.x0 - 6 && x <= -62 && z >= -124 && z <= 14 && (z < -40 || z > -20 || (z === -40 && x <= -98));
        const rib = x >= -144 && x <= -82 && z >= 138 && z <= 172; // (with the ground under a tree that stood too close to its foot)
        expect(cliff || rib, `(${x}, ${z})`).toBe(true);
      }
      // the water, the falls, everyone who lives there, the trails, the shrines: as they were
      for (const k of ['rivers', 'falls', 'spawns', 'paths', 'checkpoints', 'forts', 'sections', 'pickups'] as const) expect(JSON.stringify(on[k]), k).toBe(JSON.stringify(off[k]));
      // no id moves: every solid is the one it was; only trees and rocks standing on the edited cells are gone
      // (but for the stones on the Hollow Ronin's ridge, #503: they come later and take the ids of felled trees by design, so they are read by their
      // places: the same stones in both levels, to the millimetre)
      const isCap = (s: Level['solids'][number]) => s.tag === RONIN_LEDGE.stone.tag;
      const caps = (l: Level) => l.solids.filter(isCap).map(({ box: { min: a, max: b } }) => [a.x, a.y, a.z, b.x, b.y, b.z].map((v) => v.toFixed(3)).join(' ')).sort();
      expect(caps(off).length, "stones on the Ronin's ridge").toBeGreaterThan(0);
      expect(caps(on), 'the same stones').toEqual(caps(off));
      const [had, has] = [off.solids.filter((s) => !isCap(s)), on.solids.filter((s) => !isCap(s))];
      const was = new Map(had.map((s) => [s.id, s]));
      const now = new Set(has.map((s) => s.id));
      for (const s of has) expect({ id: s.id, tag: s.tag }).toEqual({ id: was.get(s.id)?.id, tag: was.get(s.id)?.tag });
      // (this edit runs before the valley's edges: a tree both would take is on its list, and gone from the other level too)
      expect(had.filter((s) => !now.has(s.id)).map((s) => s.id).sort()).toEqual(cleared.solids.map((s) => s.id).filter((id) => was.has(id)).sort());
      expect(cleared.structures).toEqual([]);

      // NOWHERE TO STAND ON THE CLIFF's FACE, between the camp's floor and the rim: every 6 cm
      const hf = new Heightfield(on.terrain);
      const holds: string[] = [];
      for (let z: number = FALLS_HILL.z0; z < FALLS_HILL.z1; z += 1 / 16) {
        if (z > FALLS_HILL.stream.z0 - 2 && z < FALLS_HILL.stream.z1 + 2) continue;
        const foot = fallsHillFoot(z);
        // (up to the rim, the cliff's top: 48 m and more in the north, coming down to 39 in the south)
        const rim = z > FALLS_HILL.rim.southOf + 2 ? FALLS_HILL.rim.lo - 2 : FALLS_HILL.rim.south - 1.5;
        for (let x = foot - 3; x <= foot + 2; x += 1 / 16) if (hf.height(x, z) > 28 && hf.height(x, z) < rim && standsAt(hf, x, z)) holds.push(`(${x}, ${hf.height(x, z).toFixed(1)}, ${z})`);
      }
      expect.soft(holds.slice(0, 12), `places to stand on the face: ${holds.length}`).toEqual([]);

      // THE ROCK IS DECLARED, and exempt from the no-blade rule by name (the Lead's conditions): every face and blade lies inside its boxes,
      // no more of them than when it was agreed, and none of their corners holds him
      const info = RELIEF_OF.get(on)!;
      const F = reliefFeatures(info);
      expect.soft(info.declared?.length, 'declared').toBeGreaterThan(0);
      expect.soft(sheerFaces(on, F.inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`), 'undeclared faces').toEqual([]);
      // (the whole level is read: the palace's hillsides, z 864 on, have blades of their own, with this cliff and without it. None that is not there
      // without it, and none at all this side of the summer village's north wall)
      const ribs = (l: Level) => terrainRibs(l, reliefFeatures(RELIEF_OF.get(l)!).ribExempt).map((f) => ({ z: f.z, at: `(${f.x}, ${f.z}) ${f.drop.toFixed(1)} m` }));
      const [ribsOff, ribsOn] = [ribs(off), ribs(on)];
      console.log(`seed ${seed}: blades on the whole level without the cliff ${ribsOff.length}, with it ${ribsOn.length}: ${ribsOn.map((q) => q.at).join(' ')}`);
      expect.soft(ribsOn.map((q) => q.at).filter((q) => !ribsOff.some((o) => o.at === q)), 'blades this cliff brings').toEqual([]);
      expect.soft(ribsOn.filter((q) => q.z < 200).map((q) => q.at), 'blades by the falls and the village').toEqual([]);
      const rock = scanRock(off, on);
      const boxes = fallsHillRock();
      expect.soft(rock.blades.filter((q) => !boxes.some((r) => q.x >= r.x0 && q.x <= r.x1 && q.z >= r.z0 && q.z <= r.z1)), 'blades outside the declared rock').toEqual([]);
      expect.soft(rock.blades.length, 'blades').toBeLessThanOrEqual((BLADES[seed - 1] ?? 8) + 3);
      const w = wedged(on, rock.places);
      console.log(`seed ${seed}: blades ${rock.blades.length}, places a corner could hold him ${rock.places.length}, tries ${w.tries}, held ${w.held.length}`);
      expect.soft(w.held.slice(0, 20), 'places that hold him').toEqual([]);

      const before = climb(off, 8.5);
      const after = climb(on, 8.5);
      console.log(`seed ${seed}: before ${JSON.stringify(before)} after ${JSON.stringify(after)} cells ${cells} trees and rocks removed ${cleared.solids.length}; compared with main: ${main !== null}`);
      expect.soft(before.high).toBeGreaterThan(50);
      expect.soft(after.high).toBe(-Infinity);
    }, 600_000);
});

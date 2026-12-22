// I-1 (iii-b), THE GARDEN OF STILL WATER: the frozen lake as built (ice is ground, walked), its island's flat top (the journey
// coder's record, the terrain coder's basin), the two `lake-bridge` crossings and the island loop. The real player walks the loop
// both ways and crosses the ice from shore points all round the lake (in 3 m and back out).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { LEG4_LAKE } from '../../relief';
import { longForm } from '../mode';
import { ISLAND_TOP, LAKE_BRIDGES } from './garden';
import { ISLAND_LOOP } from './palace';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const ICE = 67.7;

function walk(L: Level, route: [number, number][]): { ok: boolean; at: string; failure?: string } {
  const sim = new Sim(L);
  const [x0, z0] = route[0];
  const p = createPlayer({ spawn: { x: x0, y: sim.physics.groundHeight(x0, z0, 80).y, z: z0 }, yaw: 0 });
  sim.add(p);
  for (let t = 0; t < 20; t++) sim.step(emptyInput(), FIXED_DT);
  const r = driveRoute(sim, p, route.map(([x, z]) => ({ x, z })), { legTimeout: 20 });
  return { ok: !r.failure, failure: r.failure ?? undefined, at: `(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})` };
}

describe('the garden of still water: the island loop (I-1 (iii-b))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L = buildJourney(seed);
      // THE CROSSINGS: one `lake-bridge` each, flush (≤ 1.0 m over the ice), filled to it
      const br = L.solids.filter((s) => s.tag === 'lake-bridge').sort((a, b) => a.box.min.x - b.box.min.x);
      expect(br.length).toBe(LAKE_BRIDGES.length);
      for (const s of br) {
        expect(s.box.max.y).toBeLessThanOrEqual(ICE + 1.0 + 1e-6);
        expect(s.box.min.y).toBeLessThanOrEqual(ICE);
      }
      expect((L.paths ?? []).find((p) => p.id === 'palace-island-loop')?.points.length).toBe(ISLAND_LOOP.length);
      // THE ISLAND's TOP (the terrain's: reported until the basin's square lands)
      const ph = new Sim(L).physics;
      const tops: number[] = [];
      for (let x = ISLAND_TOP.x0; x <= ISLAND_TOP.x1; x += 2) for (let z = ISLAND_TOP.z0; z <= ISLAND_TOP.z1; z += 2) tops.push(ph.terrainHeight(x, z));
      const flat = Math.max(...tops) - Math.min(...tops) < 0.05 && Math.abs(Math.min(...tops) - ISLAND_TOP.y) < 0.05;
      console.log(`LAKE seed ${seed}: island top ${Math.min(...tops).toFixed(2)} … ${Math.max(...tops).toFixed(2)} (${flat ? 'the square: LANDED' : 'the square: PENDING the terrain'})`);
      // THE LOOP, BOTH WAYS (the real player)
      const fwd = walk(L, ISLAND_LOOP), back = walk(L, [...ISLAND_LOOP].reverse());
      console.log(`LAKE seed ${seed}: the loop forward ${fwd.ok ? 'walked' : fwd.failure} at ${fwd.at}; back ${back.ok ? 'walked' : back.failure} at ${back.at}`);
      if (flat) { expect(fwd.ok).toBe(true); expect(back.ok).toBe(true); }
      // THE ICE FROM THE SHORE, ALL ROUND: every ~6 m of the outline, from 3 m outside to 3 m inside and back out
      const O = LEG4_LAKE.outline.map(([x, z]) => [x, z + 100] as [number, number]);
      let cx = 0, cz = 0;
      for (const [x, z] of O) { cx += x / O.length; cz += z / O.length; }
      const fails: string[] = [];
      let tried = 0;
      for (let i = 0; i < O.length; i++) {
        const [ax, az] = O[i], [bx, bz] = O[(i + 1) % O.length];
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 6));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
          // the outward normal (away from the outline's centroid)
          let nx = -(bz - az) / len, nz = (bx - ax) / len;
          if ((px - cx) * nx + (pz - cz) * nz < 0) { nx = -nx; nz = -nz; }
          const out: [number, number] = [px + nx * 3, pz + nz * 3], inn: [number, number] = [px - nx * 3, pz - nz * 3];
          const oh = ph.terrainHeight(out[0], out[1]);
          if (oh < ICE + 0.1 || oh > ICE + 1.5) continue; // (no walkable shore there: still ice, the moat, or the gorge stair's rise)
          tried++;
          const r = walk(L, [out, inn, out]);
          if (!r.ok) fails.push(`(${px.toFixed(1)}, ${pz.toFixed(1)}): ${r.failure}`);
        }
      }
      console.log(`LAKE seed ${seed}: the ice crossed from ${tried} shore points; ${fails.length} failed${fails.length ? ': ' + fails.slice(0, 6).join(' | ') : ''}`);
      expect(fails).toEqual([]);
    });
});

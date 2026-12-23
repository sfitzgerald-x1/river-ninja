// BEHIND A CLIFF'S EDGE, WHAT THE CURE DOES NOT REACH (the Mechanics Lead, 2026-12-23): in a hollow behind the edge, with higher ground close on
// the other side, or with a corner of his feet over the drop, the ground still reads as too steep and he can hang (the rescue clock fetches
// him there). `behindEdge` must make none of it WORSE: at the same places no kind has more hangs than without it. Seed 1, at 19 of the 75 edges World
// Terrain found: every edge at which he was seen to hang, and every eighth of the others. The net is off here.
import { expect, it } from 'vitest';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { createPlayer } from './index';
import { inp } from './testkit';

/** x from, x to, z from, z to. */
const EDGES = [
  [-87.8, -87.5, -36.2, -31.8],
  [-61.8, -50.0, 245.5, 245.8],
  [-64.5, -64.2, 247.8, 260.0],
  [79.8, 82.0, 399.8, 399.8],
  [-43.8, -39.2, 424.8, 483.5],
  [84.0, 84.0, 535.5, 535.8],
  [130.2, 130.8, 704.8, 897.8],
  [123.2, 123.8, 753.8, 757.2],
  [123.2, 123.8, 763.5, 766.2],
  [52.2, 52.5, 870.2, 871.8],
  [59.5, 59.8, 978.2, 986.8],
  [81.2, 93.0, -436.5, -436.2],
  [-30.2, -30.2, -98.2, -98.2],
  [5.5, 5.8, 235.8, 235.8],
  [-56.5, -50.5, 263.8, 263.8],
  [-46.8, -44.2, 427.2, 432.5],
  [27.8, 27.8, 526.2, 526.5],
  [40.2, 40.5, 867.5, 867.8],
  [-130.8, -130.2, 910.2, 910.5],
];
const LIM = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180), GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180), R = 0.315;
type Kind = 'hollow' | 'corner over the drop' | 'neither';
interface Ground {
  pos: Vec3;
  vel: Vec3;
  grounded: boolean;
  setMode(m: string): void;
  footprintTerrain(x: number, z: number): number;
  steepTerrain(x: number, z: number, n: Vec3, lim?: number): boolean;
}

it('no kind of place behind an edge has more hangs with the rule than without it', () => {
  const L = structuredClone(buildJourney(1));
  L.spawns.enemies = [];
  const sim = new Sim(L), p = createPlayer({ spawn: { ...L.spawns.player }, yaw: 0 }), t = sim.physics.terrain;
  (p as unknown as { unstuck: () => boolean }).unstuck = () => false; // (the net is off)
  (p as unknown as { unstuckReturn: () => boolean }).unstuckReturn = () => false;
  sim.add(p);
  sim.step(inp({}), FIXED_DT);
  const m = p.body as unknown as Ground, rule = m.steepTerrain.bind(m);
  /** FROZEN: the motor's rule without `behindEdge`. */
  const without = (x: number, z: number, n: Vec3, lim: number = LIM): boolean => {
    if (n.y >= lim) return false;
    const h = Math.hypot(n.x, n.z);
    if (h < 1e-9) return true;
    const ux = x - (n.x / h) * 0.35, uz = z - (n.z / h) * 0.35;
    return t.normal(ux, uz).y < lim || Math.abs(t.height(ux, uz) - m.footprintTerrain(x, z)) > 0.1;
  };
  const places = new Map<Kind, { x: number; z: number }[]>([['hollow', []], ['corner over the drop', []], ['neither', []]]);
  for (const [x0, x1, z0, z1] of EDGES)
    for (let i = 0; x0 - 0.4 + i * 0.1 <= x1 + 0.4; i++)
      for (let j = 0; z0 - 0.4 + j * 0.1 <= z1 + 0.4; j++) {
        const x = x0 - 0.4 + i * 0.1, z = z0 - 0.4 + j * 0.1, n = t.normal(x, z);
        if (n.y >= LIM || !rule(x, z, n)) continue;
        // (gentle under his middle, and rising the way the averaged slope calls downhill)
        const gx = (t.height(x + 0.05, z) - t.height(x - 0.05, z)) / 0.1, gz = (t.height(x, z + 0.05) - t.height(x, z - 0.05)) / 0.1;
        if (Math.hypot(gx, gz) >= GRADE || gx * n.x + gz * n.z <= 0) continue;
        const c = t.height(x, z), h = Math.hypot(n.x, n.z);
        const low = Math.min(t.height(x - R, z - R), t.height(x + R, z - R), t.height(x - R, z + R), t.height(x + R, z + R));
        const high = [0.25, 0.5, 0.75, 1].some((d) => t.height(x - (n.x / h) * d, z - (n.z / h) * d) > c + 0.4);
        places.get(high ? 'hollow' : low < c - 0.35 ? 'corner over the drop' : 'neither')!.push({ x, z });
      }
  /** Set down there, no key: the longest run of steps off his feet and not moving. */
  const hang = (q: { x: number; z: number }): number => {
    p.respawn({ ...L.spawns.player }, sim.context(inp({}), FIXED_DT));
    sim.step(inp({}), FIXED_DT);
    Object.assign(m.pos, { x: q.x, y: m.footprintTerrain(q.x, q.z) + 0.002, z: q.z });
    Object.assign(m.vel, { x: 0, y: 0, z: 0 });
    m.grounded = false;
    m.setMode('air');
    let still = 0, most = 0;
    for (let k = 0; k < 90; k++) {
      const a = { ...m.pos };
      sim.step(inp({}), FIXED_DT);
      still = !m.grounded && Math.hypot(m.pos.x - a.x, m.pos.y - a.y, m.pos.z - a.z) < 0.005 ? still + 1 : 0;
      most = Math.max(most, still);
    }
    return most;
  };
  const worse: string[] = [];
  let hungBefore = 0;
  for (const [kind, all] of places) {
    const every = Math.max(1, Math.floor(all.length / 150));
    let tried = 0, before = 0, now = 0;
    for (let i = 0; i < all.length; i += every) {
      tried++;
      m.steepTerrain = without;
      if (hang(all[i]) >= 30) before++;
      m.steepTerrain = rule;
      if (hang(all[i]) >= 30) now++;
    }
    hungBefore += before;
    console.log(`LEFTOVERS ${kind}: ${all.length} places, ${tried} tried; hung over 0.5 s without the rule ${before}, with it ${now}`);
    if (now > before) worse.push(`${kind}: ${now} hangs, ${before} without the rule`);
  }
  expect(worse).toEqual([]);
  expect(hungBefore, 'he does hang at some of them').toBeGreaterThan(20);
}, 600_000);

// BEHIND A CLIFF'S EDGE, WHAT THE CURE DOES NOT REACH (the Mechanics Lead, 2026-12-23): in a hollow behind the edge, with higher ground close on
// the other side, or with a corner of his feet over the drop, the ground still reads as too steep and he can hang (the rescue clock fetches
// him there). `behindEdge` must make none of it WORSE: at no place does he hang with it and not without it. Seed 1, at 19 of the 75 edges World
// Terrain found: every edge at which he was seen to hang, and every eighth of the others. The net is off here.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, MAX_WALK_SLOPE_DEG, type Level } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { buildJourney } from '../../world/ascent/journey';
import { createPlayer } from './index';
import { inp } from './testkit';

/** (built once: it takes seconds) */
const SEED1 = buildJourney(1);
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
type Kind = 'hollow' | 'corner over the drop' | 'neither' | 'ground with the rule';
interface Ground {
  pos: Vec3;
  vel: Vec3;
  grounded: boolean;
  setMode(m: string): void;
  footprintTerrain(x: number, z: number): number;
  steepTerrain(x: number, z: number, n: Vec3, lim?: number): boolean;
}

it('at no place behind an edge does he hang with the rule and not without it', () => {
  const L = structuredClone(SEED1);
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
  const places = new Map<Kind, { x: number; z: number }[]>([['hollow', []], ['corner over the drop', []], ['neither', []], ['ground with the rule', []]]);
  for (const [x0, x1, z0, z1] of EDGES)
    for (let i = 0; x0 - 0.4 + i * 0.1 <= x1 + 0.4; i++)
      for (let j = 0; z0 - 0.4 + j * 0.1 <= z1 + 0.4; j++) {
        const x = x0 - 0.4 + i * 0.1, z = z0 - 0.4 + j * 0.1, n = t.normal(x, z);
        if (n.y >= LIM || !without(x, z, n)) continue;
        // (gentle under his middle, and rising the way the averaged slope calls downhill)
        const gx = (t.height(x + 0.05, z) - t.height(x - 0.05, z)) / 0.1, gz = (t.height(x, z + 0.05) - t.height(x, z - 0.05)) / 0.1;
        if (Math.hypot(gx, gz) >= GRADE || gx * n.x + gz * n.z <= 0) continue;
        const c = t.height(x, z), h = Math.hypot(n.x, n.z);
        const low = Math.min(t.height(x - R, z - R), t.height(x + R, z - R), t.height(x - R, z + R), t.height(x + R, z + R));
        const high = [0.25, 0.5, 0.75, 1].some((d) => t.height(x - (n.x / h) * d, z - (n.z / h) * d) > c + 0.4);
        places.get(!rule(x, z, n) ? 'ground with the rule' : high ? 'hollow' : low < c - 0.35 ? 'corner over the drop' : 'neither')!.push({ x, z });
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
      const a = hang(all[i]) >= 30;
      m.steepTerrain = rule;
      const b = hang(all[i]) >= 30;
      if (a) before++;
      if (b) now++;
      if (b && !a) worse.push(`${kind} at ${all[i].x.toFixed(2)}, ${all[i].z.toFixed(2)}`);
    }
    hungBefore += before;
    console.log(`LEFTOVERS ${kind}: ${all.length} places, ${tried} tried; hung over 0.5 s without the rule ${before}, with it ${now}`);
  }
  expect(worse).toEqual([]);
  expect(hungBefore, 'he does hang at some of them').toBeGreaterThan(20);
}, 600_000);

// SOL'S REVIEW OF e1d1cdc3: heights that are pair by pair within the limit can lie across a steeper slope. On these two places of seed 1 (51.8° and
// 50.5° under his feet) he had a fresh jump off the ground where it is his double jump, and came 0.975 m higher. THE GROUND IS A COPY of the level's
// vertices round each place (seed 1, main e155318a), bare: a tree or a bank that changes in the level does not move him, and each row carries its
// own control: with the first version of the rule he does get that jump here.
interface Patch { x: number; z: number; rows: number[][] }
const FACE: Patch = { x: 54, z: 262, rows: [
    [29.86, 30.404, 30.474, 30.504, 30.493, 30.444, 30.364, 30.261, 30.148],
    [29.033, 30.273, 30.538, 30.585, 30.589, 30.551, 30.477, 29.915, 30.263],
    [28.3, 28.3, 29.033, 29.55, 29.55, 29.901, 29.919, 29.933, 30.538],
    [28.3, 28.3, 28.833, 29.55, 29.55, 29.918, 29.936, 29.95, 31.217],
    [28.3, 28.3, 28.833, 29.383, 29.55, 29.933, 29.949, 29.962, 29.969],
    [28.833, 28.833, 29.55, 28.646, 29.55, 29.942, 29.956, 29.968, 41.5],
    [39.65, 39.65, 39.65, 39.65, 42.219, 42.49, 41.84, 41.5, 41.5],
    [40.18, 39.7, 39.7, 39.65, 40.991, 41.5, 42.072, 42.02, 41.765],
    [39.7, 39.586, 39.7, 40.119, 40.7, 41.267, 41.7, 41.742, 41.59],
    [39.364, 39.175, 39.339, 39.7, 40.37, 40.918, 41.466, 41.5, 41.5],
    [39.182, 39.03, 39.164, 39.7, 39.7, 40.569, 41.117, 41.5, 41.5],
  ] };
const WALK: Patch = { x: 114, z: 252, rows: [
    [63.188, 65.777, 67.755, 69.056, 69.7, 69.786, 69.78, 69.804, 69.798, 69.708],
    [61.535, 64.425, 66.703, 68.3, 69.229, 69.574, 69.566, 69.532, 69.54, 69.495],
    [59.575, 62.773, 65.359, 67.264, 68.496, 69.131, 69.278, 69.255, 69.233, 69.247],
    [57.381, 60.923, 63.968, 66.203, 67.622, 68.443, 68.873, 69.001, 70.228, 70.381],
    [55.023, 58.92, 62.535, 65.266, 67.044, 67.925, 68.58, 69.064, 75.439, 75.591],
    [64.272, 68.604, 71.682, 74.533, 76.739, 78.125, 79.211, 80.027, 80.547, 80.662],
    [60.486, 64.534, 67.829, 71.103, 73.704, 75.731, 77.325, 78.494, 79.321, 79.731],
    [57.225, 60.864, 64.483, 68.011, 71.111, 73.659, 75.683, 77.215, 78.274, 78.87],
    [54.621, 58.173, 61.717, 65.23, 68.625, 71.549, 73.959, 75.87, 77.29, 78.218],
    [52.269, 55.756, 59.24, 62.712, 66.166, 69.425, 72.187, 74.449, 76.208, 77.455],
  ] };
describe('no fresh jump off a slope that is steeper than the walk limit in its steepest direction (Sol’s two sequences)', () => {
  type Rule = (x: number, z: number, n: Vec3, lim: number) => boolean;
  const ground = (g: Patch): Level => {
    const L = structuredClone(makeTestLevel()), rows = g.rows.length, cols = g.rows[0].length, edge = 6; // (6 cells of its border's height all round)
    const near = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.round(v / 2)));
    L.terrain = terrainFromFn(g.x - 2 * edge, g.z - 2 * edge, 2, cols + 2 * edge, rows + 2 * edge, (x, z) => g.rows[near(z - g.z, rows)][near(x - g.x, cols)]);
    Object.assign(L, { solids: [], rivers: [], zones: [], checkpoints: [], forts: [], decor: [], bounds: box3(g.x - 12, -20, g.z - 12, g.x + 2 * cols + 10, 200, g.z + 2 * rows + 10) });
    L.spawns.enemies = [];
    return L;
  };
  const run = (g: Patch, from: Vec3, yaw: number, first: boolean, steps: number, rule: 'as it is' | 'first version' | 'off') => {
    const sim = new Sim(ground(g)), t = sim.physics.terrain, p = createPlayer({ spawn: { ...from }, yaw }), jumps: string[] = [];
    sim.add(p);
    const five = (x: number, z: number) => [t.height(x, z), t.height(x - R, z - R), t.height(x + R, z - R), t.height(x + R, z + R), t.height(x - R, z + R)];
    /** FROZEN: `behindEdge` as it was in e1d1cdc3. */
    const old: Rule = (x, z, n, lim) => {
      const h = Math.hypot(n.x, n.z), [c, nw, ne, se, sw] = five(x, z), grade = Math.sqrt(1 - lim * lim) / lim;
      for (let d = 0.25; d <= 1; d += 0.25) if (t.height(x - (n.x / h) * d, z - (n.z / h) * d) > c + 0.4) return false;
      if ((ne + se - nw - sw) * -n.x + (sw + se - nw - ne) * -n.z > 1e-6) return false;
      return Math.max(Math.abs(nw - ne), Math.abs(sw - se), Math.abs(nw - sw), Math.abs(ne - se)) <= 2 * R * grade &&
        Math.max(Math.abs(c - nw), Math.abs(c - ne), Math.abs(c - sw), Math.abs(c - se)) <= Math.SQRT2 * R * grade;
    };
    const m = p.body as unknown as { behindEdge: Rule };
    if (rule !== 'as it is') m.behindEdge = rule === 'off' ? () => false : old;
    sim.events.on('jump', (e) => jumps.push((e as { kind: string }).kind));
    for (let k = 0; k < 12; k++) sim.step(inp({ yaw }), FIXED_DT);
    for (let k = 0; k < steps; k++) sim.step(inp({ yaw, down: k === 0 && first ? ['forward', 'jump'] : ['forward'], pressed: k === 0 && first ? ['jump'] : [] }), FIXED_DT);
    const { x, z } = p.pos, grounded = p.motor.grounded, [c, ...o] = five(x, z);
    // the steepest of the four triangles under his feet, as a grade
    const steepest = Math.max(...o.map((a, i) => Math.hypot(a + o[(i + 1) % 4] - 2 * c, o[(i + 1) % 4] - a) / (2 * R)));
    sim.step(inp({ yaw, down: ['forward', 'jump'], pressed: ['jump'] }), FIXED_DT);
    let top = p.pos.y;
    for (let k = 0; k < 33; k++) {
      sim.step(inp({ yaw, down: ['forward', 'jump'] }), FIXED_DT);
      top = Math.max(top, p.pos.y);
    }
    return { x, z, grounded, jump: jumps[jumps.length - 1], top, steepest };
  };
  const cases: [string, Patch, Vec3, number, boolean, number][] = [
    ['a jump at the face, 17 steps', FACE, { x: 61.8125, y: 41.69137853437503, z: 275.3125 }, Math.PI, true, 17],
    ['a walk up it, 11 steps', WALK, { x: 125.9863795325113, y: 79.04556151387068, z: 262.69518343236507 }, 4.319689898685965, false, 11],
  ];
  it.each(cases)('%s', (_, g, from, yaw, first, steps) => {
    const now = run(g, from, yaw, first, steps, 'as it is'), off = run(g, from, yaw, first, steps, 'off'), was = run(g, from, yaw, first, steps, 'first version');
    // CONTROL: the place is the one it is about: steeper than the walk limit under his feet, and the first version gave him the jump
    expect(now.steepest, `under his feet at ${now.x.toFixed(4)}, ${now.z.toFixed(4)}`).toBeGreaterThan(GRADE);
    expect({ grounded: was.grounded, jump: was.jump }, 'the first version').toEqual({ grounded: true, jump: 'ground' });
    expect(was.top - off.top, 'and with it this much height').toBeGreaterThan(0.5);
    expect({ grounded: now.grounded, jump: now.jump }).toEqual({ grounded: false, jump: 'double' });
    expect(now.top).toBeCloseTo(off.top, 6);
  });
});

it('the rule accepts nothing the first version did not (the audits looked at that one’s 1,017 places): every steep half metre of seed 1', () => {
  const L = structuredClone(SEED1);
  L.spawns.enemies = [];
  const sim = new Sim(L), p = createPlayer({ spawn: { ...L.spawns.player }, yaw: 0 });
  sim.add(p);
  sim.step(inp({}), FIXED_DT);
  const t = sim.physics.terrain, d = t.data, m = p.body as unknown as { behindEdge(x: number, z: number, n: Vec3, lim: number): boolean };
  /** FROZEN: the last check of e1d1cdc3 (all that changed); the lines before it are the motor's own, asked through the new rule. */
  const first = (x: number, z: number): boolean => {
    const c = t.height(x, z), nw = t.height(x - R, z - R), ne = t.height(x + R, z - R), sw = t.height(x - R, z + R), se = t.height(x + R, z + R);
    return Math.max(Math.abs(nw - ne), Math.abs(sw - se), Math.abs(nw - sw), Math.abs(ne - se)) <= 2 * R * GRADE + 1e-9 &&
      Math.max(Math.abs(c - nw), Math.abs(c - ne), Math.abs(c - sw), Math.abs(c - se)) <= Math.SQRT2 * R * GRADE + 1e-9;
  };
  let steep = 0, now = 0;
  const more: string[] = [];
  for (let x = d.originX + 1; x < t.maxX - 1; x += 0.5)
    for (let z = d.originZ + 1; z < t.maxZ - 1; z += 0.5) {
      const n = t.normal(x, z);
      if (n.y >= LIM) continue;
      steep++;
      if (!m.behindEdge(x, z, n, LIM)) continue;
      now++;
      if (!first(x, z)) more.push(`${x}, ${z}`);
    }
  console.log(`SUBSET ${steep} steep places, the rule holds at ${now}, ${more.length} of them not in the first version`);
  expect(now, 'it does hold somewhere').toBeGreaterThan(100);
  expect(more).toEqual([]);
}, 120_000);

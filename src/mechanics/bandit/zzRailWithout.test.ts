// @ts-nocheck
// CONTROL, never to be merged: the same, the bandits not saying that they ask backwards   [rt]
// A PLANNER ASKED BACKWARDS (groundPath.ts, `backwards`): some ask for their way UP to the player from him DOWN to themselves. A rail that stands on the lower
// floor hardly shows over the upper one: the leg passed as a descent, and he who walked it as a climb stood at the rail.
import { it, vi } from 'vitest';
vi.mock('./groundPath', async (real) => {
  const m = (await real()) as any;
  return { ...m, gentlePlanner: (a: any, b: any, c: any, d: any, e: any = false, f: any = 1) => m.gentlePlanner(a, b, c, d, e, f, false) };
});
import type { Actor, Solid } from '../../core/contract';
import { type Box3, box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { gentlePlanner, GRID, type GroundPlanner, PENDING, type PathResult } from './groundPath';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

// (3.6, 6.6 and 0.7 m, but on sixteenths: the store keeps heights as 32-bit floats, and a planner with one floor a place reckons with the unrounded one the first time.
// With these there is nothing to round, so that a tie between two ways falls alike in one go and in pieces)
const LOW = 3.625, HIGH = 6.625, RISE = 0.25, STEPS = 12, TREAD = 0.417, RUN = STEPS * TREAD;
const RAIL = { high: 0.6875, thick: 0.2 };
const BANDIT = { name: 'bandit', r: 0.35, h: 1.7, drop: 0.9 };
const KNIGHT = { name: 'knight', r: 0.5, h: 2.05, drop: 0.45 };
const BODIES = [BANDIT, KNIGHT];
type Body = typeof BANDIT;
/** Where the shared edge and the flight's foot lie on the grid (cells of 1.5 m), and the whole turned by 90 degrees. */
const PLACES = [false, true].flatMap((turned) => [0.75, 1.25, 1.75].flatMap((edge) => [-2.2, -1.7, -1.2].map((foot) => ({ edge, foot, turned }))));
type Place = (typeof PLACES)[number];

/**
 * The lower deck, 4 m wide, along the edge at x = `edge`; beyond the edge the flight, up along z from z = `foot` to the higher deck, and before its foot more of
 * the lower deck: the way round the rail's end. (`turned`: x and z change places.)
 */
function stage({ edge, foot, turned }: Place, sheds = true) {
  const head = foot + RUN;
  const pt = (x: number, y: number, z: number): Vec3 => (turned ? at(z, y, x) : at(x, y, z));
  const bx = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 => (turned ? box3(z0, y0, x0, z1, y1, x1) : box3(x0, y0, z0, x1, y1, z1));
  const solids: Solid[] = [
    solid(bx(edge - 4, -1, foot - 5, edge, LOW, head)),
    solid(bx(edge, -1, foot - 5, edge + 3, LOW, foot)),
    ...Array.from({ length: STEPS }, (_, k) => solid(bx(edge, -1, foot + TREAD * k, edge + 3, LOW + RISE * (k + 1), foot + TREAD * (k + 1)))),
    solid(bx(edge - 4, -1, head, edge + 3, HIGH, head + 7)),
  ];
  // (it sheds, as every rail of the garden does: from below nobody hops onto it)
  const rail: Solid = { ...solid(bx(edge - RAIL.thick, LOW, foot, edge, LOW + RAIL.high, head), 'wood', 'rail'), ...(sheds ? { slideTop: true } : {}) };
  const world = (railed: boolean) => new PhysicsWorld(flatLevel(railed ? [...solids, rail] : solids));
  /** The higher deck; the lower one beside the second tread. */
  const up = pt(edge + 1.5, HIGH, head + 3), low = pt(edge - 1.5, LOW, foot + 1.5 * TREAD);
  /** The legs of a route that go over the place of the rail (5 cm in from its faces: the planner looks every 0.1 m), whether it stands there or not. */
  const over = (from: Vec3, route: PathResult): [Vec3, Vec3][] => {
    const pts = [from, ...(route as Vec3[])], m = 0.05, b = rail.box;
    return pts.slice(1).map((q, k): [Vec3, Vec3] => [pts[k], q]).filter(([p, q]) =>
      Array.from({ length: 201 }, (_, s) => s / 200).some((t) => {
        const x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t;
        return x > b.min.x + m && x < b.max.x - m && z > b.min.z + m && z < b.max.z - m;
      }));
  };
  return { solids, rail, world, up, low, over, pt };
}
const say = (legs: [Vec3, Vec3][]) => legs.map(([p, q]) => `(${p.x}, ${p.y}, ${p.z}) to (${q.x}, ${q.y}, ${q.z})`);
/** A rail that sheds: no leg may lead over it, from whatever tread. */
const through = (legs: [Vec3, Vec3][]) => say(legs);
/** A plain one: only those whose BOTH ends lie under its top (from the third tread, 0.75 m, one steps over a rail of 0.7 m, and from below he hops it). */
const throughPlain = (legs: [Vec3, Vec3][]) => say(legs.filter(([p, q]) => LOW + RAIL.high > Math.max(p.y, q.y) + 0.05));
const planner = (phys: PhysicsWorld, b: Body, backwards: boolean) => gentlePlanner(phys, b.r, b.h, b.drop, true, 1, backwards);
const name = (b: Body, p: Place) => `${b.name}, edge ${p.edge}, foot ${p.foot}${p.turned ? ', turned' : ''}`;
function inPieces(p: GroundPlanner, from: Vec3, to: Vec3): { route: PathResult; calls: number } {
  let route: PathResult = PENDING, calls = 0;
  while (route === PENDING && calls < 5000) route = p.path(from, to, 1, calls++ / 60);
  return { route, calls };
}


type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
it('WITHOUT', () => {
  for (const foot of [-2.2, -1.7, -1.2]) for (const men of [1, 4, 8]) {
    const place = { edge: 0.75, foot, turned: false }, S = stage(place), b = S.rail.box, q = { ...S.up, y: HIGH + 0.001 };
    const from = [[0, 0], [0, 1.2], [-1.2, 0], [-1.2, 1.2], [0, 2.4], [-1.2, 2.4], [0, 3.6], [-1.2, 3.6]].slice(0, men).map(([x, z]) => at(S.low.x + x, LOW + 0.001, S.low.z + z));
    const w = setupReal(from.map((p, i) => spawn(900 + i, p, Math.atan2(q.x - p.x, q.z - p.z))), q, flatLevel([...S.solids, S.rail]), 0, { autoRespawn: false });
    const player = w.player as unknown as Held, bandits = w.bandits();
    const hold = () => { Object.assign(player.pos, q); Object.assign(player.vel, at(0, 0, 0)); player.health.hp = player.health.max; player.health.invuln = 5; };
    hold(); w.step();
    for (const a of bandits) a.notice(w.ctx(), { ...player.pos }, 'group');
    const M = bandits.map(() => ({ up: -1, near: 0, nearMax: 0, still: 0, stillMax: 0, at: '', last: { x: 0, y: 0, z: 0 }, log: [] as string[] }));
    let worst = 0;
    for (let i = 0; i < 25 * 60; i++) {
      hold();
      if (i % 30 === 0) for (const a of bandits) a.relay(w.ctx(), { ...player.pos }, w.sim.time);
      const t0 = performance.now(); w.step(); worst = Math.max(worst, performance.now() - t0);
      bandits.forEach((a, k) => {
        const p = a.pos, m = M[k];
        if (m.up < 0 && a.view().grounded && HIGH - p.y <= 0.2 && distXZ(p, q) <= 3.5) m.up = i / 60;
        const d = Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z)), near = d <= 0.6 && p.y < HIGH - 0.5;
        m.near = near ? m.near + 1 / 60 : 0; m.nearMax = Math.max(m.nearMax, m.near);
        if (i % 15 === 0) { // (stood: less than 0.15 m in a quarter of a second, on foot below)
          const stood = near && distXZ(p, m.last) < 0.15;
          m.still = stood ? m.still + 0.25 : 0;
          if (m.still > m.stillMax) { m.stillMax = m.still; m.at = `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) until ${(i / 60).toFixed(1)}`; }
          m.last = { ...p };
        }
        if (i % 30 === 0 && i < 12 * 60) m.log.push(`${(i / 60).toFixed(1)}:(${p.x.toFixed(1)},${(p.y - LOW).toFixed(1)},${(p.z - foot).toFixed(1)})${near ? 'r' : ''}`);
      });
    }
    console.log(`[rt] WITHOUT foot ${foot}, ${men}: up after ${M.map((m) => (m.up < 0 ? 'NEVER' : m.up.toFixed(1))).join(' ')} | near the rail at most ${M.map((m) => m.nearMax.toFixed(2)).join(' ')} s | STANDING there at most ${M.map((m) => m.stillMax.toFixed(2)).join(' ')} s | longest step ${worst.toFixed(1)} ms`);
    if (men === 4 || M.some((m) => m.up < 0)) M.forEach((m, k) => { if (m.nearMax > 2 || m.up < 0) console.log(`[rt]    WITHOUT ${foot}, ${men}, no ${k}: stood ${m.stillMax.toFixed(2)} at ${m.at}; ${m.log.join(' ')}`); });
  }
}, 0);

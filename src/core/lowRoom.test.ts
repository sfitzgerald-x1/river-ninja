// LOW ROOM: up a slope under a beam, a bridge or a roof the terrain used to lift a body into the solid above it, and the next hit put it at
// that solid's far END, up to 28 m away in one step. The ground never lifts a body into something solid, a hit never puts it further back than
// where its step began, and a body inside a solid leaves it by at most its own width in a step.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from './contract';
import { box3 } from './math';
import { bodyBox, PhysicsWorld, type Body } from './physics';
import { terrainFromFn } from './terrain';
import { makeTestLevel } from './testLevel';

const DT = 1 / 60;
const RAD = Math.PI / 180;
const base = makeTestLevel();
const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'wood' });

// the ground rises toward +Z at one grade everywhere (0: flat); one terrain per slope, shared by the worlds that stand on it
const terrains = new Map<number, Level['terrain']>();
function world(deg: number, solids: Solid[]): PhysicsWorld {
  let terrain = terrains.get(deg);
  if (!terrain) terrains.set(deg, (terrain = terrainFromFn(-40, -40, 0.5, 161, 201, (_x, z) => z * Math.tan(deg * RAD))));
  return new PhysicsWorld({ ...base, terrain, solids, zones: [], rivers: [], bounds: box3(-40, -100, -40, 40, 200, 60) });
}

// what is overhead: 28 m long across the slope, 8 m of it to his left and 20 m to his right, so neither end nor middle is on his path
const NEAR = 2.03; // (its near edge; off the 0.5 m grid and off the multiples of his step)
const OVER: [name: string, depth: number, thick: number][] = [['beam', 0.5, 0.4], ['branch', 0.3, 0.3], ['roof', 6, 0.3]];
const over = (bottom: number, depth: number, thick: number): Solid => S(1, -8, bottom, NEAR, 20, bottom + thick, NEAR + depth);
const lowWorld = (deg: number, headroom: number, depth: number, thick: number): PhysicsWorld => world(deg, [over(NEAR * Math.tan(deg * RAD) + headroom, depth, thick)]);

interface Walker { w: PhysicsWorld; b: Body; grounded: boolean; k: number; jumped: number }
function walker(w: PhysicsWorld, x: number, z: number, radius = 0.35, height = 1.7): Walker {
  const r = radius * 0.9; // (feet on the highest ground under the footprint, sampled where the physics samples it)
  const y = Math.max(w.terrainHeight(x, z), w.terrainHeight(x - r, z - r), w.terrainHeight(x + r, z - r), w.terrainHeight(x - r, z + r), w.terrainHeight(x + r, z + r)) + 0.001;
  return { w, b: { pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, radius, height }, grounded: true, k: 0, jumped: -24 };
}
/** One step at the wished velocity; returns how far it went in plan. A jump is due 24 steps after the last one and is taken on the first step he stands (a flight on the flat lasts 38). */
function step(m: Walker, vx: number, vz: number, jumping = false): number {
  const { b } = m;
  const { x, z } = b.pos;
  const jump = jumping && m.grounded && m.k - m.jumped >= 24;
  if (jump) m.jumped = m.k;
  b.vel.x = vx;
  b.vel.z = vz;
  b.vel.y = jump ? 8 : m.grounded ? -1 : b.vel.y - 25 * DT;
  m.grounded = m.w.moveAndCollide(b, DT, { wasGrounded: m.grounded }).grounded;
  m.k++;
  return Math.hypot(b.pos.x - x, b.pos.z - z);
}
/** What is wrong after a step, or '' (plain comparisons: an `expect` in each of 400,000 steps would cost more than the physics). */
function wrong(m: Walker, went: number, speed: number, slack: number): string {
  const { x, y, z } = m.b.pos;
  const at = `step ${m.k - 1} at (${x.toFixed(4)}, ${y.toFixed(4)}, ${z.toFixed(4)})`;
  if (!(went <= speed * DT + slack)) return `${at}: went ${went.toFixed(3)} m in one step`;
  if (!m.w.isFree(bodyBox(m.b))) return `${at}: ${m.w.querySolids(bodyBox(m.b)).length ? 'overlaps the solid' : 'is below the ground'}`;
  return '';
}

/** Rows 1, 2 and 9: every heading, speed and gait up one slope under one solid. Lists the first fault of each case, and the cases he could not walk back from. */
function climb(deg: number, [name, depth, thick]: (typeof OVER)[number], headrooms: number[], radius: number, height: number, back: boolean): { faults: string[]; trapped: string[] } {
  const faults: string[] = [];
  const trapped: string[] = [];
  for (const headroom of headrooms) {
    const w = lowWorld(deg, headroom, depth, thick);
    for (const heading of [0, 25, 50, -50])
      for (const speed of [3, 6, 9])
        for (const jumping of [false, true]) {
          const label = `${deg}° ${name}, headroom ${headroom}, heading ${heading}°, ${speed} m/s, ${jumping ? 'jumping' : 'walking'}, radius ${radius}`;
          const m = walker(w, 0, 0, radius, height);
          let fault = '';
          for (let k = 0; k < 150; k++) {
            const went = step(m, speed * Math.sin(heading * RAD), speed * Math.cos(heading * RAD), jumping);
            fault ||= wrong(m, went, speed, 0.05);
          }
          if (fault) faults.push(`${label}: ${fault}`);
          if (!back) continue;
          const z = m.b.pos.z;
          for (let k = 0; k < 60; k++) step(m, 0, -speed);
          if (!(m.b.pos.z <= z - 1)) trapped.push(`${label}: from z ${z.toFixed(3)} back down only to ${m.b.pos.z.toFixed(3)}`);
        }
  }
  return { faults, trapped };
}

describe('low room: up a slope under something solid', () => {
  // 1 + 2 (one run serves both): 1,440 cases of 150 steps up and 60 back = 302,400 steps
  for (const deg of [10, 20, 30, 40, 48])
    for (const o of OVER)
      it(`${deg}° under a ${o[0]}: never in it, never flung along it, and he can always walk back down`, () => {
        expect(climb(deg, o, [1.71, 1.75, 1.85, 2.05], 0.35, 1.7, true)).toEqual({ faults: [], trapped: [] });
      });

  // 3: 45 cases, at most 252 steps each: under 4,000 steps
  for (const deg of [10, 20, 30, 40, 48])
    it(`${deg}°: with 2.5 m of headroom over its whole depth he walks out on the far side`, () => {
      const bad: string[] = [];
      for (const [name, depth, thick] of OVER)
        for (const speed of [3, 6, 9]) {
          const far = NEAR + depth;
          const w = world(deg, [over(far * Math.tan(deg * RAD) + 2.5, depth, thick)]); // (the ground is highest, the room least, at the far edge; at 48° his feet stand up to 0.74 m over it there: 2.44 m is the least)
          const m = walker(w, 0, 0);
          let fault = '';
          const most = Math.ceil(((far + 0.35) / (speed * DT)) * 1.5); // half as long again as the way takes
          while (m.k < most && m.b.pos.z - 0.35 <= far) {
            const went = step(m, 0, speed);
            fault ||= wrong(m, went, speed, 0.05);
          }
          if (m.b.pos.z - 0.35 <= far) fault ||= `stands at z ${m.b.pos.z.toFixed(3)}, the far edge is at ${far}`;
          if (fault) bad.push(`${deg}° ${name}, ${speed} m/s: ${fault}`);
        }
      expect(bad).toEqual([]);
    });

  // 4: 60 cases and 5 free walks of 150 steps = 9,750 steps
  for (const deg of [10, 20, 30, 40, 48])
    it(`${deg}°: along the edge of the low room he slides on`, () => {
      const cover = (w: PhysicsWorld): number => {
        const z0 = NEAR - 0.4; // (from right before the edge: a long free run-up would count as sliding)
        const m = walker(w, 0, z0);
        for (let k = 0; k < 150; k++) step(m, 6 * Math.sin(75 * RAD), 6 * Math.cos(75 * RAD));
        return Math.hypot(m.b.pos.x, m.b.pos.z - z0);
      };
      const free = cover(world(deg, []));
      expect(free).toBeGreaterThan(14); // (15 m wished: the bare slope itself holds nobody up)
      const bad: string[] = [];
      for (const [name, depth, thick] of OVER)
        for (const headroom of [1.71, 1.75, 1.85, 2.05]) {
          const way = cover(lowWorld(deg, headroom, depth, thick));
          if (!(way >= free / 2)) bad.push(`${deg}° ${name}, headroom ${headroom}: ${way.toFixed(2)} m of ${free.toFixed(2)}`);
        }
      expect(bad).toEqual([]);
    });

  // 9: 576 cases of 150 steps = 86,400 steps
  for (const deg of [20, 40])
    for (const radius of [0.45, 0.6])
      for (const o of OVER)
        it(`a bigger body (radius ${radius}, height 2) at ${deg}° under a ${o[0]}: never in it, never flung along it`, () => {
          expect(climb(deg, o, [2.05, 2.3], radius, 2, false).faults).toEqual([]);
        });
});

describe('low room: where nothing is overhead the cure never starts', () => {
  const stair: Solid[] = [];
  for (let i = 0; i < 64; i++) stair.push(S(i + 1, -6, -1, 1 + i * 0.5, 6, (i + 1) * 0.3, 1.5 + i * 0.5));
  const places: [name: string, deg: number, solids: Solid[], heading: (k: number) => number][] = [
    ['on open ground, turning', 0, [], (k) => k * 1.5],
    ['up a free slope of 30°', 30, [], () => 0],
    ['along a wall, pressed to it', 0, [S(1, 1, -1, -5, 2, 6, 45)], () => 20],
    ['up a stair of 0.3 m steps', 0, stair, () => 5],
  ];
  for (const [name, deg, solids, heading] of places)
    for (const jumping of [false, true])
      it(`${name}, ${jumping ? 'jumping' : 'walking'}: the same path to the last bit without it`, () => {
        const path = (w: PhysicsWorld): number[] => {
          const m = walker(w, 0, 0);
          const out: number[] = [];
          for (let k = 0; k < 300; k++) {
            step(m, 6 * Math.sin(heading(k) * RAD), 6 * Math.cos(heading(k) * RAD), jumping);
            out.push(m.b.pos.x, m.b.pos.y, m.b.pos.z, m.b.vel.x, m.b.vel.y, m.b.vel.z, m.grounded ? 1 : 0);
          }
          return out;
        };
        const without = world(deg, solids);
        const open = without as unknown as { lowRoom: () => void };
        expect(typeof open.lowRoom).toBe('function'); // (under another name the function below would replace nothing, and this row prove nothing)
        open.lowRoom = () => {
          throw new Error('lowRoom started where nothing is overhead');
        };
        expect(path(world(deg, solids))).toEqual(path(without));
      });
});

// SOL'S REVIEW OF #111e1ddc, with his figures: the ground is y = 0.4 x + 0.1 z, a beam 1.89 m over it, a wall or a bar to one side.
describe('low room: the axis that is kept is swept again from where the step began', () => {
  const plane = terrainFromFn(-10, -10, 0.5, 41, 41, (x, z) => 0.4 * x + 0.1 * z);
  const at = (solids: Solid[]): PhysicsWorld => new PhysicsWorld({ ...base, terrain: plane, solids, zones: [], rivers: [], bounds: box3(-10, -20, -10, 10, 20, 10) });
  for (const n of [1, 2])
    it(`${n} step${n > 1 ? 's' : ''} of 1/${60 * n} s beside a side wall: never in it, nor in the beam`, () => {
      const w = at([S(1, -2, 1.8935, -2, 2, 2.0935, 2), S(2, -2, -1, 0.4, -0.28, 3, 3)]);
      const b: Body = { pos: { x: 0, y: 0.1585, z: 0 }, vel: { x: 9, y: -1, z: 9 }, radius: 0.35, height: 1.7 };
      expect(w.isFree(bodyBox(b)), 'he starts free').toBe(true);
      for (let i = 0; i < n; i++) w.moveAndCollide(b, DT / n, { wasGrounded: true });
      expect(w.isFree(bodyBox(b)), `at ${b.pos.x.toFixed(3)}, ${b.pos.y.toFixed(4)}, ${b.pos.z.toFixed(3)}`).toBe(true);
    });
  it('a small body beside a shut bar: never in it, never through it', () => {
    const w = at([S(1, -2, 1.786, -2, 2, 1.986, 2)]);
    w.setDynamicSolids([{ ...S(9, -4, -1, 0.11, 0.04, 3, 0.16), tag: 'gate' }]);
    const b: Body = { pos: { x: 0, y: 0.046, z: 0 }, vel: { x: 10.8, y: -1, z: 10.8 }, radius: 0.1, height: 1.7 };
    for (let i = 0; i < 4; i++) {
      w.moveAndCollide(b, DT, { wasGrounded: true });
      expect(w.isFree(bodyBox(b)), `step ${i}`).toBe(true);
      expect(b.pos.x < 0.04 && b.pos.z > 0.11, `step ${i}: at ${b.pos.x.toFixed(3)}, ${b.pos.z.toFixed(3)}, beyond the bar`).toBe(false);
      Object.assign(b.vel, { x: 0, y: -1, z: 10.8 });
    }
  });
});

describe('the step taken back leaves nothing of the first try behind (reader A, with his figures)', () => {
  const up = (grade: number, solids: Solid[]) => new PhysicsWorld({ ...base, terrain: terrainFromFn(-40, -40, 0.5, 161, 161, (x) => x * grade), solids, zones: [], rivers: [], bounds: box3(-40, -100, -40, 40, 200, 40) });
  const at = (y: number, vx: number, vy: number, vz: number): Body => ({ pos: { x: 0, y, z: 0 }, vel: { x: vx, y: vy, z: vz }, radius: 0.35, height: 1.7 });
  it('0.12 m over the slope and falling: he does not count as standing, and goes on falling', () => {
    for (const vy of [-0.5, -3]) {
      const y = vy === -0.5 ? 0.3856 : 0.3256;
      const w = up(0.84, [S(1, 0.4, y + 1.702, -3, 5, y + 2.2, 3)]), b = at(y, 9, vy, 0), c = w.moveAndCollide(b, DT, { wasGrounded: false });
      const stands = Math.abs(b.pos.y - (0.84 * (b.pos.x + 0.315) + 0.001)) < 0.002;
      expect(c.grounded, `at height ${b.pos.y.toFixed(4)}`).toBe(stands);
      if (!stands) expect({ vy: b.vel.y, impact: c.impact.y }).toEqual({ vy, impact: 0 });
    }
  });
  it('rising up a slope of 48 degrees under a beam: no footing in a step that rises', () => {
    const y = 1.11 * 0.315 + 0.001, w = up(1.11, [S(1, -5, y + 1.85, -3, 5, y + 2.4, 3)]), b = at(y, 9, 8, 0);
    expect(w.moveAndCollide(b, DT, { wasGrounded: true }).grounded).toBe(false);
  });
  it('a jump into a corner with a beam only over the diagonal: along x the way is free, and he keeps the whole speed of his jump (Sol)', () => {
    const terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (x, z) => 0.4 * x + 0.1 * z);
    const w = new PhysicsWorld({ ...base, terrain, solids: [S(1, 0.4, 1.88, 0.4, 2, 2.4, 2)], zones: [], rivers: [], bounds: box3(-40, -100, -40, 40, 200, 40) });
    const b = at(0.1585, 9, 8, 9), c = w.moveAndCollide(b, DT, { wasGrounded: true });
    expect({ x: +b.pos.x.toFixed(6), z: b.pos.z, vy: b.vel.y, ceiling: c.ceiling, impact: c.impact.y }).toEqual({ x: 0.15, z: 0, vy: 8, ceiling: null, impact: 0 });
    expect(b.pos.y).toBeCloseTo(0.1585 + 8 * DT, 6);
  });
  it('a real wall under the beam: its contact once, and the speed he hit it with', () => {
    const w = up(0.5, [S(1, -5, 0.1585 + 1.702, -3, 0.39, 2.5, 3), S(2, 0.4, -3, -3, 2, 5, 3)]), b = at(0.1585, 9, -1, 6);
    const c = w.moveAndCollide(b, DT, { wasGrounded: true });
    expect(c.impact.x).toBe(9);
    expect(c.walls.filter((q) => q.normal.x === -1).map((q) => q.solid?.id ?? null)).toEqual([2]);
  });
  it('carried out over a ridge under a beam: the ground never lifts him into it', () => {
    const terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (x) => 0.35 * Math.max(0, 1 - Math.abs(x - 1) / 0.6)), beam = S(9, 0.4, 1.75, -3, 1.6, 2.2, 3);
    const w = new PhysicsWorld({ ...base, terrain, solids: [S(1, -3, -1, -3, 2, 1.6, 2), beam], zones: [], rivers: [], bounds: box3(-40, -100, -40, 40, 200, 40) });
    const b = at(0.001, 0, 0, 0);
    for (let k = 0; k < 30; k++) {
      Object.assign(b.vel, { x: 0, y: -1, z: 0 });
      w.moveAndCollide(b, DT, { wasGrounded: true });
      const under = b.pos.x + 0.35 > 0.402 && b.pos.x - 0.35 < 1.598;
      if (under) expect(b.pos.y + 1.7, `step ${k} at x ${b.pos.x.toFixed(2)}`).toBeLessThan(1.752);
    }
  });
});

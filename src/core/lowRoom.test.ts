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
/** Are his feet on or over the ground (the solids left out)? */
function footed(w: PhysicsWorld, b: Body): boolean {
  const { x, y, z } = b.pos, r = b.radius * 0.9;
  return y + 0.002 >= Math.max(w.terrainHeight(x, z), w.terrainHeight(x - r, z - r), w.terrainHeight(x + r, z - r), w.terrainHeight(x - r, z + r), w.terrainHeight(x + r, z + r));
}
/** What is wrong after a step, or '' (plain comparisons: an `expect` in each of 400,000 steps would cost more than the physics). */
function wrong(m: Walker, went: number, speed: number, slack: number, sink = 0): string {
  const { x, y, z } = m.b.pos;
  const at = `step ${m.k - 1} at (${x.toFixed(4)}, ${y.toFixed(4)}, ${z.toFixed(4)})`;
  if (!(went <= speed * DT + slack)) return `${at}: went ${went.toFixed(3)} m in one step`;
  // (`sink`: how deep his feet may be in the slope while he walks out from under an edge; in a solid he may never be)
  const up = { ...m.b, pos: { x, y: y + sink, z } };
  if (m.w.querySolids(bodyBox(m.b)).length || (sink ? !footed(m.w, up) : !m.w.isFree(bodyBox(m.b)))) return `${at}: ${m.w.querySolids(bodyBox(m.b)).length ? 'overlaps the solid' : 'is below the ground'}`;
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
            // (no farther than his own width from its edge he may walk out with his feet in the slope: `slipOut`; farther in never)
            const { x, z } = m.b.pos, out = Math.min(z + radius - NEAR, NEAR + depth - z + radius, x + radius + 8, 20 - x + radius);
            fault ||= wrong(m, went, speed, 0.05, out <= 2 * radius ? 0.15 : 0);
          }
          if (fault) faults.push(`${label}: ${fault}`);
          if (!back) continue;
          const z = m.b.pos.z;
          for (let k = 0; k < 60; k++) {
            const f = wrong(m, step(m, 0, -speed), speed, 0.05, 0.15);
            if (f) { faults.push(`${label}, on the way back: ${f}`); break; }
          }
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

describe('low room: a body that starts inside a solid', () => {
  // 5: 288 cases of 60 steps = 17,280 steps (at 9 m/s that is 9 m: from 10 m inside either end nobody can WALK to it)
  for (const along of ['x', 'z'] as const)
    it(`a hair inside a 36 m wall along ${along}: no step longer than his own, never through it or at its end`, () => {
      const into = along === 'x' ? 'z' : 'x';
      const w = world(0, [along === 'x' ? S(1, -10, -1, 0, 26, 6, 1) : S(1, 0, -1, -10, 1, 6, 26)]);
      const bad: string[] = [];
      for (const start of [0, 16]) // (either side of the wall's middle at 8: the faces are chosen by it)
        for (const hair of [0.0002, 0.0005, 0.0009])
          for (const speed of [3, 6, 9])
            for (const [a, i] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
              const v = { x: 0, z: 0 };
              v[along] = (a * speed) / Math.hypot(a, i);
              v[into] = (i * speed) / Math.hypot(a, i);
              const m = along === 'x' ? walker(w, start, -0.35 + hair) : walker(w, -0.35 + hair, start);
              let fault = '';
              for (let k = 0; k < 60; k++) {
                const went = step(m, v.x, v.z);
                const { pos } = m.b;
                if (!(went <= speed * DT + 0.01)) fault ||= `step ${k}: went ${went.toFixed(3)} m`;
                if (!(pos[into] < -0.34)) fault ||= `step ${k}: deeper in or through it, ${into} ${pos[into].toFixed(4)}`;
                if (!(pos[along] > -10 && pos[along] < 26)) fault ||= `step ${k}: at the wall's end, ${along} ${pos[along].toFixed(3)}`;
              }
              if (fault) bad.push(`${hair} m in at ${along} ${start}, ${speed} m/s, along ${a}, into ${i}: ${fault}`);
            }
      expect(bad).toEqual([]);
    });

  // 6: 12 cases of 60 steps = 720 steps
  for (const x of [8, 0, 20])
    for (const z of [1.5, 0.9, 2.2, 0.3]) // (dead centre, off it either way, and near a face)
      it(`in a wall 3 m thick at (${x}, ${z}), no wish: carried straight out on his own side, at most his own width a step, never to the wall's end`, () => {
        const w = world(0, [S(1, -10, -1, 0, 26, 6, 3)]), m = walker(w, x, z);
        let most = 0;
        for (let k = 0; k < 60; k++) most = Math.max(most, step(m, 0, 0));
        expect(most).toBeLessThanOrEqual(0.7 + 1e-6);
        expect(w.isFree(bodyBox(m.b)), `at ${m.b.pos.x}, ${m.b.pos.z}`).toBe(true);
        expect(m.b.pos.x).toBeCloseTo(x, 6);
        if (z !== 1.5) expect(m.b.pos.z < 1.5).toBe(z < 1.5);
        expect(m.b.pos.y).toBeLessThan(0.4); // (nor on its top)
      });

  // 7: 36 cases of 30 steps = 1,080 steps
  for (const side of [-1, 1])
    for (const deep of [0.05, 0.15, 0.25])
      it(`pressed ${deep} m into a 0.6 m gate leaf from ${side < 0 ? 'before' : 'behind'} it: out on the side he came from`, () => {
        const w = world(0, [S(1, -3.2, -5, 0, 3.2, 8, 0.6), S(2, -6, -5, -1, -3.2, 8, 1.6), S(3, 3.2, -5, -1, 6, 8, 1.6)]);
        for (const x of [0, 2.7]) // (in the middle, and beside a jamb)
          for (const wish of [0, 3, -3]) {
            const m = walker(w, x, side < 0 ? -0.35 + deep : 0.95 - deep);
            for (let k = 0; k < 30; k++) step(m, 0, wish);
            const label = `x ${x}, wish ${wish}, ended at z ${m.b.pos.z}`;
            expect(side < 0 ? m.b.pos.z <= -0.35 : m.b.pos.z >= 0.95, label).toBe(true);
            expect(w.isFree(bodyBox(m.b)), label).toBe(true);
          }
      });
});

// 10: a gate SHUTS on him, thicker than he is wide (the Shogun's is 1 m): 3 thicknesses, 5 places, 4 wishes, 60 steps = 3,600 steps
describe('low room: a gate that shuts on a body lets it out on its own side', () => {
  for (const thick of [0.6, 1, 3])
    it(`${thick} m thick`, () => {
      const bad: string[] = [];
      for (const at of [0.1, 0.25, 0.49, 0.75, 0.9])
        for (const wish of [0, 3, -3, 9]) {
          const w = world(0, [S(2, -6, -5, -1, -3.2, 8, thick + 1), S(3, 3.2, -5, -1, 6, 8, thick + 1)]); // (its jambs)
          const m = walker(w, 0, at * thick);
          step(m, 0, 0);
          w.setDynamicSolids([S(1, -3.2, -5, 0, 3.2, 8, thick)]);
          for (let k = 0; k < 60; k++) step(m, 0, wish);
          const { z } = m.b.pos;
          if (at < 0.5 ? z > -0.35 : z < thick + 0.35) bad.push(`at ${at} of it, wish ${wish}: ended at z ${z.toFixed(3)}`);
        }
      expect(bad).toEqual([]);
    });
});

// 8: 8 cases, 2 worlds, 300 steps = 4,800 steps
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

describe('a body trapped between the middles of overlapping solids gets out', () => {
  const H = 9 * DT;
  /** Eight headings in turn, `each` steps each; the step at which it is free (−1: never) and its longest step. */
  const roam = (w: PhysicsWorld, b: Body, each: number): { free: number; most: number } => {
    let most = 0;
    for (let k = 0; k < 8 * each; k++) {
      const a = (Math.floor(k / each) * Math.PI) / 4, { x, z } = b.pos;
      Object.assign(b.vel, { x: Math.sin(a) * 9, y: -1, z: Math.cos(a) * 9 });
      w.moveAndCollide(b, DT, { wasGrounded: true });
      most = Math.max(most, Math.hypot(b.pos.x - x, b.pos.z - z));
      if (w.isFree(bodyBox(b))) return { free: k, most };
    }
    return { free: -1, most };
  };
  const body = (x: number, z: number): Body => ({ pos: { x, y: 0.001, z }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 });
  const TWO = [S(1, -3, -1, -3, 2, 4, 2), S(2, -1, -1, -1, 1.5, 3, 1.5)];
  const ONE = [TWO[0]]; // (he is 2.35 m from its near faces, beyond the push's reach: `wayOut` carries him)
  // READER A's cases on 0f1390f1, with his figures
  it('a crate through a plain wall, he before it, the way along the wall blocked: out before the wall, never behind it', () => {
    const w = world(0, [S(1, -10, -1, 0, 10, 4, 0.6), S(2, -1, -1, -2, 1, 4, 0.7), S(3, 3, -1, -2, 4, 4, 0)]);
    for (const vx of [0, 3]) {
      const b = body(1.2, -0.2);
      let far = -Infinity;
      for (let k = 0; k < 30; k++) { Object.assign(b.vel, { x: vx, y: -1, z: 0 }); w.moveAndCollide(b, DT, { wasGrounded: true }); far = Math.max(far, b.pos.z); }
      expect(far, `walking ${vx}`).toBeLessThan(0);
      expect(w.isFree(bodyBox(b)), `at ${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}`).toBe(true);
    }
  });
  it('behind a shut bar that laps into its post: never put out in front of it through the post', () => {
    const w = world(0, [S(1, 3.2, -1, 0, 6, 4, 1.6)]);
    w.setDynamicSolids([S(900, -3.2, -1, 0, 3.3, 4, 0.1)]);
    const b = body(3.0, 0.34);
    for (let k = 0; k < 30; k++) { Object.assign(b.vel, { x: 0, y: -1, z: 0 }); w.moveAndCollide(b, DT, { wasGrounded: true }); expect(b.pos.z, `step ${k}`).toBeGreaterThan(0.05); }
  });
  it('a ceiling half a millimetre over his head does not hold him in a box', () => {
    const w = world(0, [...ONE, S(9, -3, 1.7015, -3, 2, 2.2, 2)]);
    const b = body(0, 0);
    for (let k = 0; k < 10; k++) { Object.assign(b.vel, { x: 0, y: -1, z: 0 }); w.moveAndCollide(b, DT, { wasGrounded: true }); }
    expect(w.isFree(bodyBox(b)), `at ${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}`).toBe(true);
  });
  it('1.5 m deep in a wall 5 m thick, standing still: carried out on his own side, at most his own width a step (an enemy in there never walks)', () => {
    const w = world(0, [S(1, -10, -1, 0, 10, 4, 5)]), b = body(0, 1.5);
    let most = 0, k = 0;
    for (; k < 10 && !w.isFree(bodyBox(b)); k++) {
      const { x, z } = b.pos;
      Object.assign(b.vel, { x: 0, y: -1, z: 0 });
      w.moveAndCollide(b, DT, { wasGrounded: true });
      most = Math.max(most, Math.hypot(b.pos.x - x, b.pos.z - z));
    }
    expect(w.isFree(bodyBox(b)), `at ${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)} after ${k} steps`).toBe(true);
    expect(b.pos.z).toBeLessThan(-0.3);
    expect(most).toBeLessThanOrEqual(0.7 + 1e-6);
  });
  it('in a box, a thin plain wall inside it across each way out: he stays (never through a solid he is not in)', () => {
    const w = world(0, [...ONE, S(3, 1.6, -1, -3, 1.7, 4, 2), S(4, -3, -1, 1.6, 2, 4, 1.7)]);
    const b = body(0, 0), r = roam(w, b, 40);
    expect(r.free, `at ${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}`).toBe(-1);
    expect(Math.max(b.pos.x, b.pos.z)).toBeLessThan(1.6);
  });
  /** Standing still in there for 40 steps: is he carried out, and where to? */
  const idle = (w: PhysicsWorld): { free: boolean; b: Body } => {
    const b = body(0, 0);
    for (let k = 0; k < 40; k++) { Object.assign(b.vel, { x: 0, y: -1, z: 0 }); w.moveAndCollide(b, DT, { wasGrounded: true }); }
    return { free: w.isFree(bodyBox(b)), b };
  };
  for (const tag of ['gate', 'ward', 'seal'])
    it(`in a box, a ${tag} against it at two corners: he is not carried out (nobody is brought past a shut ${tag} through what stands beside it)`, () => {
      expect(idle(world(0, ONE)).free, 'without it he is').toBe(true);
      const w = world(0, ONE);
      w.setDynamicSolids([{ ...S(910, 2, -1, 1.5, 3, 4, 2), tag }, { ...S(911, -3.5, -1, -3.5, -3, 4, -3), tag }]);
      const { free, b } = idle(w);
      expect(free, `at ${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}`).toBe(false);
      expect(Math.max(Math.abs(b.pos.x), Math.abs(b.pos.z))).toBeLessThan(0.01);
    });

  // (Sol's figures on 111e1ddc. The captain's word on 5e99f545: never across the middle of a wall, without an exception, so he stays between the
  //  two middles; the player's net fetches him)
  it('two boxes round him, their middles on either side of him: never carried across either middle', () => {
    for (let h = 0; h < 8; h++) {
      const w = world(0, TWO), b = body(0, 0), a = (h * Math.PI) / 4;
      for (let k = 0; k < 40; k++) {
        const { x, z } = b.pos;
        Object.assign(b.vel, { x: Math.sin(a) * 9, y: -1, z: Math.cos(a) * 9 });
        w.moveAndCollide(b, DT, { wasGrounded: true });
        for (const s of TWO) for (const ax of ['x', 'z'] as const) {
          const mid = (s.box.min[ax] + s.box.max[ax]) / 2, was = ax === 'x' ? x : z;
          expect((was - mid) * (b.pos[ax] - mid), `heading ${h}, step ${k}: across the middle of #${s.id} along ${ax}`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
  it('a seal wholly inside the box he is in: not pushed across it (Sol)', () => {
    const w = world(0, [S(1, -1, -1, -3, 0.2, 4, 3), { ...S(2, 0.05, -0.5, -3, 0.15, 3, 3), tag: 'seal' }]), b = body(0, 0);
    for (let k = 0; k < 30; k++) { Object.assign(b.vel, { x: 0, y: -1, z: 0 }); w.moveAndCollide(b, DT, { wasGrounded: true }); expect(b.pos.x, `step ${k}`).toBeLessThan(0.1); }
  });
  it('a way out that ends exactly on another middle does not lead across it one step later (Sol)', () => {
    const w = world(0, [S(1, -2, -1, -5, 0.348, 4, 6), S(2, -1, -1, -4, 2.4, 4, 5)]), b = body(0, 0);
    for (let k = 0; k < 30; k++) { Object.assign(b.vel, { x: 0, y: -1, z: 0 }); w.moveAndCollide(b, DT, { wasGrounded: true }); expect(b.pos.x, `step ${k}`).toBeLessThan(0.7); }
  });
  it('deep in a thick round trunk, a thin ward beyond it that he never touched: not pushed through it (Sol); without the ward he is pushed out', () => {
    const trunk: Solid = { ...S(1, -1.2, -1, -1.2, 1.2, 4, 1.2), shape: 'cylinder' };
    for (const ward of [true, false]) {
      const w = world(0, [trunk]);
      if (ward) w.setDynamicSolids([{ ...S(2, 0.82, -1, -2, 0.88, 4, 2), tag: 'ward' }]);
      const b = body(0.4, 0);
      for (let k = 0; k < 30; k++) {
        Object.assign(b.vel, { x: 3, y: -1, z: 0 });
        w.moveAndCollide(b, DT, { wasGrounded: true });
        if (ward) expect(b.pos.x, `step ${k}`).toBeLessThan(0.82);
      }
      if (!ward) expect(b.pos.x).toBeGreaterThan(1.5);
    }
  });
  it('in a round trunk and in a thin ward at once: no push, however short, takes him to the far side of the ward', () => {
    let tried = 0;
    const over: string[] = [];
    for (let R = 0.3; R <= 1.21; R += 0.15)
      for (let at = -R; at <= R + 0.3; at += 0.1)
        for (let x = at - 0.36; x <= at + 0.4; x += 0.06)
          for (const z of [0, 0.25, -0.5])
            for (const [vx, vz] of [[3, 0], [-3, 0], [0, 3], [6, -6]]) {
              const mid = at + 0.03;
              if (Math.abs(x - mid) < 0.01 || Math.hypot(x, z) > R + 0.3) continue;
              const w = world(0, [{ ...S(1, -R, -1, -R, R, 4, R), shape: 'cylinder' }]);
              w.setDynamicSolids([{ ...S(2, at, -1, -6, at + 0.06, 4, 6), tag: 'ward' }]);
              const b = body(x, z);
              tried++;
              for (let k = 0; k < 6; k++) {
                Object.assign(b.vel, { x: vx, y: -1, z: vz });
                w.moveAndCollide(b, DT, { wasGrounded: true });
                if ((b.pos.x - mid) * (x - mid) < 0) { over.push(`trunk ${R.toFixed(2)}, ward at ${at.toFixed(2)}, from ${x.toFixed(2)}, ${z}, keys ${vx}, ${vz}: step ${k} at ${b.pos.x.toFixed(3)}`); break; }
              }
            }
    console.log(`TRUNK AND WARD: ${tried} tried, ${over.length} to the far side${over.length ? ` | ${over.slice(0, 4).join(' | ')}` : ''}`);
    expect(tried).toBeGreaterThan(1000);
    expect(over).toEqual([]);
  });
  it("past a ward's free end on a short diagonal, both ends of the way free: not pushed through it (Sol)", () => {
    const w = world(0, [{ ...S(1, -1.05, -1, -1.05, 1.05, 4, 1.05), shape: 'cylinder' }]);
    w.setDynamicSolids([{ ...S(2, 1.02, -1, 0.78, 2.5, 4, 0.83), tag: 'ward' }]);
    const b = body(0.6, 0.75);
    Object.assign(b.vel, { x: 3, y: -1, z: 0 });
    w.moveAndCollide(b, DT, { wasGrounded: true });
    expect([b.pos.x, b.pos.z], 'not at (0.981, 1.191)').not.toEqual([expect.closeTo(0.9806, 3), expect.closeTo(1.1908, 3)]);
    expect(b.pos.z, 'on its own side').toBeLessThan(0.805);
  });
  it('short wards and trunks at random round a trunk: no push sweeps the body through one it was not in', () => {
    let seed = 11, tried = 0, long = 0;
    const rnd = (a: number, b: number): number => a + (b - a) * ((seed = (seed * 48271) % 2147483647) / 2147483647), through: string[] = [];
    for (let n = 0; n < 20000; n++) {
      const R = rnd(0.3, 1.5), a = rnd(0, 2 * Math.PI), d = R + rnd(-0.6, 0.8), cx = Math.cos(a) * d, cz = Math.sin(a) * d, flat = rnd(0, 1) < 0.5;
      const long2 = rnd(0.1, 1), thin = rnd(0.02, 0.15), hx = flat ? long2 : thin, hz = flat ? thin : long2, round = n % 5 === 4;
      const other: Solid = round ? { ...S(2, cx - thin * 2, -1, cz - thin * 2, cx + thin * 2, 4, cz + thin * 2), shape: 'cylinder' } : { ...S(2, cx - hx, -1, cz - hz, cx + hx, 4, cz + hz), tag: 'ward' };
      const w = world(0, [{ ...S(1, -R, -1, -R, R, 4, R), shape: 'cylinder' }]);
      w.setDynamicSolids([other]);
      const g = a + rnd(-0.8, 0.8), e = rnd(0, R + 0.45), b = body(Math.cos(g) * e, Math.sin(g) * e), h = rnd(0, 2 * Math.PI);
      /** The other solid, asked with the body `less` smaller on every side. */
      const hits = (x: number, z: number, less: number): boolean => {
        const r = 0.35 - less;
        if (!round) return x + r > other.box.min.x && x - r < other.box.max.x && z + r > other.box.min.z && z - r < other.box.max.z;
        return Math.hypot(Math.max(0, Math.abs(cx - x) - r), Math.max(0, Math.abs(cz - z) - r)) < thin * 2;
      };
      if (hits(b.pos.x, b.pos.z, 0)) continue;
      tried++;
      for (let k = 0; k < 4; k++) {
        const { x, z } = b.pos;
        Object.assign(b.vel, { x: 3 * Math.cos(h), y: -1, z: 3 * Math.sin(h) });
        w.moveAndCollide(b, DT, { wasGrounded: true });
        const dx = b.pos.x - x, dz = b.pos.z - z;
        if (Math.hypot(dx, dz) < 0.2) continue; // (a step of its own is 5 cm: this one was pushed)
        long++;
        // (6 cm of grace: the step itself goes along x, then z, and may cut a corner by that much)
        for (let q = 1; q < 40; q++) if (hits(x + (dx * q) / 40, z + (dz * q) / 40, 0.06)) { through.push(`trunk ${R.toFixed(2)}, ${round ? 'stem' : 'ward'} at ${cx.toFixed(2)}, ${cz.toFixed(2)}: ${x.toFixed(3)}, ${z.toFixed(3)} to ${b.pos.x.toFixed(3)}, ${b.pos.z.toFixed(3)}`); break; }
      }
    }
    console.log(`SWEPT: ${tried} tried, ${long} pushes over 0.2 m, ${through.length} through${through.length ? ` | ${through.slice(0, 4).join(' | ')}` : ''}`);
    expect(long).toBeGreaterThan(500);
    expect(through).toEqual([]);
  });
  // deep in a thick trunk, a thin one beside it: every push out sweeps through the thin one and is blocked
  const PAIR = (): Solid[] => [{ ...S(1, -1.05, -1, -1.05, 1.05, 4, 1.05), shape: 'cylinder' }, { ...S(2, 1.025, -1, 0.695, 1.135, 4, 0.805), shape: 'cylinder' }];
  /** How deep his footprint is in a round stem (m). */
  const deep = (s: Solid, b: Body): number => {
    const x = (s.box.min.x + s.box.max.x) / 2 - b.pos.x, z = (s.box.min.z + s.box.max.z) / 2 - b.pos.z;
    return Math.max(0, (s.box.max.x - s.box.min.x) / 2 - Math.hypot(Math.max(0, Math.abs(x) - b.radius), Math.max(0, Math.abs(z) - b.radius)));
  };
  it('deep in a thick trunk with a thin one beside it: he walks out, the overlap never grows, and never through the thin one (Sol)', () => {
    const out: number[] = [];
    for (let k = 0; k < 16; k++) {
      const [big, thin] = PAIR(), w = world(0, [big, thin]), b = body(0.6, 0.75), a = (k * Math.PI) / 8;
      let was = deep(big, b), n = 0;
      for (; n < 120 && deep(big, b) > 0.002; n++) {
        const { x, z } = b.pos;
        Object.assign(b.vel, { x: 3 * Math.cos(a), y: -1, z: 3 * Math.sin(a) });
        w.moveAndCollide(b, DT, { wasGrounded: true });
        const now = deep(big, b);
        expect(now, `${k * 22.5} degrees, step ${n}: deeper in`).toBeLessThanOrEqual(was + 1e-6);
        expect(deep(thin, b), `${k * 22.5} degrees, step ${n}: in the thin one`).toBeLessThanOrEqual(0.002);
        expect(Math.hypot(b.pos.x - x, b.pos.z - z), `${k * 22.5} degrees, step ${n}`).toBeLessThanOrEqual(0.7);
        was = now;
      }
      if (n < 120) out.push(k * 22.5);
    }
    console.log(`PAIR of trunks: out walking toward ${out.join(', ')} degrees`);
    expect(out).toContain(90); // (away from the thick one, past the thin one)
  });
  it('at random deep in a trunk with a thin trunk or ward beside it: he can walk out unless the other stands in his only way, and no overlap ever grows', () => {
    // (1 mm: the distance the sweep keeps to a face, and restores)
    let seed = 23, tried = 0, held = 0, most = 0;
    const rnd = (a: number, b: number): number => a + (b - a) * ((seed = (seed * 48271) % 2147483647) / 2147483647), bad: string[] = [], stuck: string[] = [];
    for (let n = 0; n < 1500; n++) {
      const R = rnd(0.5, 1.5), a = rnd(0, 2 * Math.PI), d = R + rnd(-0.2, 0.9), cx = Math.cos(a) * d, cz = Math.sin(a) * d, hx = rnd(0.03, 0.5), hz = rnd(0.03, 0.5), round = n % 2 === 0;
      const big: Solid = { ...S(1, -R, -1, -R, R, 4, R), shape: 'cylinder' }, other: Solid = round ? { ...S(2, cx - hx, -1, cz - hx, cx + hx, 4, cz + hx), shape: 'cylinder' } : { ...S(2, cx - hx, -1, cz - hz, cx + hx, 4, cz + hz), tag: 'ward' };
      const w = world(0, [big]);
      w.setDynamicSolids([other]);
      const g = a + rnd(-0.8, 0.8), e = rnd(0.05, R + 0.3), start = body(Math.cos(g) * e, Math.sin(g) * e);
      const inOther = (b: Body): boolean => (round ? deep(other, b) > 0.002 : b.pos.x + 0.348 > other.box.min.x && b.pos.x - 0.348 < other.box.max.x && b.pos.z + 0.348 > other.box.min.z && b.pos.z - 0.348 < other.box.max.z);
      if (deep(big, start) < 0.05 || inOther(start)) continue;
      tried++;
      let free = false;
      for (let k = 0; k < 8; k++) {
        const b = body(start.pos.x, start.pos.z), h = (k * Math.PI) / 4;
        let was = deep(big, b);
        for (let q = 0; q < 80 && was > 0.002; q++) {
          Object.assign(b.vel, { x: 3 * Math.cos(h), y: -1, z: 3 * Math.sin(h) });
          w.moveAndCollide(b, DT, { wasGrounded: true });
          const now = deep(big, b);
          most = Math.max(most, now - was);
          if (now > was + 0.0011 || inOther(b)) { bad.push(`trunk ${R.toFixed(2)}, other at ${cx.toFixed(2)}, ${cz.toFixed(2)}, from ${start.pos.x.toFixed(2)}, ${start.pos.z.toFixed(2)} toward ${k * 45}: ${was.toFixed(3)} to ${now.toFixed(3)}${inOther(b) ? ', in the other' : ''}`); break; }
          was = now;
        }
        if (was <= 0.002) free = true;
      }
      if (!free) { held++; stuck.push(`trunk ${R.toFixed(2)}, ${round ? 'stem' : 'ward'} ${cx.toFixed(2)}, ${cz.toFixed(2)} (${hx.toFixed(2)}, ${hz.toFixed(2)}), from ${start.pos.x.toFixed(2)}, ${start.pos.z.toFixed(2)}`); }
    }
    console.log(`RETREAT: ${tried} starts, ${held} held whichever way he walks${held ? `: ${stuck.slice(0, 5).join(' | ')}` : ''}; at most ${(most * 1000).toFixed(2)} mm deeper in a step; ${bad.length} deeper in or into the other${bad.length ? `: ${bad.slice(0, 4).join(' | ')}` : ''}`);
    expect(tried).toBeGreaterThan(500);
    expect(bad).toEqual([]);
    // (ONE start has the thin trunk exactly where outward is: every other way leads deeper in first. That one is for the player's safe return)
    expect(held).toBeLessThanOrEqual(1);
  });
  /** How deep the body is in a solid's plan (m; a box: on the axis where it is least deep). */
  const into = (s: Solid, x: number, z: number): number => {
    const b = s.box, dx = Math.abs((b.min.x + b.max.x) / 2 - x), dz = Math.abs((b.min.z + b.max.z) / 2 - z), hx = (b.max.x - b.min.x) / 2, hz = (b.max.z - b.min.z) / 2;
    return Math.max(0, s.shape === 'cylinder' ? hx - Math.hypot(Math.max(0, dx - 0.35), Math.max(0, dz - 0.35)) : Math.min(hx + 0.35 - dx, hz + 0.35 - dz));
  };
  it('in two trunks at once: a push out of the one is nowhere on its way deeper in the other (Sol: 10 mm, 60 mm, 0 mm)', () => {
    const thin: Solid = { ...S(2, 0.94, -1, 0.71, 1.06, 4, 0.83), shape: 'cylinder' }, w = world(0, [{ ...S(1, -1.05, -1, -1.05, 1.05, 4, 1.05), shape: 'cylinder' }, thin]), b = body(0.6, 0.75);
    Object.assign(b.vel, { x: 3, y: -1, z: 0 });
    w.moveAndCollide(b, DT, { wasGrounded: true });
    for (let q = 0; q <= 40; q++) expect(into(thin, 0.6 + ((b.pos.x - 0.6) * q) / 40, 0.75 + ((b.pos.z - 0.75) * q) / 40), `${q} of 40 of the way to ${b.pos.x.toFixed(3)}, ${b.pos.z.toFixed(3)}`).toBeLessThanOrEqual(0.0111);
  });
  it('at random in a trunk and in a trunk or a ward beside it: no step takes the body deeper into either, at its end or on its way', () => {
    let seed = 31, tried = 0, long = 0, most = 0;
    const rnd = (a: number, b: number): number => a + (b - a) * ((seed = (seed * 48271) % 2147483647) / 2147483647), bad: string[] = [];
    for (let n = 0; n < 6000; n++) {
      const R = rnd(0.4, 1.4), a = rnd(0, 2 * Math.PI), d = R + rnd(-0.3, 0.6), cx = Math.cos(a) * d, cz = Math.sin(a) * d, hx = rnd(0.03, 0.4), hz = rnd(0.03, 0.4), round = n % 2 === 0;
      const big: Solid = { ...S(1, -R, -1, -R, R, 4, R), shape: 'cylinder' }, other: Solid = round ? { ...S(2, cx - hx, -1, cz - hx, cx + hx, 4, cz + hx), shape: 'cylinder' } : { ...S(2, cx - hx, -1, cz - hz, cx + hx, 4, cz + hz), tag: 'ward' };
      const g = a + rnd(-0.6, 0.6), e = rnd(0.1, R + 0.3), x0 = Math.cos(g) * e, z0 = Math.sin(g) * e;
      if (into(big, x0, z0) < 0.01 || into(other, x0, z0) < 0.002) continue;
      const w = world(0, [big]), b = body(x0, z0), h = rnd(0, 2 * Math.PI);
      w.setDynamicSolids([other]);
      tried++;
      for (let k = 0; k < 20; k++) {
        const { x, z } = b.pos;
        Object.assign(b.vel, { x: 3 * Math.cos(h), y: -1, z: 3 * Math.sin(h) });
        w.moveAndCollide(b, DT, { wasGrounded: true });
        const dx = b.pos.x - x, dz = b.pos.z - z;
        if (Math.hypot(dx, dz) < 0.06) continue; // (its own step, or the box rule's way out: this row is about pushes)
        long++;
        for (const s of [big, other]) {
          let worst = 0;
          for (let q = 1; q <= 20; q++) worst = Math.max(worst, into(s, x + (dx * q) / 20, z + (dz * q) / 20) - into(s, x, z));
          most = Math.max(most, worst);
          // (6 cm of grace: a step goes along x, then z, and the push starts after the first)
          if (worst > 0.06) bad.push(`trunk ${R.toFixed(2)}, ${round ? 'stem' : 'ward'} ${cx.toFixed(2)}, ${cz.toFixed(2)} (${hx.toFixed(2)}, ${hz.toFixed(2)}): ${x.toFixed(3)}, ${z.toFixed(3)} to ${b.pos.x.toFixed(3)}, ${b.pos.z.toFixed(3)}: ${(worst * 1000).toFixed(0)} mm deeper in ${s === big ? 'the trunk' : 'the other'}`);
        }
      }
    }
    console.log(`IN BOTH: ${tried} starts, ${long} pushes over 6 cm, at most ${(most * 1000).toFixed(1)} mm deeper on the way; ${bad.length} over 60 mm${bad.length ? `: ${bad.slice(0, 5).join(' | ')}` : ''}`);
    expect(tried).toBeGreaterThan(300);
    expect(bad).toEqual([]);
  });
  it('leaning on a trunk asks for no new list (Sol: one more allocating lookup in every step)', () => {
    const w = world(0, [{ ...S(1, -1.05, -1, -1.05, 1.05, 4, 1.05), shape: 'cylinder' }]), b = body(-1.5, 0.2), ask = w.querySolids.bind(w);
    let asked = 0, contacts = 0;
    w.querySolids = (q) => { asked++; return ask(q); };
    for (let k = 0; k < 120; k++) {
      Object.assign(b.vel, { x: 3, y: -1, z: 0 });
      if (w.moveAndCollide(b, DT, { wasGrounded: true }).walls.length) contacts++;
      Object.assign(b.pos, { x: -1.41, z: 0.2 });
    }
    expect(contacts).toBeGreaterThan(100);
    expect(asked).toBe(0);
  });
  it('a thin ward he never touched, just past the near face of the gate he is in: not pushed through it (Sol)', () => {
    const w = world(0, []);
    w.setDynamicSolids([{ ...S(1, -2, -1, -3, 1, 4, 3), tag: 'gate' }, { ...S(2, 0.41, -1, -4, 0.51, 4, 4), tag: 'ward' }]);
    const b = body(0, 0);
    for (let k = 0; k < 30; k++) { Object.assign(b.vel, { x: 0, y: -1, z: 0 }); w.moveAndCollide(b, DT, { wasGrounded: true }); expect(b.pos.x, `step ${k}`).toBeLessThan(0.41); }
  });
  it('the same with a shut gate across the way out, on every side: he never gets past it', () => {
    const w = world(0, ONE), gates = [[-3.5, -3.5, 2.5, -3.3], [-3.5, 2.3, 2.5, 2.5], [-3.5, -3.5, -3.3, 2.5], [2.3, -3.5, 2.5, 2.5]];
    w.setDynamicSolids(gates.map(([x0, z0, x1, z1], i) => ({ ...S(900 + i, x0, -1, z0, x1, 4, z1), tag: 'gate' })));
    const b = body(0, 0);
    roam(w, b, 40);
    expect(b.pos.x > -3.3 && b.pos.x < 2.3 && b.pos.z > -3.3 && b.pos.z < 2.3, `at ${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}`).toBe(true);
  });
  // THE BAR IS 354 (the captain's word, 2026-12-23). The same 2,000 heaps, before the cure and with it: both let him out 1,538, both hold him 198,
  // only the cure lets him out 108, only the old push 156. Those 156 were all thrown more than 0.85 m in one step, 142 of them out at the far
  // side of a box, which must not happen any more: a plain wall can be a barrier too. A higher number is a new hold.
  it('2,000 heaps of two to four boxes, he anywhere in at least two of them: at most 354 hold him for good', () => {
    let seed = 7, tried = 0, most = 0;
    const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647, held: string[] = [];
    while (tried < 2000) {
      const n = 2 + Math.floor(rnd() * 3), solids: Solid[] = [];
      for (let i = 0; i < n; i++) {
        const cx = (rnd() - 0.5) * 3, cz = (rnd() - 0.5) * 3, hx = 0.2 + rnd() * 2.5, hz = 0.2 + rnd() * 2.5;
        solids.push(S(i + 1, cx - hx, -1, cz - hz, cx + hx, 3, cz + hz));
      }
      const b = body((rnd() - 0.5) * 3, (rnd() - 0.5) * 3), bb = bodyBox(b);
      if (solids.filter((s) => s.box.min.x < bb.max.x && s.box.max.x > bb.min.x && s.box.min.z < bb.max.z && s.box.max.z > bb.min.z).length < 2) continue;
      tried++;
      const from = `${b.pos.x.toFixed(3)}, ${b.pos.z.toFixed(3)}`, r = roam(world(0, solids), b, 60);
      most = Math.max(most, r.most);
      if (r.free < 0) held.push(`at ${from} in ${solids.map((s) => `[${s.box.min.x.toFixed(2)} ${s.box.min.z.toFixed(2)} ${s.box.max.x.toFixed(2)} ${s.box.max.z.toFixed(2)}]`).join(' ')}`);
    }
    console.log(`HEAPS ${tried} tried, ${held.length} never out, longest step ${most.toFixed(2)} m | ${held.slice(0, 6).join(' | ')}`);
    expect(most).toBeLessThanOrEqual(0.7 + H + 1e-6);
    expect(held.length).toBeLessThanOrEqual(354);
  }, 60_000);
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

// THE FIRST BRIDGE'S RAIL (seed 1, traced on a3f5e355): 0.3 m past the deck with nothing under it. He stood under it with 1 cm to spare, the deck at his back,
// and could not even walk straight away from the bridge, because the ground rises there too.
describe('low room: out from under a low edge', () => {
  /** the deck behind him, its rail over him, `spare` over his head, the ground rising the way he wants to go */
  const underRail = (deg: number, spare: number): Walker => {
    const y = walker(world(deg, []), 0, 0.351).b.pos.y;
    return walker(world(deg, [S(1, -20, y + 1.7 + spare, 0, 30, y + 2.6 + spare, 0.3), S(2, -20, -30, -4, 30, y + 1.35, 0)]), 0, 0.351);
  };
  for (const deg of [3, 6, 10, 15, 20, 25])
    it(`${deg}°: walks out, uphill and slantwise, his head never in the rail, his feet at most 15 cm in the slope`, () => {
      const bad: string[] = [];
      for (const spare of [0.002, 0.01, 0.05])
        for (const heading of [0, 50, -50])
          for (const speed of [3, 6, 9]) {
            const m = underRail(deg, spare), label = `${spare} m spare, heading ${heading}°, ${speed} m/s`;
            let fault = '';
            for (let k = 0; k < 40; k++) fault ||= wrong(m, step(m, speed * Math.sin(heading * RAD), speed * Math.cos(heading * RAD)), speed, 0.05, 0.15);
            if (fault) bad.push(`${label}: ${fault}`);
            if (!(m.b.pos.z > 0.66)) bad.push(`${label}: held at z ${m.b.pos.z.toFixed(3)}`);
            else if (!m.w.isFree(bodyBox(m.b)) || !m.grounded) bad.push(`${label}: out, but not standing on the ground`);
          }
      expect(bad).toEqual([]);
    });
  it('stops half way out: stays where he is, on his feet, and walks on from there', () => {
    const m = underRail(15, 0.01);
    step(m, 0, 6);
    step(m, 0, 6);
    const { x, y, z } = m.b.pos;
    expect(z).toBeGreaterThan(0.5);
    expect(footed(m.w, m.b), 'his feet are in the slope there').toBe(false);
    for (let k = 0; k < 60; k++) step(m, 0, 0);
    expect(Math.hypot(m.b.pos.x - x, m.b.pos.y - y, m.b.pos.z - z)).toBeLessThan(0.002);
    expect(m.grounded).toBe(true);
    for (let k = 0; k < 20; k++) step(m, 0, 6);
    expect(m.b.pos.z).toBeGreaterThan(0.66);
    expect(m.w.isFree(bodyBox(m.b))).toBe(true);
  });
  it('turns round half way out: walks back in under the rail, his feet out of the slope again', () => {
    const m = underRail(15, 0.01);
    step(m, 0, 6);
    step(m, 0, 6);
    expect(footed(m.w, m.b), 'his feet are in the slope there').toBe(false);
    let fault = '';
    for (let k = 0; k < 20; k++) fault ||= wrong(m, step(m, 0, -6), 6, 0.05, 0.15);
    expect(fault).toBe('');
    expect(m.b.pos.z).toBeLessThan(0.36);
    expect(m.w.isFree(bodyBox(m.b))).toBe(true);
  });
  it('CONTROL: along the rail, where it brings him no nearer to its edge, he is held as before', () => {
    // (the ground rises along the rail: the slope's +Z is the rail's length here)
    const w0 = world(15, []), y = walker(w0, 0.351, 0).b.pos.y;
    const m = walker(world(15, [S(1, 0, y + 1.71, -20, 0.3, y + 2.6, 30), S(2, -4, -30, -20, 0, y + 1.35, 30)]), 0.351, 0);
    let fault = '';
    for (let k = 0; k < 60; k++) fault ||= wrong(m, step(m, 0, 6), 6, 0.05);
    expect(fault).toBe('');
    expect(m.b.pos.z).toBeLessThan(0.1);
    for (let k = 0; k < 20; k++) step(m, 6, 0);
    expect(m.b.pos.x, 'and sideways he walks out').toBeGreaterThan(0.66);
  });
});

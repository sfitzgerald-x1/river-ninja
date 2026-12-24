// @ts-nocheck
// COUNTER-CHECK, never to be merged: twoFloors on the planner of 25476c48, which takes the highest top: the rows under a roof have to be red, all others green.
// A planner with two floors a cell (groundPath.ts, `floors` 2): a deck over ground that can be walked on, a ruined tower's floor or a raised path,
// is reached by its stair and left by it, and being under it is not being on it. With one floor nothing is different.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { gentlePlanner, GRID, type GroundPlanner, PENDING, type PathResult } from './zzGroundPathHigh';
import { at, flatLevel, solid } from './testkit';

const TOP = 4.5, RISE = 0.25, STEPS = 18;
/** The blue knight, and a bandit. */
const BODIES = [
  { name: 'knight', r: 0.5, h: 2.05, drop: 0.45 },
  { name: 'bandit', r: 0.35, h: 1.7, drop: 0.9 },
];
type Body = (typeof BODIES)[number];
const SPOTS = [0, 0.3, 0.6, 0.9, 1.2].flatMap((x) => [0, 0.3, 0.6, 0.9, 1.2].map((z): [number, number] => [x, z]));
const planner = (phys: PhysicsWorld, b: Body, floors: 1 | 2 = 2) => gentlePlanner(phys, b.r, b.h, b.drop, true, floors);

/** `n` steps of `tread` m, 3 m wide, up along z from z = `foot` (`dir` 1) or down to it from smaller z (`dir` -1). */
const stair = (ox: number, foot: number, tread: number, dir: 1 | -1 = 1, n = STEPS) =>
  Array.from({ length: n }, (_, k) => {
    const a = foot + dir * tread * k, b = foot + dir * tread * (k + 1);
    return solid(box3(ox - 1.5, -1, Math.min(a, b), ox + 1.5, RISE * (k + 1), Math.max(a, b)), 'stone');
  });
const footprint = (steps: { box: Box3 }[]): Box3 =>
  box3(steps[0].box.min.x, 0, Math.min(...steps.map((s) => s.box.min.z)), steps[0].box.max.x, TOP, Math.max(...steps.map((s) => s.box.max.z)));

/** The ruined tower: a floor 0.4 m thick over open ground, 8 x 8 m, and the stair up to its edge at z = `head`. */
function tower(ox: number, oz: number) {
  const steps = stair(ox, oz, 0.417), head = oz + 0.417 * STEPS;
  const solids = [...steps, solid(box3(ox - 4, TOP - 0.4, head, ox + 4, TOP, head + 8), 'stone')];
  return { solids, stairs: [footprint(steps)], head, lawn: at(ox, 0, oz - 4), up: at(ox, TOP, head + 3), under: at(ox, 0, head + 3) };
}
/** The raised path: 4 m wide, 24 m long, open all round; with a stair at each end, or none. */
function raised(ox: number, oz: number, stairs = true) {
  const deck = solid(box3(ox - 2, TOP - 0.4, oz - 12, ox + 2, TOP, oz + 12), 'stone'), run = 0.433 * STEPS;
  const both = stairs ? [stair(ox, oz - 12 - run, 0.433), stair(ox, oz + 12 + run, 0.433, -1)] : [];
  return { solids: [deck, ...both.flat()], stairs: both.map(footprint) };
}

const THICK = 0.3, ROOM = 2.6;
/** A solid roof over the rectangle, its underside `room` over the floor at `y`, on four posts at its corners (or on none). */
function roof(x0: number, z0: number, x1: number, z1: number, y = TOP, room = ROOM, posts = true) {
  const under = y + room, slab = solid(box3(x0, under, z0, x1, under + THICK, z1), 'stone');
  if (!posts) return [slab];
  return [slab, ...[x0, x1 - THICK].flatMap((x) => [z0, z1 - THICK].map((z) => solid(box3(x, y, z, x + THICK, under, z + THICK), 'wood')))];
}
/** The heights a route goes between, lowest and highest. */
const span = (route: PathResult): [number, number] => {
  const ys = (route as Vec3[]).map((q) => q.y);
  return [Math.min(...ys), Math.max(...ys)];
};

/** What is wrong with a route: none found, a jump from floor to floor, or a rise with no stair to it. '' = nothing. */
function fault(from: Vec3, route: PathResult, stairs: Box3[]): string {
  if (!Array.isArray(route)) return `no route (${JSON.stringify(route)})`;
  const pts = [from, ...route];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], dy = Math.abs(b.y - a.y);
    const leg = `(${a.x}, ${a.y}, ${a.z}) to (${b.x}, ${b.y}, ${b.z})`;
    if (dy > 1.6 + 1e-6) return `a jump of ${dy}: ${leg}`;
    if (dy <= 0.4 + 1e-6) continue;
    const onStair = Array.from({ length: 21 }, (_, s) => s / 20).some((t) => {
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      return stairs.some((s) => x >= s.min.x && x <= s.max.x && z >= s.min.z && z <= s.max.z);
    });
    if (!onStair) return `no stair: ${leg}`;
  }
  return '';
}
/** The same question, a step of 1/60 s at a time, until it is answered. */
function inPieces(p: GroundPlanner, from: Vec3, to: Vec3, t0 = 0): { route: PathResult; calls: number } {
  let route: PathResult = PENDING, calls = 0;
  while (route === PENDING && calls < 5000) route = p.path(from, to, 1, t0 + calls++ / 60);
  return { route, calls };
}

describe('groundPath: two floors a place', () => {
  // RED with one floor a cell: the ground under the tower's floor is all the planner knows of it.
  it('the tower: up and down with two floors, refused both ways with one', () => {
    for (const [ox, oz] of SPOTS) {
      const T = tower(ox, oz), phys = new PhysicsWorld(flatLevel(T.solids));
      for (const b of BODIES) {
        const p = planner(phys, b), one = planner(phys, b, 1), where = `${b.name} at ${ox}, ${oz}`;
        expect(fault(T.lawn, p.path(T.lawn, T.up, 1), T.stairs), `up, ${where}`).toBe('');
        expect(fault(T.up, p.path(T.up, T.lawn, 1), T.stairs), `down, ${where}`).toBe('');
        expect([one.path(T.lawn, T.up, 1), one.path(T.up, T.lawn, 1)], `one floor, ${where}`).toEqual([null, null]);
      }
    }
  }, 120_000);

  it('the raised path: up onto its middle, down to the lawn right under its edge, and along it from end to end', () => {
    for (const [ox, oz] of SPOTS) {
      const R = raised(ox, oz), phys = new PhysicsWorld(flatLevel(R.solids));
      const lawn = at(ox + 8, 0, oz), middle = at(ox, TOP, oz), edge = at(ox + 2, 0, oz + 3), south = at(ox, TOP, oz - 11), north = at(ox, TOP, oz + 11);
      for (const b of BODIES) {
        const p = planner(phys, b), where = `${b.name} at ${ox}, ${oz}`;
        expect(fault(lawn, p.path(lawn, middle, 1), R.stairs), `up, ${where}`).toBe('');
        expect(fault(middle, p.path(middle, edge, 1), R.stairs), `down, ${where}`).toBe('');
        const along = p.path(south, north, 1);
        expect(fault(south, along, R.stairs), `along, ${where}`).toBe('');
        expect(Math.min(...(along as Vec3[]).map((q) => q.y)), `along, ${where}: it stays up`).toBeGreaterThan(TOP - 0.1);
      }
    }
  }, 120_000);

  // (the garden's tower and spring's walk, 24 Dec: a floor at 10.5 m, and a flight that begins on one deck and ends on a higher one, the lane under it open)
  it('a floor 10.5 m up over open ground: up and down', () => {
    for (const [ox, oz] of SPOTS) {
      const steps = stair(ox, oz, 0.417, 1, 42), head = oz + 0.417 * 42, high = RISE * 42;
      const phys = new PhysicsWorld(flatLevel([...steps, solid(box3(ox - 4, high - 0.4, head, ox + 4, high, head + 8), 'stone')]));
      const stairs = [{ min: at(ox - 1.5, 0, oz), max: at(ox + 1.5, high, head) } as Box3], lawn = at(ox, 0, oz - 4), up = at(ox, high, head + 3);
      for (const b of BODIES) {
        const p = planner(phys, b), where = `${b.name} at ${ox}, ${oz}`;
        expect(fault(lawn, p.path(lawn, up, 1), stairs), `up, ${where}`).toBe('');
        expect(fault(up, p.path(up, lawn, 1), stairs), `down, ${where}`).toBe('');
      }
    }
  }, 120_000);
  it('two stages, 3.6 and 6.6 m, a flight over an open lane between them: from the lawn to the higher one and back, and along the lane under the flight', () => {
    for (const [ox, oz] of SPOTS) {
      const T = 0.417, MID = 3.6, TOP2 = 6.6, z1 = oz + 15 * T, z2 = z1 + 8, z3 = z2 + 12 * T;
      const first = Array.from({ length: 15 }, (_, k) => solid(box3(ox - 1.5, -1, oz + T * k, ox + 1.5, (MID / 15) * (k + 1), oz + T * (k + 1)), 'stone'));
      const flight = Array.from({ length: 12 }, (_, k) => solid(box3(ox - 1.5, MID + RISE * (k + 1) - 0.35, z2 + T * k, ox + 1.5, MID + RISE * (k + 1), z2 + T * (k + 1)), 'wood'));
      const phys = new PhysicsWorld(flatLevel([...first, solid(box3(ox - 2, MID - 0.35, z1, ox + 2, MID, z2), 'wood'), ...flight, solid(box3(ox - 2, TOP2 - 0.35, z3, ox + 2, TOP2, z3 + 8), 'wood')]));
      const stairs = [box3(ox - 1.5, 0, oz, ox + 1.5, MID, z1), box3(ox - 1.5, MID, z2, ox + 1.5, TOP2, z3)];
      const lawn = at(ox, 0, oz - 4), up = at(ox, TOP2, z3 + 4), z = z2 + 6 * T, west = at(ox - 8, 0, z), east = at(ox + 8, 0, z);
      for (const b of BODIES) {
        const p = planner(phys, b), where = `${b.name} at ${ox}, ${oz}`;
        expect(fault(lawn, p.path(lawn, up, 1), stairs), `up, ${where}`).toBe('');
        expect(fault(up, p.path(up, lawn, 1), stairs), `down, ${where}`).toBe('');
        const lane = p.path(west, east, 1);
        expect(fault(west, lane, []), `the lane, ${where}`).toBe('');
        expect(Math.max(...(lane as Vec3[]).map((q) => q.y)), `the lane, ${where}: it stays down`).toBeLessThan(1);
        expect((lane as Vec3[]).some((q) => Math.abs(q.x - ox) < 1.5), `the lane, ${where}: under the flight, not round it`).toBe(true);
      }
    }
  }, 120_000);

  it('under is not on: no stair, no way up or down; the way to a place under the deck stays on the ground', () => {
    for (const [ox, oz] of SPOTS) {
      const phys = new PhysicsWorld(flatLevel(raised(ox, oz, false).solids));
      const lawn = at(ox + 8, 0, oz), on = at(ox, TOP, oz), under = at(ox, 0, oz);
      for (const b of BODIES) {
        const p = planner(phys, b), where = `${b.name} at ${ox}, ${oz}`;
        expect([p.path(lawn, on, 1), p.path(under, on, 1), p.path(on, under, 1)], where).toEqual([null, null, null]);
        const route = p.path(lawn, under, 1);
        expect(fault(lawn, route, []), where).toBe('');
        expect(Math.max(...(route as Vec3[]).map((q) => q.y)), where).toBeLessThan(1);
      }
    }
  }, 120_000);

  it('a low ceiling: no way under a slab at 1.5 m, one under a slab at 4.5 m', () => {
    for (const [ox, oz] of SPOTS)
      for (const h of [1.5, TOP]) {
        const phys = new PhysicsWorld(flatLevel([solid(box3(ox - 4, h, oz - 4, ox + 4, h + 0.4, oz + 4), 'stone')]));
        for (const b of BODIES) {
          const from = at(ox + 9, 0, oz), route = planner(phys, b).path(from, at(ox, 0, oz), 1), where = `${b.name}, slab at ${h}, ${ox}, ${oz}`;
          if (h === TOP) expect(fault(from, route, []), where).toBe('');
          else expect(route, where).toBeNull();
        }
      }
  }, 120_000);

  it('in pieces: the way found a step at a time is the one found in one go', () => {
    for (const [ox, oz] of SPOTS) {
      const T = tower(ox, oz), world = () => new PhysicsWorld(flatLevel(T.solids));
      for (const b of BODIES)
        for (const [from, to] of [[T.lawn, T.up], [T.up, T.lawn]]) {
          const where = `${b.name} at ${ox}, ${oz}, from y ${from.y}`;
          const whole = planner(world(), b).path(from, to, 1), cut = inPieces(planner(world(), b), from, to);
          expect(cut.calls, where).toBeGreaterThan(1);
          expect(Array.isArray(whole), where).toBe(true);
          expect(cut.route, where).toEqual(whole);
        }
    }
  }, 120_000);

  it('a goal that comes down from the deck to the ground under it in mid-search is a new question', () => {
    const T = tower(0.3, 0.6), world = () => new PhysicsWorld(flatLevel(T.solids));
    for (const b of BODIES) {
      const p = planner(world(), b);
      for (let k = 0; k < 3; k++) expect(p.path(T.lawn, T.up, 1, k / 60), b.name).toBe(PENDING);
      const whole = planner(world(), b).path(T.lawn, T.under, 1);
      expect(Array.isArray(whole), b.name).toBe(true);
      expect(inPieces(p, T.lawn, T.under, 3 / 60).route, b.name).toEqual(whole);
    }
  });

  it('a gate shut across the head of the stair refuses the way; opened again, it is found', () => {
    for (const [ox, oz] of SPOTS) {
      const T = tower(ox, oz), phys = new PhysicsWorld(flatLevel(T.solids));
      // (as wide as the floor, so that there is no way round its ends)
      const gate = { id: 7901, box: box3(ox - 4.2, TOP - 0.4, T.head, ox + 4.2, TOP + 3, T.head + 0.3), material: 'wood' as const, tag: 'gate' };
      for (const b of BODIES) {
        const p = planner(phys, b), where = `${b.name} at ${ox}, ${oz}`;
        const ways = () => [p.path(T.lawn, T.up, 1), p.path(T.up, T.lawn, 1)];
        const open = ways();
        expect(open.map((r) => Array.isArray(r)), `open, ${where}`).toEqual([true, true]);
        phys.setDynamicSolids([gate]);
        expect(ways(), `shut, ${where}`).toEqual([null, null]);
        phys.setDynamicSolids([]);
        expect(ways(), `open again, ${where}`).toEqual(open);
      }
    }
  }, 120_000);

  it('look: the floor nearest to the height asked for, and the first one without it', () => {
    for (const [ox, oz] of SPOTS) {
      const phys = new PhysicsWorld(flatLevel(raised(ox, oz).solids)), i = Math.round(ox / GRID.cell), j = Math.round(oz / GRID.cell);
      const [two, one] = [planner(phys, BODIES[1]), planner(phys, BODIES[1], 1)];
      expect([undefined, 0, 2, 3, TOP].map((y) => two.look(i, j, 0, y)?.y), `${ox}, ${oz}`).toEqual([0, 0, 0, TOP, TOP]);
      expect(one.look(i, j, 0, TOP)?.y, `one floor, ${ox}, ${oz}`).toBe(0);
    }
  });

  // (the garden's new tower: a solid roof over each floor. RED while the highest top over a place was its second floor)
  it('under a roof: up and down as without it, and never on the roof; the roof itself is no goal and no start', () => {
    for (const [ox, oz] of SPOTS) {
      const T = tower(ox, oz), phys = new PhysicsWorld(flatLevel([...T.solids, ...roof(ox - 4, T.head, ox + 4, T.head + 8)]));
      const on = at(ox, TOP + ROOM + THICK, T.head + 3);
      for (const b of BODIES) {
        const p = planner(phys, b), where = `${b.name} at ${ox}, ${oz}`;
        for (const [from, to] of [[T.lawn, T.up], [T.up, T.lawn]]) {
          const route = p.path(from, to, 1);
          expect(fault(from, route, T.stairs), `from y ${from.y}, ${where}`).toBe('');
          expect(span(route)[1], `from y ${from.y}, ${where}: not over the floor`).toBeLessThan(TOP + 0.01);
        }
        for (const from of [T.lawn, T.up]) {
          expect(p.path(from, on, 1), `onto the roof from y ${from.y}, ${where}`).toBeNull();
          expect(p.lastExpanded, `onto the roof from y ${from.y}, ${where}: at once`).toBeLessThan(10);
        }
        for (const to of [T.lawn, T.up]) {
          expect(p.path(on, to, 1), `off the roof to y ${to.y}, ${where}`).toBeNull();
          expect(p.lastExpanded, `off the roof to y ${to.y}, ${where}: at once`).toBeLessThan(10);
        }
      }
    }
  }, 120_000);

  it('a roof over half the floor: from the open half into the covered one and back, on the floor', () => {
    for (const [ox, oz] of SPOTS) {
      const T = tower(ox, oz), phys = new PhysicsWorld(flatLevel([...T.solids, ...roof(ox, T.head, ox + 4, T.head + 8)]));
      const open = at(ox - 2.5, TOP, T.head + 4), covered = at(ox + 2.5, TOP, T.head + 4);
      for (const b of BODIES)
        for (const [from, to] of [[open, covered], [covered, open]]) {
          const route = planner(phys, b).path(from, to, 1), where = `${b.name} at ${ox}, ${oz}, from x ${from.x}`;
          expect(fault(from, route, []), where).toBe('');
          expect(span(route)[0], where).toBeGreaterThan(TOP - 0.01);
          expect(span(route)[1], where).toBeLessThan(TOP + 0.01);
        }
    }
  }, 120_000);

  it("a roof over the stair's upper half and the floor's edge: the stair is found, up and down", () => {
    for (const [ox, oz] of SPOTS) {
      const T = tower(ox, oz), phys = new PhysicsWorld(flatLevel([...T.solids, ...roof(ox - 2, oz + (T.head - oz) / 2, ox + 2, T.head + 2, TOP, ROOM, false)]));
      for (const b of BODIES)
        for (const [from, to] of [[T.lawn, T.up], [T.up, T.lawn]]) {
          const route = planner(phys, b).path(from, to, 1), where = `${b.name} at ${ox}, ${oz}, from y ${from.y}`;
          expect(fault(from, route, T.stairs), where).toBe('');
          expect(span(route)[1], where).toBeLessThan(TOP + 0.01);
        }
    }
  }, 120_000);

  it('a roof 1.5 m over the floor: nobody goes under it', () => {
    for (const [ox, oz] of SPOTS) {
      const T = tower(ox, oz), phys = new PhysicsWorld(flatLevel([...T.solids, ...roof(ox - 4, T.head, ox + 4, T.head + 8, TOP, 1.5)]));
      for (const b of BODIES) {
        const p = planner(phys, b);
        expect([p.path(T.lawn, T.up, 1), p.path(T.up, T.lawn, 1)], `${b.name} at ${ox}, ${oz}`).toEqual([null, null]);
      }
    }
  }, 120_000);

  it('a roof over open ground, no floor between: the way under it stays on the ground', () => {
    for (const [ox, oz] of SPOTS) {
      const phys = new PhysicsWorld(flatLevel(roof(ox - 4, oz - 4, ox + 4, oz + 4, 0)));
      const west = at(ox - 9, 0, oz), east = at(ox + 9, 0, oz), under = at(ox, 0, oz);
      for (const b of BODIES)
        for (const to of [east, under]) {
          const route = planner(phys, b).path(west, to, 1), where = `${b.name} at ${ox}, ${oz}, to x ${to.x}`;
          expect(fault(west, route, []), where).toBe('');
          expect(span(route)[1], where).toBeLessThan(0.01);
          expect((route as Vec3[]).some((q) => Math.abs(q.x - ox) < 3 && Math.abs(q.z - oz) < 4), `${where}: under it, not round it`).toBe(true);
        }
    }
  }, 120_000);

  it('posts on a roofed deck, in the middle of a cell: the way along it is found and stays on the deck', () => {
    for (const [ox, oz] of SPOTS)
      for (const sunk of [0, 0.2]) { // (standing on the deck, and let into it: then the deck is hidden inside the post)
        const h = THICK / 2;
        const posts = [-9, -6, -3, 0, 3, 6, 9].map((d) => solid(box3(ox - h, TOP - sunk, oz + d - h, ox + h, TOP + ROOM, oz + d + h), 'wood'));
        const phys = new PhysicsWorld(flatLevel([...raised(ox, oz, false).solids, ...posts, ...roof(ox - 2, oz - 12, ox + 2, oz + 12, TOP, ROOM, false)]));
        const south = at(ox, TOP, oz - 10.5), north = at(ox, TOP, oz + 10.5);
        for (const b of BODIES)
          for (const [from, to] of [[south, north], [north, south]]) {
            const route = planner(phys, b).path(from, to, 1), where = `${b.name} at ${ox}, ${oz}, posts sunk ${sunk}, from z ${from.z}`;
            expect(fault(from, route, []), where).toBe('');
            expect(span(route)[0], where).toBeGreaterThan(TOP - 0.01);
            expect(span(route)[1], where).toBeLessThan(TOP + 0.01);
          }
      }
  }, 120_000);

  it('one floor is untouched: the same places and the same searches with `floors` 1 as without it', () => {
    const T = tower(8, 4);
    const level = (): Level => ({
      ...flatLevel(
        [
          ...T.solids,
          ...stair(-12, 2, 0.417, 1, 8), // a stair up to a solid block, 2 m high
          solid(box3(-16, -1, 2 + 0.417 * 8, -8, 2, 13), 'stone'),
          solid(box3(-2, -0.4, -15, 2, 0, -8)), // the bridge
          solid(box3(-6, 0, -4, 6, 3, -3.7), 'stone'), // the wall
        ],
        [],
        (_x, z) => (z > -14 && z < -9 ? -2 : 0),
      ),
      rivers: [{ points: [{ x: -60, y: -11.5 }, { x: 60, y: -11.5 }], widths: [5, 5], surfaceY: [-1.6, -1.6], flow: 0 }],
    });
    const block = at(-12, 2, 9);
    const routes: [Vec3, Vec3, boolean][] = [
      [at(0, 0, -19), at(0, 0, -6), true], // over the bridge
      [at(0, 0, -6), at(0, 0, 0), true], // round the wall
      [at(-12, 0, -2), block, true],
      [block, at(-12, 0, -2), true],
      [T.lawn, T.up, false], // the tower: still no way for one floor
    ];
    for (const b of BODIES) {
      const [one, plain, two] = [planner(new PhysicsWorld(level()), b, 1), gentlePlanner(new PhysicsWorld(level()), b.r, b.h, b.drop, true), planner(new PhysicsWorld(level()), b)];
      let seconds = 0;
      for (let i = -14; i <= 14; i++)
        for (let j = -14; j <= 14; j++) {
          const where = `${b.name}, cell ${i}, ${j}`;
          expect(one.cell(i, j), where).toEqual(plain.cell(i, j));
          // …and of two floors the first is that same one (compared as the store has them: a first answer of one floor is unrounded)
          two.cell(i, j);
          expect(two.cell(i, j), where).toEqual(plain.cell(i, j));
          if (two.look(i, j, 100 + (i + 14) * 29 + j, TOP)!.y !== plain.cell(i, j).y) seconds++;
        }
      expect(seconds, `${b.name}: second floors, on the tower`).toBeGreaterThan(0);
      expect(one.stats()).toEqual(plain.stats());
      for (const [from, to, found] of routes) {
        const where = `${b.name}, (${from.x}, ${from.z}) to (${to.x}, ${to.z})`;
        const a = one.path(from, to, 1), c = plain.path(from, to, 1);
        expect(Array.isArray(c), where).toBe(found);
        expect(a, where).toEqual(c);
        expect(one.lastExpanded, where).toBe(plain.lastExpanded);
        expect(one.lastExpanded, where).toBeGreaterThan(0);
      }
      expect(one.stats()).toEqual(plain.stats());
    }
  }, 120_000);
});

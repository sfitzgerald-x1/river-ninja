// A FLIGHT BUILT OF SLABS ONE ON THE OTHER (groundPath.ts, `openAbove`): all of them end in one side wall, and inside it lies a "floor" every 0.25 m. The planner's
// look for a stair climbed them, and gave ways up a wall of 1.4 m (the garden's walk; a body that walked them stood at it).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { type Body, PhysicsWorld } from '../../core/physics';
import { gentlePlanner, type GroundPlanner } from './groundPath';
import { at, flatLevel, solid } from './testkit';

const BODIES = [
  { name: 'bandit', r: 0.35, h: 1.7, drop: 0.9 },
  { name: 'berserker', r: 0.42, h: 1.9, drop: 1.9 },
  { name: 'knight', r: 0.5, h: 2.05, drop: 0.45 },
];
type Size = (typeof BODIES)[number];
const STEPS = 15, RISE = 0.24, TREAD = 0.42, TOP = STEPS * RISE;
/** How the flight lies on the grid (cells of 1.5 m). */
const PLACES = [0, 0.5, 1].flatMap((x) => [0, 0.5, 1].map((z) => ({ x, z })));
type Place = (typeof PLACES)[number];

/** 15 slabs from the lawn, each to the deck: up along +x from `x`, 3 m wide round `z`; then a deck of 4 m. */
function flight({ x, z }: Place) {
  const end = x + STEPS * TREAD;
  const solids: Solid[] = [
    ...Array.from({ length: STEPS }, (_, k) => solid(box3(x + TREAD * k, -0.6, z - 1.5, end, RISE * (k + 1), z + 1.5))),
    solid(box3(end, -0.6, z - 2, end + 4, TOP, z + 2)),
  ];
  return { phys: new PhysicsWorld(flatLevel(solids)), beside: at(x + 4, 0, z + 3.5), foot: at(x - 3, 0, z), deck: at(end + 2, TOP, z), end };
}
const planner = (phys: PhysicsWorld, b: Size) => gentlePlanner(phys, b.r, b.h, b.drop, true);
/** …the same without the look above the floor: the control. In a world of its own (planners of one shape and world share what they have looked at). */
const blind = (phys: PhysicsWorld, b: Size): GroundPlanner => Object.assign(planner(phys, b), { openAbove: () => true }) as unknown as GroundPlanner;
const way = (p: GroundPlanner, from: Vec3, to: Vec3): Vec3[] => {
  const r = p.path(from, to, 1);
  expect(Array.isArray(r), 'a way').toBe(true);
  return [from, ...(r as Vec3[])];
};
/** The legs that go up by more than a step across the flight's side wall. */
const wall = (pts: Vec3[], { x, z }: Place, end: number) =>
  pts.slice(1).map((q, k): [Vec3, Vec3] => [pts[k], q]).filter(([p, q]) => {
    for (const side of [z - 1.5, z + 1.5]) {
      if ((p.z - side) * (q.z - side) >= 0) continue;
      const over = p.x + ((q.x - p.x) * (side - p.z)) / (q.z - p.z);
      if (over > x + TREAD * 2 && over < end && q.y - p.y > 0.5) return true;
    }
    return false;
  });
/** A body of that size walks the points one after the other, no jump: does it get to the end? */
function walked(phys: PhysicsWorld, pts: Vec3[], b: Size): boolean {
  const body: Body = { pos: { ...pts[0], y: pts[0].y + 0.01 }, vel: { x: 0, y: 0, z: 0 }, radius: b.r, height: b.h };
  let grounded = true;
  for (const q of pts.slice(1)) {
    for (let t = 0; distXZ(body.pos, q) > 0.35; t++) {
      if (t > 60 * 4) return false;
      const d = distXZ(body.pos, q);
      body.vel.x = ((q.x - body.pos.x) / d) * 4;
      body.vel.z = ((q.z - body.pos.z) / d) * 4;
      body.vel.y = grounded ? -1 : Math.max(-20, body.vel.y - 32 / 60);
      grounded = phys.moveAndCollide(body, 1 / 60, { stepHeight: 0.4, snapDown: 0.45, wasGrounded: grounded }).grounded;
    }
  }
  return Math.abs(body.pos.y - pts[pts.length - 1].y) < 0.3;
}

describe('groundPath: a flight of slabs one on the other', () => {
  it('from beside it: never up its side wall, round by the foot; without the look a way leads up it, and nobody walks that', () => {
    for (const b of BODIES) {
      let faults = 0, now = 0, was = 0;
      for (const place of PLACES) {
        const S = flight(place), where = `${b.name} ${place.x}/${place.z}`;
        const route = way(planner(S.phys, b), S.beside, S.deck);
        expect(wall(route, place, S.end), where).toEqual([]);
        const old = way(blind(flight(place).phys, b), S.beside, S.deck), climbs = wall(old, place, S.end).length > 0;
        if (climbs) faults++;
        const [n, o] = [walked(S.phys, route, b), walked(S.phys, old, b)];
        if (n) now++;
        if (o) was++;
        expect(o && !n, `${where}: walked before, not now`).toBe(false);
        expect(climbs && o, `${where}: a way up the wall that was walked`).toBe(false);
      }
      console.log(`[stacked] ${b.name}: ${faults} of ${PLACES.length} ways led up the wall; walked to the end ${was} before, ${now} now`);
      expect(faults, `${b.name}: places where the fault shows`).toBeGreaterThan(0);
      expect(now, `${b.name}: ways walked to the end`).toBeGreaterThan(was);
    }
  }, 120_000);

  it('by its treads it is a stair as before, up and down: point for point, and walked', () => {
    for (const b of BODIES)
      for (const place of PLACES) {
        const S = flight(place), where = `${b.name} ${place.x}/${place.z}`;
        for (const [from, to] of [[S.foot, S.deck], [S.deck, S.foot]]) expect(way(planner(S.phys, b), from, to), where).toEqual(way(blind(flight(place).phys, b), from, to));
        expect(walked(S.phys, way(planner(S.phys, b), S.foot, S.deck), b), where).toBe(true);
      }
  }, 120_000);

  it('looked at once: whoever asks next from the same place finds the answers kept, and the same way; a gate across the flight clears them', () => {
    const place = { x: 0.5, z: 0.5 }, S = flight(place), b = BODIES[0];
    const looks = (p: GroundPlanner) => {
      const q = p as unknown as { climbs: (...a: unknown[]) => boolean }, climbs = q.climbs.bind(p), n = { looks: 0 };
      q.climbs = (...a) => (n.looks++, climbs(...a));
      return n;
    };
    const one = planner(S.phys, b), first = looks(one), route = way(one, S.foot, S.deck);
    expect(first.looks).toBeGreaterThan(20);
    const two = planner(S.phys, b), next = looks(two);
    expect(way(two, S.foot, S.deck)).toEqual(route);
    expect(next.looks, 'only from the start itself').toBeLessThanOrEqual(8);
    S.phys.setDynamicSolids([solid(box3(3, -0.6, place.z - 1.6, 3.2, 6, place.z + 1.6))]);
    const shut = planner(S.phys, b), again = looks(shut);
    expect(Array.isArray(shut.path(S.foot, S.deck, 1)), 'the gate shut').toBe(false);
    expect(again.looks, 'looked at anew').toBeGreaterThan(8);
    S.phys.setDynamicSolids([]);
    expect(way(planner(S.phys, b), S.foot, S.deck)).toEqual(route);
  });

  it('a real step on its open side still is one: a block of 0.7 m with a step of 0.35 m before it', () => {
    for (const b of BODIES)
      for (const { x, z } of PLACES) {
        const world = () => new PhysicsWorld(flatLevel([solid(box3(x, -0.5, z - 2.5, x + 5, 0.7, z + 2.5)), solid(box3(x - 0.8, -0.5, z - 2.5, x, 0.35, z + 2.5))]));
        const phys = world();
        const from = at(x - 4, 0, z), to = at(x + 2.5, 0.7, z), route = way(planner(phys, b), from, to);
        expect(route, `${b.name} ${x}/${z}`).toEqual(way(blind(world(), b), from, to));
        expect(walked(phys, route, b), `${b.name} ${x}/${z}`).toBe(true);
      }
  }, 120_000);
});

// A PLAYER ON A SLOPE: his feet rest on the uphill edge of his footprint, 0.2 to 0.7 m over the ground under his middle. A way asked for from his feet down
// began with a step deeper than any body may take, and there was "none". It begins on the ground under his middle now (groundPath.ts, `restsOnSlope`).
import { describe, expect, it } from 'vitest';
import { MAX_WALK_SLOPE_DEG, type Actor, type Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { newWayAsker, wayOnFoot, type WayAnswer, type WayPlanner } from '../shared/wayOnFoot';
import { gentlePlanner, GRID, GroundPlanner, isPartial, PENDING } from './groundPath';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Inside = { restsOnSlope(from: Vec3): number | null };
const inside = (p: GroundPlanner) => p as unknown as Inside;

const RISE = GRID.maxRise + 0.1;
interface Shape { name: string; r: number; h: number; drop: number }
const BANDIT: Shape = { name: 'bandit', r: 0.35, h: 1.7, drop: 0.9 };
const KNIGHT: Shape = { name: 'blue knight', r: 0.5, h: 2.05, drop: 0.45 };
const KINDS: [string, (ph: PhysicsWorld, b: Shape) => GroundPlanner][] = [
  ['plain', (ph, b) => new GroundPlanner(ph, b.r, b.h, b.drop)],
  ['gentle', (ph, b) => gentlePlanner(ph, b.r, b.h, b.drop)],
];

/** Where a body rests at x, z: on the highest ground under its middle and its corners. `over`: m over the ground under its middle up to which tops count. */
function rest(ph: PhysicsWorld, x: number, z: number, over = 2): Vec3 {
  const top = ph.terrainHeight(x, z) + over;
  const ys = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ph.groundHeight(x + i * 0.34, z + j * 0.34, top).y);
  return at(x, Math.max(...ys) + 0.01, z);
}
/** As wayPlannerOf in bandit.ts; `sliced`: on the step's budget, else in one go. */
const adapter = (p: GroundPlanner, sliced = false): WayPlanner => ({
  path: (from, to, now) => {
    const r = p.path(from, to, 1, sliced ? now : null);
    if (r === PENDING) return 'unknown';
    if (isPartial(r)) return 'unproven';
    return r ?? 'none';
  },
});
const ask = (p: GroundPlanner, from: Vec3, to: Vec3): WayAnswer => wayOnFoot(newWayAsker(), adapter(p), from, to, 0, RISE);
const show = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(2)}, ${q.z.toFixed(1)})`;
/** The points of a route that stand where the player does. */
const starts = (r: WayAnswer, from: Vec3) => (Array.isArray(r) ? r.filter((q) => q.x === from.x && q.z === from.z) : []);

const TAN = (deg: number) => Math.tan((deg * Math.PI) / 180);
/** Bare ground 40 m square, finer than flatLevel's: a face of 75 degrees and 4 m is hardly wider than one of its squares. */
const ground = (height: (x: number, z: number) => number): Level => ({ ...flatLevel(), terrain: terrainFromFn(-20, -20, 0.25, 161, 161, height) });

const journey = buildJourney(1);
/** x, z of the six places measured on the journey (seed 1). (Two of the Arena Audit's, (68.3, -176.4) and (68.3, -181.4), are steeper than 50 degrees: here is where
 *  a player who is left alone there comes to rest.) */
const PLACES: [number, number][] = [[70.3, -172.4], [68.3, -175.4], [68.18, -176.33], [68.08, -181.5], [93.3, -164.4], [93.3, -163.4]];
const GOALS: [number, number][] = [[70.1, -158.9], [69.9, -161.5], [69.3, -164.4], [72, -164]];

describe('a player who rests on a slope', () => {
  it('six places on the journey: a way from each down to every goal, and no two points of it more than a step apart', () => {
    const ph = new PhysicsWorld(journey);
    const bad: string[] = [];
    for (const [kind, make] of KINDS) {
      const p = make(ph, BANDIT);
      for (const [x, z] of PLACES)
        for (const [gx, gz] of GOALS) {
          const from = rest(ph, x, z), to = rest(ph, gx, gz), r = ask(p, from, to), what = `${kind}, ${show(from)} to ${show(to)}`;
          if (!Array.isArray(r)) {
            bad.push(`${what}: ${r}`);
            continue;
          }
          let y = from.y;
          for (const q of [...r, to]) {
            if (Math.abs(q.y - y) > 1.0 + 1e-6) bad.push(`${what}: ${Math.abs(q.y - y).toFixed(2)} m at ${show(q)}`);
            y = q.y;
          }
        }
    }
    expect(bad).toEqual([]);
  }, 60_000);

  // (up a slope the height of his feet is what gets him onto the next cell: starting under his middle INSTEAD lost as many ways on the journey as it gained)
  it('no way that is there from his feet is lost: 150 places on slopes of the journey, each to four sides', () => {
    // (a world for each planner: in one, the second reads heights the first has stored, and rounded they turn a tie: a planner "loses" a way against itself)
    const ph = new PhysicsWorld(journey), other = new PhysicsWorld(journey), lost: string[] = [];
    let had = 0, gained = 0;
    for (const b of [BANDIT]) {
      const p = gentlePlanner(ph, b.r, b.h, b.drop), feet = gentlePlanner(other, b.r, b.h, b.drop);
      inside(feet).restsOnSlope = () => null;
      // (round enemies' posts, where ways are asked for. The first two are among those that were lost, the next two among those the second start is for: up to
      // 50 degrees they are rare, and without one gained this row would not show that it was asked at all)
      const spots: [number, number][] = [[65.1, -393.7], [-7.1, -115.0], PLACES[0], PLACES[1]];
      const posts = journey.spawns.enemies;
      for (let n = 0; spots.length < 150 && n < 6000; n++) {
        const e = posts[(n * 37) % posts.length].pos, a = n * 2.399963, d = 3 + (n % 23), x = e.x + Math.sin(a) * d, z = e.z + Math.cos(a) * d;
        if (!ph.waterAt(x, z) && inside(p).restsOnSlope(rest(ph, x, z)) !== null) spots.push([x, z]);
      }
      expect(spots.length).toBe(150);
      for (const [x, z] of spots)
        for (const [dx, dz] of [[12, 3], [-3, 12], [-12, -3], [3, -12]]) {
          const from = rest(ph, x, z), to = rest(ph, x + dx, z + dz), was = Array.isArray(ask(feet, from, to)), is = Array.isArray(ask(p, from, to));
          if (was) had++;
          if (was && !is) lost.push(`${b.name}, ${show(from)} to ${show(to)}`);
          if (!was && is) gained++;
        }
    }
    console.log(`[slope start] ${had} of 600 had a way from his feet, ${gained} more have one now, lost: ${lost.length}`);
    expect(lost).toEqual([]);
    expect(had).toBeGreaterThan(100);
    expect(gained).toBeGreaterThan(0);
  }, 120_000);

  it('on something built on a slope: the answer is the one from his feet', () => {
    // a hill of 45 degrees, up along z; the rock 1 m square, its top `h` over the ground under its middle
    const rock = (h: number) => new PhysicsWorld(flatLevel([solid(box3(-0.5, -3, -0.5, 0.5, h, 0.5), 'stone')], [], (_x, z) => z));
    const spots: [number, number, number][] = [
      [1.5, 0, 0], [1.5, 0.3, 0], [1.5, -0.3, 0], [1.5, 0, 0.3], [1.5, 0, -0.3], // (a corner over the edge)
      [1.5, 0.7, 0], [1.5, -0.7, 0], [1.5, 0, 0.7], [1.5, 0, -0.7], // (his middle over it, two corners still on the rock)
      [1, 0, 0.64], // (a lower rock: his uphill corners all but touch the hill too, and the rock holds him all the same)
    ];
    const seen = new Set<string>();
    for (const [h, x, z] of spots)
      for (const [kind, make] of KINDS)
        for (const b of [BANDIT, KNIGHT]) {
          const ph = rock(h), p = make(ph, b), feet = make(ph, b);
          inside(feet).restsOnSlope = () => null; // (as before: from his feet)
          const from = rest(ph, x, z, 3), what = `${b.name}, ${kind}, rock of ${h} m, he at (${x}, ${z})`;
          expect(from.y, what).toBeCloseTo(h + 0.01, 5);
          expect(inside(p).restsOnSlope(from), what).toBeNull();
          for (const to of [rest(ph, 9, 0), rest(ph, 9, 1.5), rest(ph, 0, -9)]) {
            const r = ask(p, from, to);
            seen.add(typeof r === 'string' ? r : 'way');
            expect(r, `${what}, to ${show(to)}`).toEqual(ask(feet, from, to));
          }
        }
    console.log(`[slope start] on a rock: ${[...seen].join(', ')}`);
  });

  it('a face of 75 degrees, 4 m high, across the whole ground: no way, wherever on its edge he rests', () => {
    const wide = 4 / TAN(75), bad: string[] = [];
    let steep = 0;
    // (`diagonal`: the face runs slantwise to his box, and one corner alone is on it; `o`: where it lies on the planner's grid)
    for (const diagonal of [false, true])
      for (const o of [0, 1]) {
        const along = (x: number, z: number) => (diagonal ? (x + z) * Math.SQRT1_2 : z) - o;
        const ph = new PhysicsWorld(ground((x, z) => Math.max(0, Math.min(4, 4 - along(x, z) * TAN(75)))));
        const spot = (s: number) => (diagonal ? rest(ph, (s + o) * Math.SQRT1_2, (s + o) * Math.SQRT1_2, 5) : rest(ph, 0, s + o, 5));
        for (const [kind, make] of KINDS)
          for (const b of [BANDIT, KNIGHT]) {
            const p = make(ph, b);
            const rows: [number, number][] = [...[-0.2, 0.1, 0.2].map((s): [number, number] => [s, 9]), ...[0.1, 0.2, 0.3].map((s): [number, number] => [wide + s, -9])];
            for (const [s, goal] of rows) {
              const from = spot(s);
              if (ph.terrain.slopeDeg(from.x, from.z) > MAX_WALK_SLOPE_DEG) {
                steep++;
                if (inside(p).restsOnSlope(from) !== null) bad.push(`${b.name}, ${kind}: a start on ground of over ${MAX_WALK_SLOPE_DEG} degrees at ${show(from)}`);
              }
              const r = ask(p, from, spot(goal));
              if (r !== 'none') bad.push(`${b.name}, ${kind}, ${diagonal ? 'slantwise' : 'straight'} at ${o}, he at ${show(from)}: ${typeof r === 'string' ? r : r.map(show).join(' ')}`);
            }
          }
      }
    expect(bad).toEqual([]);
    expect(steep).toBeGreaterThan(0); // (else none of them had his middle over the face)
  });

  it.each([0.1, 0.3, 0.5])('on level ground %f m from the edge of a drop of 3 m: no way down it, but by a ramp there is', (d) => {
    const face = (z: number) => Math.max(0, Math.min(3, 3 - z * TAN(80)));
    const lip = new PhysicsWorld(ground((_x, z) => face(z)));
    const ramp = new PhysicsWorld(ground((x, z) => (x >= 6 && x <= 12 ? Math.max(0, Math.min(3, 3 - z * TAN(20))) : face(z))));
    for (const [kind, make] of KINDS) {
      for (const b of [BANDIT, KNIGHT]) {
        const p = make(lip, b), from = rest(lip, 0, -d);
        expect(from.y).toBeCloseTo(3.01, 5);
        expect(inside(p).restsOnSlope(from), `${b.name}, ${kind}`).toBeNull();
        expect(ask(p, from, rest(lip, 0, 6)), `${b.name}, ${kind}`).toBe('none');
      }
      // (the bandit alone: over one cell this ramp falls 0.55 m, and the knight drops 0.45 at most where nothing is built)
      const r = ask(make(ramp, BANDIT), rest(ramp, 0, -d), rest(ramp, 0, 6));
      expect(Array.isArray(r), `${kind}, with the ramp: ${typeof r === 'string' ? r : 'a way'}`).toBe(true);
      const between = (r as Vec3[]).filter((q) => q.y > 0.1 && q.y < 2.9);
      expect(between.length, kind).toBeGreaterThanOrEqual(3);
      for (const q of between) expect(q.x >= 6 && q.x <= 12, `${kind}: ${show(q)} is on the ramp`).toBe(true);
    }
  });

  it('a face steeper than any body walks: no way, with the rule as from his feet; and the two bodies that keep to their feet', () => {
    const ph = new PhysicsWorld(journey), q = rest(ph, 69.76, -62.49), to = rest(ph, 61.68, -71.7);
    expect(ph.terrain.slopeDeg(q.x, q.z)).toBeGreaterThan(MAX_WALK_SLOPE_DEG);
    for (const [kind, make] of KINDS) {
      const p = make(ph, BANDIT), feet = make(new PhysicsWorld(journey), BANDIT);
      inside(feet).restsOnSlope = () => null;
      expect([ask(p, q, to), ask(feet, q, to)], kind).toEqual(['none', 'none']);
    }
    // (the way from the first place is there for the bandit alone: nobody has walked a heavy's yet, and the King's routes stay as they are)
    const from = rest(ph, ...PLACES[0]);
    expect(inside(gentlePlanner(ph, BANDIT.r, BANDIT.h, BANDIT.drop)).restsOnSlope(from)).not.toBeNull();
    for (const [r, h] of [[KNIGHT.r, KNIGHT.h], [0.8, 2.6]]) expect(inside(gentlePlanner(ph, r, h, 0.9)).restsOnSlope(from), `a body of radius ${r}`).toBeNull();
  });

  it('level ground and a slope of 20 degrees: point for point the way from the ground under his middle, and no point more', () => {
    for (const grade of [0, TAN(20)]) {
      const ph = new PhysicsWorld(flatLevel([], [], (_x, z) => z * grade));
      for (const [kind, make] of KINDS)
        for (const b of [BANDIT, KNIGHT]) {
          const p = make(ph, b);
          // [dx, dz] across the slope, up it and down it (down 0.55 m a cell: more than the knight drops)
          const goals: [number, number][] = [[12, 0], [3, 12], ...(b === KNIGHT && grade > 0 ? [] : [[-3, -12] as [number, number]])];
          for (const [x, z] of [[0.3, 0.2], [-0.4, 3.1], [2.1, -1.3]])
            for (const [dx, dz] of goals) {
              const from = rest(ph, x, z), under = at(x, ph.terrainHeight(x, z), z), to = rest(ph, x + dx, z + dz);
              const what = `${b.name}, ${kind}, grade ${grade.toFixed(2)}, ${show(from)} to ${show(to)}`;
              expect(Math.abs(p.cell(Math.round(x / GRID.cell), Math.round(z / GRID.cell)).y - from.y), what).toBeLessThanOrEqual(0.4);
              ask(p, under, to); // (every cell opened first: a height just measured and the same one from the store differ in the last digits, enough to turn a tie)
              const r = ask(p, from, to);
              expect(Array.isArray(r), what).toBe(true);
              expect(r, what).toEqual(ask(p, under, to));
              expect(starts(r, from), what).toEqual([]);
            }
        }
    }
  });

  // (15 new cells a step as in the game; with 4 the search is interrupted in its very first place too)
  it.each([GRID.askCells, 4])('asked in pieces, %i new cells a step: the same way as in one go, the point under his middle in it once', (cells) => {
    const was = GRID.askCells;
    try {
      GRID.askCells = cells;
      // (a world for each: the cells one has opened the other would find open)
      const a = new PhysicsWorld(journey), b = new PhysicsWorld(journey);
      const from = rest(a, ...PLACES[0]), to = rest(a, ...GOALS[0]);
      const whole = ask(gentlePlanner(a, BANDIT.r, BANDIT.h, BANDIT.drop), from, to);
      const p = gentlePlanner(b, BANDIT.r, BANDIT.h, BANDIT.drop), rests = inside(p).restsOnSlope.bind(p);
      let looks = 0;
      inside(p).restsOnSlope = (q) => {
        looks++;
        return rests(q);
      };
      const asker = newWayAsker(), way = adapter(p, true);
      let r: WayAnswer = 'unknown', calls = 0;
      for (; r === 'unknown' && calls < 3000; calls++) r = wayOnFoot(asker, way, from, to, 1 + calls / 60, RISE);
      console.log(`[slope start] in pieces of ${cells}: ${calls} steps`);
      expect(calls).toBeGreaterThan(1);
      expect(Array.isArray(r)).toBe(true);
      expect(r).toEqual(whole);
      expect(starts(r, from)).toEqual([{ x: from.x, y: a.terrainHeight(from.x, from.z), z: from.z }]);
      expect(looks).toBe(1);
    } finally {
      GRID.askCells = was;
    }
  });
});

describe('it can be walked', () => {
  // (not to be loosened: where the ground is too steep for his legs, this is to say so)
  it.each(PLACES)('the player rests at (%f, %f): a bandit who is told of him comes up to him within 25 s', (x, z) => {
    const ph = new PhysicsWorld(journey), q = rest(ph, x, z), start = rest(ph, 72, -164);
    const w = setupReal([spawn(900, start, Math.atan2(q.x - start.x, q.z - start.z))], q, journey, 0, { autoRespawn: false });
    const p = w.player as unknown as Held, b = w.bandits()[0];
    let n = 0, near = Infinity, there = Infinity;
    const step = () => {
      Object.assign(p.pos, q);
      Object.assign(p.vel, at(0, 0, 0));
      p.health.hp = p.health.max;
      p.health.invuln = 5;
      if (n++ % 30 === 0) b.relay(w.ctx(), { ...q }, w.sim.time);
      w.step();
    };
    step();
    b.notice(w.ctx(), { ...q }, 'group');
    for (let i = 1; i <= 25 * 60 && there === Infinity; i++) {
      step();
      const d = distXZ(b.pos, q);
      near = Math.min(near, d);
      if (d <= 2.2 && q.y - b.pos.y <= 1.6) there = i / 60;
    }
    console.log(`[slope start] player at ${show(q)}: ${there === Infinity ? 'not reached in 25 s' : `reached after ${there.toFixed(1)} s`}, nearest ${near.toFixed(1)} m, ends at ${show(b.pos)}, ${(q.y - b.pos.y).toFixed(2)} m under him`);
    expect(there).toBeLessThanOrEqual(25);
  }, 120_000);
});

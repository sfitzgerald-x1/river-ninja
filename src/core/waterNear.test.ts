// `waterAt` asks only the segments filed in the point's square: its answers against those of every segment of every river (`before`), field by field.
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../world';
import type { Level, River } from './contract';
import { Rng } from './math';
import { PhysicsWorld, riverSampleInto, type WaterHit } from './physics'; // (the sampler without its list goes through every segment)
import { terrainFromFn } from './terrain';
import { makeTestLevel } from './testLevel';

const LONG = 300_000;
type At = readonly [x: number, z: number];

// ---------------------------------------------------------------- waterAt before the squares, copied
function riverReaches(r: River, x: number, z: number): boolean {
  const p = r.points, w = r.widths;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1], h = Math.max(w[i], w[i + 1]) / 2 + 0.01;
    if (x >= Math.min(a.x, b.x) - h && x <= Math.max(a.x, b.x) + h && z >= Math.min(a.y, b.y) - h && z <= Math.max(a.y, b.y) + h) return true;
  }
  return false;
}
const scratch = { dist: 0, halfWidth: 0, surfaceY: 0, along: 0 };
function before(world: PhysicsWorld, x: number, z: number): WaterHit | null {
  const rivers = world.level.rivers;
  for (let i = 0; i < rivers.length; i++) {
    const r = rivers[i];
    if (!riverReaches(r, x, z)) continue;
    const s = riverSampleInto(r, x, z, scratch);
    if (s && s.dist <= s.halfWidth) {
      const depth = s.surfaceY - world.terrain.height(x, z);
      if (depth > 0) return { surfaceY: s.surfaceY, depth, river: r };
    }
  }
  return null;
}

// ---------------------------------------------------------------- comparing
/** '' when both are the same answer: null, or the same fields with the same values. */
function differs(a: WaterHit | null, b: WaterHit | null): string {
  if (!a || !b) return a === b ? '' : `${a ? 'wet' : 'dry'}, was ${b ? 'wet' : 'dry'}`;
  if (Object.keys(a).join() !== Object.keys(b).join()) return 'other fields';
  for (const k of ['surfaceY', 'depth', 'river'] as const) if (!Object.is(a[k], b[k])) return k === 'river' ? 'another river' : `${k} ${a[k]}, was ${b[k]}`;
  return '';
}
/** Asks both at every place; how many were wet and dry, and which rivers answered. */
function compare(world: PhysicsWorld, places: Iterable<At>) {
  let wet = 0, dry = 0;
  const rivers = new Set<River>(), wrong: string[] = [];
  for (const [x, z] of places) {
    const want = before(world, x, z), d = differs(world.waterAt(x, z), want);
    if (d && wrong.length < 5) wrong.push(`(${x}, ${z}): ${d}`);
    if (want) wet++, rivers.add(want.river);
    else dry++;
  }
  expect(wrong).toEqual([]);
  return { wet, dry, rivers };
}

// ---------------------------------------------------------------- places
/** `n` seeded places over the level and 40 m round it, every third within 1 m of a bank. */
function* scattered(level: Level, n: number, rng: Rng): Generator<At> {
  const { min, max } = level.bounds, rivers = level.rivers.filter((r) => r.points.length > 1);
  for (let k = 0; k < n; k++) {
    if (k % 3 || !rivers.length) {
      yield [rng.range(min.x - 40, max.x + 40), rng.range(min.z - 40, max.z + 40)];
      continue;
    }
    const r = rng.pick(rivers), i = rng.int(0, r.points.length - 2), a = r.points[i], b = r.points[i + 1], t = rng.next();
    const ex = b.x - a.x, ez = b.y - a.y, l = Math.hypot(ex, ez) || 1;
    const off = ((r.widths[i] + (r.widths[i + 1] - r.widths[i]) * t) / 2 + rng.range(-1, 1)) * (rng.chance(0.5) ? 1 : -1);
    yield [a.x + ex * t - (ez / l) * off, a.y + ez * t + (ex / l) * off];
  }
}
/** Every river's points; corners, edges and middle of each segment's box, bare, as wide as its water and as `riverReaches` has it; the banks
 *  straight off each point; and the corners of the 8 m squares next to all of these. */
function* exact(level: Level): Generator<At> {
  for (const { points: p, widths: w } of level.rivers)
    for (let i = 0; i < p.length; i++) {
      const own: At[] = [[p[i].x, p[i].y]];
      for (const e of [w[i] / 2, -w[i] / 2]) own.push([p[i].x + e, p[i].y], [p[i].x, p[i].y + e]);
      if (i + 1 < p.length) {
        const a = p[i], b = p[i + 1], half = Math.max(w[i], w[i + 1]) / 2;
        for (const h of [0, half, half + 0.01])
          for (const x of [Math.min(a.x, b.x) - h, (a.x + b.x) / 2, Math.max(a.x, b.x) + h])
            for (const z of [Math.min(a.y, b.y) - h, (a.y + b.y) / 2, Math.max(a.y, b.y) + h]) own.push([x, z]);
      }
      for (const q of own) {
        yield q;
        yield [Math.round(q[0] / 8) * 8, Math.round(q[1] / 8) * 8];
      }
    }
}
const ODD = [NaN, Infinity, -Infinity, 1e300, -1e300, 1e17, 1e5, -1e5, 100_001, 0, -0];
const odd: At[] = ODD.flatMap((x) => ODD.map((z): At => [x, z]));
function* lattice(half: number, step: number): Generator<At> {
  for (let x = -half; x <= half; x += step) for (let z = -half; z <= half; z += step) yield [x, z];
}

// ---------------------------------------------------------------- levels
const journey = buildJourney(1);
const flat = (rivers: River[]): Level => ({ ...makeTestLevel(), solids: [], zones: [], rivers, terrain: terrainFromFn(-100, -100, 4, 51, 51, () => 0) });
const river = (points: At[], widths: number[], surface: number): River => ({ points: points.map(([x, y]) => ({ x, y })), widths, surfaceY: points.map((_, i) => surface + i / 8), flow: 0 });
/** Three over each other: the first lies under the ground, the second and third cross. */
const crossing = () => [river([[-50, 0], [0, 0], [50, 0]], [30, 30, 30], -9), river([[-50, 3], [0, 3], [50, 3]], [12, 12, 12], 5), river([[2, -50], [2, 0], [2, 50]], [14, 14, 14], 3)];

describe('the same answer as before, bit for bit', () => {
  it('the journey: 100,000 seeded places, and every point, box corner and edge of its rivers', { timeout: LONG }, () => {
    const world = new PhysicsWorld(journey);
    const some = compare(world, scattered(journey, 100_000, new Rng(11))), all = compare(world, exact(journey));
    compare(world, odd);
    console.log(`[water near] journey: scattered ${some.wet} wet, ${some.dry} dry; exact ${all.wet} wet, ${all.dry} dry; ${all.rivers.size} of ${journey.rivers.length} rivers answered`);
    expect(Math.min(some.wet, some.dry, all.wet, all.dry)).toBeGreaterThan(500);
  });

  it('the greybox level, and one without rivers', () => {
    const level = makeTestLevel(), world = new PhysicsWorld(level);
    const { wet, dry } = compare(world, scattered(level, 20_000, new Rng(12)));
    compare(world, exact(level));
    compare(world, odd);
    expect(Math.min(wet, dry)).toBeGreaterThan(50);
    const none = { ...level, rivers: [] };
    expect(compare(new PhysicsWorld(none), [...scattered(none, 2_000, new Rng(13)), ...odd]).wet).toBe(0);
  });

  it('rivers over each other: the first that holds the place and stands over the ground', () => {
    const level = flat(crossing()), world = new PhysicsWorld(level);
    const { rivers } = compare(world, [...lattice(70, 0.5), ...exact(level)]);
    expect([...rivers].map((r) => level.rivers.indexOf(r)).sort()).toEqual([1, 2]);
    expect(world.waterAt(2, 3)?.river).toBe(level.rivers[1]);
  });

  it('the nearest segment decides: a narrow one beside a wide one, and winding rivers of changing width', () => {
    // the narrow reach runs back beside the lake: off its water, nearer to it than to the lake, it is dry though the lake would hold the place
    const back = river([[-40, 0], [0, 0], [20, 12], [0, 24], [-40, 24]], [60, 60, 1, 1, 1], 5), level = flat([back]);
    compare(new PhysicsWorld(level), [...lattice(80, 0.5), ...exact(level)]);
    expect(new PhysicsWorld(level).waterAt(-20, 20)).toBeNull();
    expect(new PhysicsWorld(level).waterAt(-20, -20)).not.toBeNull();
    const rng = new Rng(14);
    for (let round = 0; round < 8; round++) {
      const winding = flat(Array.from({ length: 5 }, () => {
        let x = rng.range(-60, 60), z = rng.range(-60, 60);
        const points = Array.from({ length: 9 }, (): At => [(x += rng.range(-14, 14)), (z += rng.range(-14, 14))]);
        return river(points, points.map(() => (rng.chance(0.2) ? 30 : rng.range(0.4, 11))), rng.range(-1, 9));
      }));
      compare(new PhysicsWorld(winding), [...scattered(winding, 4_000, rng), ...exact(winding)]);
    }
  });

  it('rivers that cannot be filed: beyond 100 km, too many squares, a width missing', () => {
    for (const r of [river([[1e17, 0], [5, 0]], [2, 2], 2), river([[-4e4, 0], [4e4, 0]], [4e4, 4e4], 2), river([[-30, 0], [0, 0], [30, 0]], [8, 8], 2)]) {
      const level = flat([r, ...crossing()]);
      expect(compare(new PhysicsWorld(level), [...lattice(60, 1.5), ...odd]).wet).toBeGreaterThan(0);
    }
  });

  it('a fresh record each time; `out` filled on a hit, left alone on a miss', () => {
    const world = new PhysicsWorld(flat(crossing())), first = world.waterAt(2, 3)!;
    expect(world.waterAt(2, 3)).not.toBe(first);
    const out: Partial<WaterHit> = {};
    expect(world.waterAt(90, 90, out)).toBeNull();
    expect(out).toEqual({});
    expect(world.waterAt(2, 3, out)).toBe(out);
    expect(differs(out as WaterHit, first)).toBe('');
  });
});

it('how many segments a question looks at, before and now', { timeout: LONG }, () => {
  // (a look reads two of a river's points; before, a river that was reached was gone through twice)
  let reads = 0;
  const rivers = journey.rivers.map((r): River => ({ ...r, points: new Proxy(r.points, { get: (t, k) => {
    if (typeof k === 'string' && k !== 'length') reads++;
    return Reflect.get(t, k) as unknown;
  } }) }));
  const world = new PhysicsWorld({ ...journey, rivers }), segments = journey.rivers.reduce((n, r) => n + Math.max(0, r.points.length - 1), 0);
  world.waterAt(0, 0); // (files them)
  const looks = (ask: () => void) => ((reads = 0), ask(), reads / 2);
  const n = 5_000, sum = { anywhere: [0, 0, 0], bank: [0, 0, 0] };
  let most = 0, free = 0, k = 0;
  for (const [x, z] of scattered(journey, n, new Rng(15))) {
    const was = looks(() => before(world, x, z)), now = looks(() => world.waterAt(x, z)), s = k++ % 3 ? sum.anywhere : sum.bank;
    s[0] += was;
    s[1] += now;
    s[2]++;
    most = Math.max(most, now);
    if (!now) free++;
  }
  for (const [where, [was, now, asked]] of Object.entries(sum)) console.log(`[water near] ${where}: ${(was / asked).toFixed(1)} looks a question before, ${(now / asked).toFixed(2)} now (${asked} asked)`);
  console.log(`[water near] ${segments} segments; at most ${most} looks now; ${free} of ${n} questions without one`);
  expect(sum.anywhere[1] * 10).toBeLessThan(sum.anywhere[0]);
  expect(sum.bank[1] * 5).toBeLessThan(sum.bank[0]);
  expect(free).toBeGreaterThan(n / 4);
});

describe('a river changed after the world was made and asked', () => {
  const far = () => river([[-50, 40], [50, 40]], [10, 10], 4);
  const seen: [string, (l: Level) => void][] = [
    ['level.rivers replaced', (l) => (l.rivers = [far()])],
    ['level.rivers filtered', (l) => (l.rivers = l.rivers.filter((_, i) => i !== 1))],
    ['a river pushed', (l) => l.rivers.push(far())],
    ['a river put in the place of another', (l) => (l.rivers[2] = far())],
    ['the rivers in another order, in place', (l) => l.rivers.reverse()],
    ['points replaced by as many', (l) => (l.rivers[1].points = l.rivers[1].points.map((p) => ({ x: p.x, y: p.y + 40 })))],
    ['widths replaced', (l) => (l.rivers[1].widths = l.rivers[1].widths.map((w) => w + 25))],
    ['surfaces replaced', (l) => (l.rivers[1].surfaceY = l.rivers[1].surfaceY.map((y) => y + 1))],
    ['a surface written in place', (l) => (l.rivers[1].surfaceY[1] += 0.3)],
    ['the first point shifted off', (l) => [l.rivers[1].points, l.rivers[1].widths, l.rivers[1].surfaceY].forEach((list) => list.shift())],
    ['points spliced', (l) => {
      l.rivers[1].points.splice(0, 2, { x: 20, y: -40 });
      l.rivers[1].widths.splice(0, 2, 9);
      l.rivers[1].surfaceY.splice(0, 2, 6);
    }],
  ];
  const told: [string, (l: Level) => void][] = [
    ['a point moved in place', (l) => (l.rivers[1].points[1].y += 40)],
    ['a point replaced', (l) => (l.rivers[1].points[1] = { x: 0, y: -40 })],
    ['a width written in place', (l) => (l.rivers[1].widths[1] = 60)],
  ];
  const check = (change: (l: Level) => void, tell: boolean) => {
    const level = flat(crossing()), world = new PhysicsWorld(level), places = [...lattice(70, 1.7)];
    const was = places.map(([x, z]) => world.waterAt(x, z));
    change(level);
    if (tell) world.riversChanged();
    compare(world, places);
    expect(places.some(([x, z], i) => differs(before(world, x, z), was[i]) !== ''), 'the change shows').toBe(true);
  };
  it.each(seen)('%s: seen at once', (_, change) => check(change, false));
  it.each(told)('%s: seen once told (riversChanged)', (_, change) => check(change, true));
});

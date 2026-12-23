// The dense zones are looked up by square (growth.ts). Every answer here is compared EXACTLY with a plain walk over all of them.
import { describe, expect, it } from 'vitest';
import type { Level, SimContext, Zone } from '../../core/contract';
import { box3, Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { DENSE_MAX_DEPTH, denseDepth, denseTouched } from './growth';

type World = Pick<SimContext, 'level' | 'physics'>;
const worldOn = (level: Level): World => ({ level, physics: new PhysicsWorld(level) });
const world = (zones: Zone[]): World => {
  const level = makeTestLevel();
  level.solids.length = 0;
  level.zones = zones;
  level.hunts = undefined;
  level.growths = undefined;
  level.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  return worldOn(level);
};
const dense = (box: Box3): Zone => ({ id: 1, kind: 'thicket', box, dense: true }) as Zone;
/** A dense zone from y -1 to 6. */
const patch = (x0: number, z0: number, x1: number, z1: number): Zone => dense(box3(x0, -1, z0, x1, 6, z1));
const body = (x0: number, z0: number, x1: number, z1: number): Box3 => box3(x0, 0, z0, x1, 1.8, z1);

// THE REFERENCE: every dense zone of the level, every time.
const all = (level: Level): Zone[] => level.zones.filter((z) => z.kind === 'thicket' && (z as { dense?: boolean }).dense === true);
const plainDepth = (level: Level, pos: Vec3): number => {
  let d = 0;
  for (const { box: b } of all(level)) {
    if (pos.y >= b.max.y || pos.y < b.min.y) continue;
    d = Math.max(d, Math.min(DENSE_MAX_DEPTH, pos.x - b.min.x, b.max.x - pos.x, pos.z - b.min.z, b.max.z - pos.z));
  }
  return d;
};
const plainTouched = (level: Level, b: Box3): boolean =>
  all(level).some(({ box: z }) => b.min.x < z.max.x && b.max.x > z.min.x && b.min.y < z.max.y && b.max.y > z.min.y && b.min.z < z.max.z && b.max.z > z.min.z);

/** Both ask, the answers must be the same to the bit; returns the answer. */
const depth = (w: World, x: number, z: number, y = 0): number => {
  const got = denseDepth(w, { x, y, z });
  expect(got, `depth at (${x}, ${y}, ${z})`).toBe(plainDepth(w.level, { x, y, z }));
  return got;
};
const touched = (w: World, b: Box3): boolean => {
  const got = denseTouched(w.physics, b);
  expect(got, `body ${JSON.stringify(b)}`).toBe(plainTouched(w.level, b));
  return got;
};

const f64 = new Float64Array(1);
const i64 = new BigInt64Array(f64.buffer);
/** The very next number above (by 1) or below (by -1). */
const ulp = (v: number, by: 1 | -1): number => {
  if (v === 0) return by * Number.MIN_VALUE;
  f64[0] = v;
  i64[0] += BigInt(v > 0 ? by : -by);
  return f64[0];
};
const around = (v: number): number[] => [v, ulp(v, 1), ulp(v, -1), v + 1e-9, v - 1e-9];

describe('dense zones by square: the same answers as a walk over all of them', () => {
  it('5,000 random spots and bodies over 400 random zones, others mixed in that must not count', () => {
    const r = new Rng(20261223);
    const zones: Zone[] = [];
    const box = (cx: number, cz: number): Box3 => {
      const hx = r.range(0.5, 60) / 2, hz = r.range(0.5, 60) / 2;
      return box3(cx - hx, r.range(-2, 2), cz - hz, cx + hx, r.range(3, 10), cz + hz);
    };
    let cx = 0, cz = 0;
    for (let i = 0; i < 400; i++) {
      const beside = i % 4 === 3; // (every fourth lies over the one before it)
      cx = beside ? cx + r.range(-5, 5) : r.range(-895, 895);
      cz = beside ? cz + r.range(-5, 5) : r.range(-895, 895);
      zones.push(dense(box(cx, cz)));
      const other = box(r.range(-900, 900), r.range(-900, 900));
      if (i % 2) zones.push({ id: 2, kind: 'thicket', box: other });
      else zones.push({ id: 3, kind: 'grass', box: other, dense: true } as Zone);
    }
    const w = world(zones);
    let deep = 0, met = 0;
    for (let i = 0; i < 5000; i++) {
      const x = r.range(-930, 930), y = r.range(-1, 8), z = r.range(-930, 930);
      if (depth(w, x, z, y) > 0) deep++;
      const h = r.chance(0.5) ? 0.35 : r.range(0.1, 12);
      if (touched(w, box3(x - h, y, z - h, x + h, y + 1.8, z + h))) met++;
    }
    expect(deep).toBeGreaterThan(100);
    expect(met).toBeGreaterThan(deep);
    expect(met).toBeLessThan(4000);
  });

  const SHAPES: [string, Zone[]][] = [
    ['a zone that spans several squares', [patch(-11.3, -21.7, 19.6, 13.1)]],
    ['a zone smaller than a square', [patch(3.25, -6.5, 4.5, -5.75)]],
    ['a zone lying exactly on a square\'s edges', [patch(-16, 8, -8, 16)]],
    ['a zone of no width, on a square\'s edge', [patch(8, -8, 8, 8)]],
    ['a small zone across a corner of four squares', [patch(-8.5, 7.5, -7.5, 8.5)]],
    ['all of them, and two that share an edge', [patch(-11.3, -21.7, 19.6, 13.1), patch(3.25, -6.5, 4.5, -5.75), patch(-16, 8, -8, 16), patch(-8.5, 7.5, -7.5, 8.5), patch(24, 0, 32, 8), patch(32, 0, 40, 8)]],
  ];
  for (const [name, zones] of SHAPES)
    it(`${name}: on its edges and on the squares' lines, and a hair to either side`, () => {
      const w = world(zones);
      const b = zones[zones.length - 1].box;
      const xs = [b.min.x, (b.min.x + b.max.x) / 2, b.max.x, -8, 0, 8].flatMap(around);
      const zs = [b.min.z, (b.min.z + b.max.z) / 2, b.max.z, -8, 0, 8].flatMap(around);
      for (const x of xs)
        for (const z of zs) {
          depth(w, x, z);
          // (bodies with a corner exactly there: narrow, a square wide, wider than a square)
          for (const s of [0.7, 8, 20]) {
            touched(w, body(x, z, x + s, z + s));
            touched(w, body(x - s, z - s, x, z));
          }
        }
    });

  it('a body that straddles two squares, FOUR squares, or is wider than a square finds a zone in any of them', () => {
    // two: across the line x = 8
    for (const x of [7.6, 8.2]) expect(touched(world([patch(x, 2.4, x + 0.2, 2.6)]), body(7.5, 2, 8.5, 3))).toBe(true);
    // two: across the line z = -8
    for (const z of [-8.4, -7.8]) expect(touched(world([patch(2.4, z, 2.6, z + 0.2)]), body(2, -8.5, 3, -7.5))).toBe(true);
    // four: round the corner (8, -8)
    for (const x of [7.6, 8.2]) for (const z of [-8.4, -7.8]) expect(touched(world([patch(x, z, x + 0.2, z + 0.2)]), body(7.5, -8.5, 8.5, -7.5))).toBe(true);
    // wider than a square: every one of its 4 × 4 squares, the inner ones too
    for (const x of [-9, -4, 4, 9]) for (const z of [-9, -4, 4, 9]) expect(touched(world([patch(x, z, x + 0.2, z + 0.2)]), body(-10, -10, 10, 10))).toBe(true);
    // in the same squares, but clear of him
    expect(touched(world([patch(1, -15, 2, -14), patch(14, -2, 15, -1)]), body(7.5, -8.5, 8.5, -7.5))).toBe(false);
  });

  it('feet at the zone\'s floor are in it, at its top out of it', () => {
    const w = world([dense(box3(0, 1, 0, 20, 6, 20))]);
    for (const y of [...around(1), ...around(6)]) {
      depth(w, 10, 10, y);
      touched(w, box3(9, y, 9, 11, y + 1.8, 11));
      touched(w, box3(9, y - 1.8, 9, 11, y, 11));
    }
    expect(depth(w, 10, 10, 1)).toBe(DENSE_MAX_DEPTH);
    expect(depth(w, 10, 10, 6)).toBe(0);
    expect(touched(w, box3(9, 6, 9, 11, 7.8, 11))).toBe(false);
    expect(touched(w, box3(9, 0, 9, 11, 1, 11))).toBe(false);
  });

  it('no dense zone: clear everywhere', () => {
    for (const zones of [[], [{ id: 1, kind: 'thicket', box: box3(-20, -1, -20, 20, 6, 20) } as Zone]]) {
      const w = world(zones);
      for (let x = -24; x <= 24; x += 4) for (let z = -24; z <= 24; z += 4) {
        expect(depth(w, x, z)).toBe(0);
        expect(touched(w, body(x - 0.35, z - 0.35, x + 0.35, z + 0.35))).toBe(false);
      }
    }
  });

  it('zones at and over the 4,096 squares, or not finite, still count, beside small ones', () => {
    const small = patch(-30, -30, -20, -20);
    const inf = Infinity;
    const big: [string, Zone][] = [
      ['64 x 64 squares, the most that is filed', patch(0, 0, 511.9, 511.9)],
      ['65 x 65', patch(0, 0, 512, 512)],
      ['the whole map', patch(-2000, -2000, 2000, 2000)],
      ['a strip', patch(-20000, 2, 20000, 9)],
      ['endless', patch(-inf, -inf, inf, inf)],
      ['endless one way', patch(3, 3, inf, 9)],
      ['not a number', patch(NaN, 0, 10, 10)],
    ];
    for (const [name, zone] of big) {
      const w = world([small, zone]);
      for (const x of [-2000, -25, -21, 0, 1, 5, 8, 300, 511, 512, 1999]) for (const z of [-2000, -25, 0, 1, 5, 8, 300, 511, 512, 1999]) {
        depth(w, x, z);
        touched(w, body(x - 0.35, z - 0.35, x + 0.35, z + 0.35));
      }
      if (name === 'not a number') continue; // (its depth is NaN everywhere at its height, as it always was)
      expect(depth(w, -25, -25), name).toBeGreaterThan(0);
      expect(depth(w, 5, 5), name).toBeGreaterThan(0);
    }
  });

  it('a body over more squares than are walked, or an endless one, gets its answer', () => {
    const w = world([patch(700, 700, 701, 701)]);
    expect(touched(w, body(-1000, -1000, 1000, 1000))).toBe(true);
    expect(touched(w, body(-1000, -1000, 699, 1000))).toBe(false);
    expect(touched(w, body(-Infinity, -Infinity, Infinity, Infinity))).toBe(true);
  });
});

describe('dense zones by square: places no map has (Sol, the review of 7d35de28)', () => {
  // (a square's number + 1 is the same number out there: walking such squares never ended, in filing a zone and in asking)
  it('zones, spots and bodies at huge coordinates are answered, as by the walk over all zones', () => {
    for (const far of [8.1e6, 2 ** 56, 1e300]) for (const s of [1, -1]) {
      const c = s * far;
      const w = world([patch(0, 0, 10, 10), patch(c - far / 4, -5, c + far / 4, 5), patch(-5, c, 5, c), patch(c, c, c, c)]);
      for (const x of [0, 5, c, c / 2]) for (const z of [0, 5, c, c / 2]) {
        depth(w, x, z);
        touched(w, body(x - 0.35, z - 0.35, x + 0.35, z + 0.35));
      }
      expect(depth(w, 5, 5)).toBe(DENSE_MAX_DEPTH);
      expect(depth(w, c, 0)).toBe(DENSE_MAX_DEPTH);
      expect(touched(w, body(c - far / 8, -1, c + far / 8, 1))).toBe(true);
    }
  });

  it('a place that is not a number is answered as it always was: NaN deep where any dense zone is at his height, and touching none', () => {
    const w = world([patch(0, 0, 10, 10)]);
    for (const [x, z] of [[NaN, 5], [5, NaN], [NaN, NaN]]) {
      expect(depth(w, x, z)).toBe(NaN);
      expect(depth(w, x, z, 50)).toBe(0);
      expect(touched(w, body(x, z, x + 1, z + 1))).toBe(false);
    }
    for (const v of [Infinity, -Infinity]) expect(depth(w, v, 5)).toBe(0);
  });
});

describe('dense zones by square: always the squares of the level that is asked', () => {
  const FIRST = patch(0, 0, 10, 10);
  const NEXT = patch(100, 100, 110, 110);
  const at = (w: World, v: number): [number, boolean] => [depth(w, v, v), touched(w, body(v - 0.35, v - 0.35, v + 0.35, v + 0.35))];
  const IN = [DENSE_MAX_DEPTH, true];
  const OUT = [0, false];

  it('zones pushed or replaced in play count at once', () => {
    const w = world([FIRST]);
    expect(at(w, 5)).toEqual(IN);
    expect(at(w, 105)).toEqual(OUT);
    w.level.zones.push(NEXT);
    expect(at(w, 5)).toEqual(IN);
    expect(at(w, 105)).toEqual(IN);
    w.level.zones = [NEXT];
    expect(at(w, 5)).toEqual(OUT);
    expect(at(w, 105)).toEqual(IN);
    w.level.zones = [FIRST]; // (the same length: another array is enough)
    expect(at(w, 5)).toEqual(IN);
    expect(at(w, 105)).toEqual(OUT);
  });

  const COPIES: [string, (l: Level) => Level][] = [
    ['a shallow copy with its own list', (l) => ({ ...l, zones: [...l.zones] })],
    ['a structuredClone', (l) => structuredClone(l)],
    ['a JSON copy', (l) => JSON.parse(JSON.stringify(l)) as Level],
  ];
  for (const [name, copyOf] of COPIES)
    it(`${name}: a zone added to it is found there, and not in the original`, () => {
      const w = world([FIRST]);
      expect(at(w, 5)).toEqual(IN);
      expect(at(w, 105)).toEqual(OUT);
      const copy = worldOn(copyOf(w.level));
      expect(at(copy, 5)).toEqual(IN);
      expect(at(copy, 105)).toEqual(OUT);
      copy.level.zones.push(NEXT);
      expect(at(copy, 105)).toEqual(IN);
      expect(at(w, 105)).toEqual(OUT);
      copy.level.zones = [NEXT];
      expect(at(copy, 5)).toEqual(OUT);
      expect(at(w, 5)).toEqual(IN);
    });

  it('two worlds on ONE level, asked in turns, agree, also when its zones change between them', () => {
    const a = world([FIRST]);
    const b = worldOn(a.level);
    for (let i = 0; i < 3; i++) for (const w of [a, b]) {
      expect(at(w, 5)).toEqual(IN);
      expect(at(w, 105)).toEqual(OUT);
    }
    a.level.zones = [NEXT];
    for (let i = 0; i < 3; i++) for (const w of [b, a]) {
      expect(at(w, 5)).toEqual(OUT);
      expect(at(w, 105)).toEqual(IN);
    }
  });

  it('A DENSE ZONE CANNOT BE MOVED ONCE IT IS FILED: an error on the spot, in the game too (Sol: 100 m away, main 4 m deep, the squares 0)', () => {
    for (const ask of [(w: World) => void denseDepth(w, { x: 500, y: 0, z: 500 }), (w: World) => void denseTouched(w.physics, body(500, 500, 501, 501))]) {
      const zone = patch(0, 0, 10, 10);
      const huge = patch(-9000, 200, 9000, 9000); // (over too many squares to be filed: held all the same)
      const open: Zone = { id: 7, kind: 'grass', box: box3(20, 0, 20, 30, 2, 30) };
      const w = world([zone, huge, open]);
      zone.box.max.x = 12; // (until the first question a level may still be edited)
      ask(w);
      expect(depth(w, 11, 5)).toBe(1);
      for (const z of [zone, huge]) {
        expect(() => { z.box.min.x += 100; }).toThrow(TypeError);
        expect(() => { z.box.max.z += 100; }).toThrow(TypeError);
        expect(() => { z.box.min = { x: 100, y: 0, z: 0 }; }).toThrow(TypeError);
        expect(() => { z.box = box3(100, 0, 0, 110, 3, 10); }).toThrow(TypeError);
      }
      expect(depth(w, 11, 5)).toBe(1);
      open.box.min.x = 21; // (what is not dense growth is not held)
      w.level.zones = [{ ...zone, box: box3(100, 0, 0, 110, 3, 10) }, huge, open]; // (the way to move one)
      expect(depth(w, 105, 5)).toBe(DENSE_MAX_DEPTH);
      expect(depth(w, 11, 5)).toBe(0);
    }
  });

  it('two worlds on two levels, asked in turns, each answer for their own', () => {
    const a = world([FIRST]);
    const b = world([NEXT]);
    for (let i = 0; i < 3; i++) {
      expect(at(a, 5)).toEqual(IN);
      expect(at(b, 5)).toEqual(OUT);
      expect(at(a, 105)).toEqual(OUT);
      expect(at(b, 105)).toEqual(IN);
    }
  });
});

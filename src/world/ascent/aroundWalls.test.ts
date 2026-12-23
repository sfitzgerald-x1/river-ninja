// A WALL IS FLOWN ROUND, NOT THROUGH (`wayRound` in closure.ts): where a wall stands in the straight line, the search tries the way over a point just outside
// one of its edges, or over the two edges of one end face, at its whole length. Here also what belongs to it: a wall run ends where its face ends, a round
// piece is judged by its circle, and the edge of a long thin wall is grabbed. Pads over a pit nobody lives in, or flat ground. Every distance comes
// from the exported tables or is worked out from the pieces' own coordinates; beside each row that is not reached stands one that is.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { WALL_RUN_MEASURED as WR } from '../wallReach';
import { airAcross, REACH, reachClosure, type Closure, type Rect } from './closure';

type Piece = Omit<Solid, 'id' | 'material'>;
type Start = { x: number; y: number; z: number };
const Y = 20; // (the pads' tops)
const piece = (tag: string, [x0, x1]: [number, number], [y0, y1]: [number, number], [z0, z1]: [number, number], more: Partial<Solid> = {}): Piece => ({ tag, box: box3(x0, y0, z0, x1, y1, z1), ...more });
const pad = (tag: string, x: [number, number], z: [number, number], more: Partial<Solid> = {}): Piece => piece(tag, x, [Y - 10, Y], z, more);
/** a wall from the pit's floor to far over every flight */
const wall = (x: [number, number], z: [number, number], more: Partial<Solid> = {}): Piece => piece('wall', x, [-40, 90], z, more);
const search = (pieces: Piece[], dom: Rect, starts: Start[], ground: 'pit' | 'flat' = 'pit'): Closure => {
  const level: Level = {
    ...makeTestLevel(), terrain: terrainFromFn(-80, -80, 2, 81, 81, () => (ground === 'pit' ? -40 : 0)), rivers: [], checkpoints: [], forts: [], decor: [],
    zones: ground === 'pit' ? [{ id: 1, kind: 'killVolume', box: box3(-80, -60, -80, 80, -30, 80) }] : [],
    solids: pieces.map((p, i): Solid => ({ ...p, id: i + 1, material: 'stone' })),
  };
  return reachClosure(level, dom, starts, [], { exact: true });
};
const stands = (cl: Closure, tag: string): boolean => cl.nodes.some((n, i) => n.solid?.tag === tag && cl.reached[i]);
const places = (cl: Closure): string[] => cl.nodes.flatMap((n, i) => (cl.reached[i] ? [`${n.solid?.tag} ${n.x} ${n.y} ${n.z}`] : [])).sort();
const far = (a: [number, number], b: [number, number]): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** the longest level flight from a run-up, and from standing */
const FLIGHT = airAcross(REACH.runMin, 0, 'solid'), STANDING = airAcross(0, 0, 'solid');
/** how far outside a wall's edge the search flies */
const OUT = 0.45;
/** a closed gap, and one he fits through (he is 0.7 m wide) */
const SHUT = 0.5, OPEN = 1;

// ---------------------------------------------------------------------------------------------------------------- one wall between two pads
const U = pad('U', [-1.5, 1.5], [-1, 2]), V = pad('V', [-1.5, 1.5], [10, 13]);
const onU: Start = { x: 0, y: Y, z: 0.5 }, onV: Start = { x: 0, y: Y, z: 11.5 };
const Z: [number, number] = [5.5, 6.5];
/** the searched area holds the points outside both ends of a wall this wide: a way refused is refused for its length */
const about = (half: number, z1 = 16): Rect => ({ x0: -Math.ceil(half + 2), z0: -4, x1: Math.ceil(half + 2), z1 });
/** the way from U's corner place (-1.5, 1.5) over both corners of the wall's end to V's edge, and what no way round is shorter than */
const roundIt = (half: number): number => {
  const x = -half - OUT;
  return far([-1.5, 1.5], [x, Z[0] - OUT]) + Z[1] - Z[0] + 2 * OUT + far([x, Z[1] + OUT], [-1.5, 10]) - 0.5;
};
const atLeast = (half: number): number => 2 * (half - 1.5) - 0.5;
const NARROW = 2, WIDEST = 1.5 + FLIGHT / 2 - 5, TOO_WIDE = 1.5 + FLIGHT / 2 + 1;

describe('a wall that stands alone over a pit', () => {
  it('is flown round, as far as the whole way is one flight', () => {
    expect(roundIt(NARROW)).toBeLessThan(FLIGHT);
    expect(roundIt(WIDEST)).toBeLessThan(FLIGHT);
    expect(atLeast(TOO_WIDE)).toBeGreaterThan(FLIGHT);
    for (const half of [NARROW, WIDEST]) expect(stands(search([U, V, wall([-half, half], Z)], about(half), [onU]), 'V'), `${2 * half} m wide`).toBe(true);
    expect(stands(search([U, V, wall([-TOO_WIDE, TOO_WIDE], Z)], about(TOO_WIDE), [onU]), 'V'), 'too wide').toBe(false);
  });

  it('is not flown round where a second wall closes the space beside it', () => {
    // (both reach too far out for a way round their other ends)
    const beside = (gap: number) => stands(search([U, V, wall([-TOO_WIDE, NARROW], Z), wall([NARROW + gap, TOO_WIDE], Z)], about(TOO_WIDE), [onU]), 'V');
    expect(beside(OPEN)).toBe(true);
    expect(beside(SHUT)).toBe(false);
  });

  it('the hops over a line behind it: the take-off places of the way round, all of them', () => {
    const line = (n: { z: number }) => n.z < 8;
    const cl = search([U, V, wall([-NARROW, NARROW], Z)], about(NARROW), [onU]);
    const all = cl.nodes.flatMap((n, i) => (n.solid?.tag === 'U' && cl.reached[i] ? [i] : []));
    expect(all.length).toBeGreaterThan(4);
    expect(cl.hopsOver(line)).toEqual(all);
    // (he stands on both sides of a wall that is too wide: nothing leads over the line)
    const none = search([U, V, wall([-TOO_WIDE, TOO_WIDE], Z)], about(TOO_WIDE), [onU, onV]);
    expect([stands(none, 'U'), stands(none, 'V')]).toEqual([true, true]);
    expect(none.hopsOver(line)).toEqual([]);
  });

  it('the order the pieces come in changes nothing', () => {
    const list = [U, V, wall([-NARROW, NARROW], Z), pad('W', [-1.5, 1.5], [20, 23]), wall([-NARROW, NARROW], [15.5, 16.5])];
    const [one, two] = [list, [...list].reverse()].map((q) => search(q, about(NARROW, 26), [onU]));
    expect(stands(one, 'W')).toBe(true);
    expect(places(two)).toEqual(places(one));
  });

  it('a slide-off top behind it: the way round is part of the one flight he has', () => {
    // (`half`: 8 m to the side of U's corner place. From the cap on it is 14 m less than a flight: with the straight line to the cap that would do, with the
    //  way round it does not; and straight on round the wall, not touching the cap, it is too far as well)
    const half = 8 + 1.5 - OUT, rest = Math.floor(FLIGHT) - 14, z = 13 + rest;
    const pieces = (shed: boolean, walled = true) => [U, pad('V', [-1.5, 1.5], [10, 13], { slideTop: shed }), pad('F', [-1.5, 1.5], [z, z + 3]), ...(walled ? [wall([-half, half], Z)] : [])];
    const x = -half - OUT;
    expect(10 - 1.5 - 0.5 + rest, 'by the straight line').toBeLessThan(FLIGHT);
    expect(Math.floor(roundIt(half) * 2) / 2 + rest, 'by the way round').toBeGreaterThan(FLIGHT);
    expect(far([-1.5, 1.5], [x, Z[1] + OUT]) + far([x, Z[1] + OUT], [-1.5, z]) - 0.5, 'past the cap').toBeGreaterThan(FLIGHT);
    const cl = search(pieces(true), about(half, z + 5), [onU]);
    expect(cl.nodes.some((n, i) => n.solid?.tag === 'V' && cl.touched[i]), 'he touches it').toBe(true);
    expect(stands(cl, 'F')).toBe(false);
    expect(stands(search(pieces(false), about(half, z + 5), [onU]), 'F'), 'where he can stand on it').toBe(true);
    expect(stands(search(pieces(true, false), about(half, z + 5), [onU]), 'F'), 'without the wall').toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------- off the end of a wall run
/** a post beside the face, too narrow for a run-up: by air he comes only as far as from standing. The faces end far off on its other side */
const S = pad('S', [0.2, 0.8], [0.2, 0.8]);
const onS: Start = { x: 0.5, y: Y, z: 0.5 };
const LEFT = -20;
/** the farthest gap off a run's end to a landing at the take-off's height, and where the longest run from S ends */
const OFF = (WR.jumpOff.full.same.max + ((WR.jumpOff.full.down2.max - WR.jumpOff.full.same.max) / 2) * WR.run.jump.endFeet) * REACH.slack;
const LAST = onS.x + WR.run.sprint.length.max;
const runDom: Rect = { x0: LEFT - 2, z0: -22, x1: 40, z1: 6 };

describe('the jump off the end of a wall run', () => {
  it('starts where the face really ends, or at the longest run where that comes first', () => {
    for (const end of [10.4, LAST + 6]) {
      const from = Math.min(end, LAST);
      expect((from - onS.x) % 0.5, 'not on a step of half a metre').toBeGreaterThan(0.1);
      const got = (gap: number) => stands(search([S, wall([LEFT, end], [-0.8, 0]), pad('V', [from + gap, from + gap + 3], [-1, 2])], runDom, [onS]), 'V');
      expect(OFF, 'the landing lies past the wall').toBeGreaterThan(end - from + 1);
      expect(got(OFF - 0.1), `a face to x ${end}`).toBe(true);
      expect(got(OFF + 0.1), `a face to x ${end}, too far`).toBe(false);
    }
  });

  it('comes down behind the wall’s end; behind one 12 m longer it does not', () => {
    const END = 10.4, X = 13, B = -14;
    const got = (more: number) => stands(search([S, wall([LEFT, END + more], [-0.8, 0]), pad('V', [X, X + 3], [B - 3, B])], runDom, [onS]), 'V');
    expect(far([onS.x, onS.z], [X, B]) - 0.5, 'too far by air').toBeGreaterThan(STANDING);
    expect(far([END, 0.5], [X, B])).toBeLessThan(OFF);
    // (past the longer one: from the last point of the run to the wall's end, and back to the landing)
    expect(END + 12 - LAST + far([END + 12, 0], [X + 3, B])).toBeGreaterThan(OFF);
    expect(got(0)).toBe(true);
    expect(got(12)).toBe(false);
  });

  it('goes round both corners of a rock 2.7 m thick', () => {
    // (the run ends short of the corner: over the far corner alone the way cuts the rock, over the near one alone too)
    const END = 15, T = 2.7, X: [number, number] = [11.5, 14.5], B = -10;
    const rock = (more: number) => search([S, wall([LEFT, END + more], [-T, 0]), pad('V', X, [B - 2, B])], runDom, [onS]);
    const way = (end: number): number => far([LAST, 0.5], [end + OUT, OUT]) + T + 2 * OUT + far([end + OUT, -T - OUT], [X[1], B]);
    const cuts = (a: [number, number], b: [number, number], z: number): boolean => a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) < END;
    expect(cuts([LAST, 0.5], [END + OUT, -T - OUT], 0), 'over the far corner alone').toBe(true);
    expect(cuts([END + OUT, OUT], [X[1] - 1, B - 1.5], -T), 'over the near corner alone').toBe(true);
    expect(way(END)).toBeLessThan(OFF);
    expect(LAST).toBeLessThan(END);
    expect(END + 12 - LAST + far([END + 12, -T], [X[1], B])).toBeGreaterThan(OFF);
    const cl = rock(0);
    expect(stands(cl, 'V')).toBe(true);
    expect(cl.hopsOver((n) => n.z > B / 2).map((i) => cl.nodes[i].solid?.tag)).toEqual(['S']);
    expect(stands(rock(12), 'V')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------- round posts
describe('two round posts in an opening', () => {
  /** posts 0.4 m thick, stated as long boxes that touch and fill the opening; `gap` m between their circles */
  const past = (gap: number, shape: 'cylinder' | 'box'): boolean => {
    const T = 0.4, w = gap + T; // (each box is as wide as from circle's middle to circle's middle)
    return stands(search([U, V, wall([-TOO_WIDE, -w], Z), wall([w, TOO_WIDE], Z), wall([-w, 0], [6 - T / 2, 6 + T / 2], { shape }), wall([0, w], [6 - T / 2, 6 + T / 2], { shape })], about(TOO_WIDE), [onU]), 'V');
  };
  it('0.9 m between the circles: through; 0.5 m: closed; as real boxes: closed', () => {
    expect(past(0.9, 'cylinder')).toBe(true);
    expect(past(SHUT, 'cylinder')).toBe(false);
    expect(past(0.9, 'box')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------- thin walls
describe('a wall 0.6 m thick, right across the level', () => {
  const T = 0.6, HIGH = 5, TOO_HIGH = 8, across: [number, number] = [-40, 40];
  const dom: Rect = { x0: -10, z0: -12, x1: 10, z1: 12 };
  it('the heights: over a jump and under the highest edge he grabs, and over that', () => {
    expect(HIGH).toBeGreaterThan(REACH.airRise);
    expect(HIGH).toBeLessThan(REACH.grab);
    expect(TOO_HIGH).toBeGreaterThan(REACH.up);
    expect(T).toBeLessThan(REACH.stem);
  });
  it('from flat ground he gets over one of 5 m, not over one of 8 m', () => {
    const over = (high: number) => { const cl = search([piece('wall', across, [-1, high], [0, T])], dom, [{ x: 0.5, y: 0, z: -8.5 }], 'flat'); return cl.nodes.some((n, i) => cl.reached[i] && !n.solid && n.z > 2); };
    expect(over(HIGH)).toBe(true);
    expect(over(TOO_HIGH)).toBe(false);
  });
  it('the same over a pit, where he cannot run along it first: he grabs its edge out of the flight', () => {
    const over = (high: number) => { const cl = search([pad('S', [-1.5, 1.5], [-7, -4]), piece('wall', across, [-40, Y + high], [0, T]), pad('F', [-1.5, 1.5], [4, 7])], dom, [{ x: 0, y: Y, z: -5.5 }]); return [stands(cl, 'wall'), stands(cl, 'F')]; };
    expect(over(HIGH)).toEqual([true, true]);
    expect(over(TOO_HIGH)).toEqual([false, false]);
  });
  it('a post as thin BOTH ways and as high is no landing place; a lower one, a wider one and a longer one are', () => {
    const top = (w: number, d: number, high: number, more: Partial<Solid> = {}) => {
      const cl = search([piece('post', [0, w], [-1, high], [0, d], more)], dom, [{ x: 0.5, y: 0, z: -5.5 }], 'flat');
      expect(cl.nodes.some((n) => n.solid?.tag === 'post'), 'its top is a place').toBe(true);
      return stands(cl, 'post');
    };
    expect(top(T, T, HIGH)).toBe(false);
    expect(top(T, T, HIGH, { shape: 'cylinder' })).toBe(false);
    expect(top(3, T, HIGH, { shape: 'cylinder' }), 'its circle is 0.6 m across').toBe(false);
    expect(top(T, T, REACH.airRise)).toBe(true);
    expect(top(REACH.stem, REACH.stem, HIGH)).toBe(true);
    expect(3, 'too short to run along').toBeLessThan(WR.face.minLength);
    expect(top(3, T, HIGH)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------- closed corners
describe('two walls that meet at a corner', () => {
  // (from every place on the near side at once: before the first wall, and east of the second)
  const near: Start[] = [];
  for (let x = -19.5; x < 20; x++) for (let z = -19.5; z < 20; z++) if (z < -1 || x > 1) near.push({ x, y: 0, z });
  for (const [gap, through] of [[-0.06, false], [0, false], [SHUT, false], [OPEN, true]] as const) it(`${gap} m between them: ${through ? 'through' : 'closed'}`, () => {
    const cl = search([piece('wall', [-40, -gap], [-1, 30], [-0.8, 0]), piece('wall', [0, 1], [-1, 30], [0, 40])], { x0: -20, z0: -20, x1: 20, z1: 20 }, near, 'flat');
    expect(cl.nodes.filter((n, i) => cl.reached[i] && !n.solid && (n.z < -1 || n.x > 1.2)).length).toBeGreaterThan(near.length / 2);
    expect(cl.nodes.some((n, i) => cl.reached[i] && n.x < -1 && n.z > 1)).toBe(through);
  }, 120_000);
});

// THE HOPS OVER A LINE DO NOT DEPEND ON WHAT WAS FOUND FIRST (Sol on #481, three times): `Closure.hopsOver`, read off the finished
// search. (1) A landing is marked once, from the first place that reaches it: a list read off the search's tree misses a second
// place with a hop to the same landing. (2) A place only reached by crossing the line and coming back has its hops too. (3) The
// wall runs' cache rounds a launch: with it, what is reached at the very end of a run hangs on which launch came first. Pads
// over a pit nobody lives in.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { highGrab, reachClosure } from './closure';

type Pad = [string, number, number];
const S: Pad = ['S', 0, 0];
const A: Pad = ['A', -14, 14];
const B: Pad = ['B', 14, 14];
const C: Pad = ['C', 0, 36];
function world(solids: Omit<Solid, 'id' | 'material'>[]): Level {
  return {
    ...makeTestLevel(), terrain: terrainFromFn(-60, -60, 2, 61, 81, () => -40), rivers: [], zones: [{ id: 1, kind: 'killVolume', box: box3(-60, -60, -60, 60, -30, 100) }], checkpoints: [], forts: [], decor: [],
    solids: solids.map((s, i): Solid => ({ ...s, id: i + 1, material: 'stone' })),
  };
}
/** 3 × 3 m pads at y 20 */
const pads = (list: Pad[]) => world(list.map(([tag, x, z]) => ({ box: box3(x - 1.5, 10, z - 1.5, x + 1.5, 20, z + 1.5), tag })));
const dom = { x0: -40, z0: -20, x1: 40, z1: 60 };
const near = (n: { z: number }) => n.z < 24;
const from = (l: Level) => {
  const cl = reachClosure(l, dom, [{ x: 0, y: 20, z: 0 }], [], { exact: true });
  return { cl, tags: [...new Set(cl.hopsOver(near).map((i) => cl.nodes[i].solid?.tag))].sort() };
};

describe('the hops over a line, whatever was found first', () => {
  it('two places share one landing: both are listed, in either order, and each alone', () => {
    // (the start itself is too far from C: 33 m edge to edge, and a level hop is allowed 32)
    expect(from(pads([S, A, C])).tags).toEqual(['A']);
    expect(from(pads([S, B, C])).tags).toEqual(['B']);
    expect(from(pads([S, A, B, C])).tags).toEqual(['A', 'B']);
    expect(from(pads([S, B, A, C])).tags).toEqual(['A', 'B']);
  });

  it('the diagnostic list, read off the search’s own tree, does miss one of them', () => {
    const { cl } = from(pads([S, A, B, C]));
    expect(new Set(cl.takeOffs(near).map((n) => n.solid?.tag)).size).toBe(1);
  });

  it('a near place only reached by crossing and coming back is listed with its own hop', () => {
    // (D: S, A and B are too far from it; C2, over the line, reaches it, and it reaches C2)
    const D: Pad = ['D', 30, 22];
    const C2: Pad = ['C2', 16, 40];
    const alone = from(pads([S, A, D])).cl;
    expect(alone.nodes.some((n, i) => n.solid?.tag === 'D' && alone.reached[i])).toBe(false);
    const { cl, tags } = from(pads([S, A, C, C2, D]));
    expect(tags).toEqual(['A', 'D']);
    for (const i of cl.hopsOver(near)) expect(cl.reached[i] && near(cl.nodes[i])).toBe(true);
  });

  it('an edge 6 to 6.7 m up is grabbed from as far as he lands 5.5 m up, not only from beside it; never one higher, or farther', () => {
    // (a 6 m deck for the run-up, its top at y 20; T's near face `gap` m from it, its top `up` m higher)
    const got = (gap: number, up: number): boolean => {
      const l = world([{ box: box3(-1.5, 10, -4.5, 1.5, 20, 1.5), tag: 'S' }, { box: box3(-3, 10, 1.5 + gap, 3, 20 + up, 7.5 + gap), tag: 'T' }]);
      const cl = reachClosure(l, dom, [{ x: 0, y: 20, z: 0 }]);
      return cl.nodes.some((n, i) => n.solid?.tag === 'T' && cl.reached[i]);
    };
    const far = highGrab(14, false);
    expect(far).toBeGreaterThan(16);
    for (const up of [6.05, 6.4, 6.69]) {
      expect(got(Math.floor(far) - 1, up), `${up} m up`).toBe(true);
      expect(got(Math.ceil(far) + 1, up), `${up} m up, too far`).toBe(false);
    }
    expect(got(3, 6.75)).toBe(false);
  });

  it('a bank of bare earth is climbed from its own foot up to 5.30 m (the measured 5.05 m and 5 %); a higher one is not', () => {
    // (level ground at y 0 up to z 10, the bank's top from z 12 on: a face one 2 m cell wide)
    const top = (high: number): boolean => {
      const l: Level = { ...world([]), terrain: terrainFromFn(-60, -60, 2, 61, 81, (_x, z) => (z <= 10 ? 0 : high)), zones: [] };
      const cl = reachClosure(l, dom, [{ x: 0, y: 0, z: 0 }]);
      return cl.nodes.some((n, i) => n.z > 13 && Math.abs(n.y - high) < 0.1 && cl.reached[i]);
    };
    for (const high of [3, 4.4, 5, 5.25]) expect(top(high), `${high} m`).toBe(true);
    for (const high of [5.4, 7]) expect(top(high), `${high} m`).toBe(false);
  });

  it('two launches 0.2 m apart in height along one wall, only the higher one’s run reaching P: P and its hop are found in either order', () => {
    // (LO beside the wall, HI behind it; P at the end of the run's reach; F over the line x 45, in reach of P alone)
    const wide = { x0: -10, z0: -12, x1: 58, z1: 12 };
    const over = (n: { x: number }) => n.x < 45;
    const LO = { box: box3(-0.95, 10, -2.2, 0.95, 20, -1), tag: 'LO' };
    const HI = { box: box3(-0.95, 10, -1, 0.95, 20.2, 0), tag: 'HI' };
    const wall = { box: box3(-3, 0, -4, 14.6, 45, -2.5), tag: 'wall' };
    const [lo, hi] = [{ x: 0.5, y: 20, z: -1.5 }, { x: 0.5, y: 20.2, z: -0.5 }];
    const run = (x: number, own: typeof LO[], starts: typeof lo[], exact: boolean) => {
      const P = { box: box3(x, 10, -3.5, x + 3, 20, -0.5), tag: 'P' };
      const F = { box: box3(47, 10, -3.5, 50, 20, -0.5), tag: 'F' };
      const cl = reachClosure(world([...own, wall, P, F]), wide, starts, [], { exact });
      return { p: cl.nodes.some((n, i) => n.solid?.tag === 'P' && cl.reached[i]), tags: [...new Set(cl.hopsOver(over).map((i) => cl.nodes[i].solid?.tag))] };
    };
    // (where P must stand: the first distance the lower launch alone misses and the higher one alone makes)
    let at = NaN;
    for (let x = 28; x < 39 && Number.isNaN(at); x += 0.05) if (run(x, [HI], [hi], true).p && !run(x, [LO], [lo], true).p) at = x;
    expect(at, 'a distance only the higher launch reaches').toBeGreaterThan(28);
    for (const starts of [[lo, hi], [hi, lo]]) {
      const r = run(at, [LO, HI], starts, true);
      expect(r.p).toBe(true);
      expect(r.tags).toEqual(['P']);
    }
    // (the order check still asks for `exact`: without it launches this close share the first one's run, so which launches share one depends on their order,
    //  and that can matter at the very end of a run's reach. Not for this P: the run goes to the wall's real end)
  });
});

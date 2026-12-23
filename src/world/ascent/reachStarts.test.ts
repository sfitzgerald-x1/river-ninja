// A REACH PROOF THAT BEGAN NOWHERE IS RED (Sol on #549). The four proofs round a fort (the reach pins, the woods' reach, the gates' wood, the Hollow
// Ronin's ledge) search through `reachFrom`: never from a boss's exit, and never with an empty search passing for "nobody gets there".
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Checkpoint, Fort, Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { woodReach } from '../journey/woodReach.testkit';
import { CLOSURE_OPTS } from './closure';
import { reachFrom, reachedPins } from './reachPins.testkit';

const DOM = { x0: -10, z0: -10, x1: 10, z1: 10 };
const cp = (id: number, x: number, z: number, y = 0, more: Partial<Checkpoint> = {}): Checkpoint => ({ id, pos: { x, y, z }, ...more }) as Checkpoint;
/** low ground south of z 0, a cliff 40 m high, high ground north of z 2: from below nobody gets up. The player's start far outside; one fort 2 */
const field = (checkpoints: Checkpoint[]): Level =>
  ({
    terrain: terrainFromFn(-80, -80, 1, 161, 161, (_x, z) => 20 * Math.max(0, Math.min(2, z))), zones: [], rivers: [], decor: [], checkpoints,
    forts: [{ id: 2, bounds: box3(-4, 0, -4, 4, 10, 4) } as Fort],
    spawns: { player: { x: 0, y: 0, z: 500 }, playerYaw: 0, enemies: [] },
    solids: [],
  }) as unknown as Level;
const sides = (L: Level) => {
  const cl = reachFrom(L, DOM, []);
  const y = cl.nodes.filter((_, i) => cl.reached[i]).map((n) => n.y);
  return { low: y.some((v) => v < 1), high: y.some((v) => v > 39) };
};
const NOWHERE = /began nowhere/;

describe('where a reach proof starts', () => {
  // (no Phase, as in the proofs)
  const was = CLOSURE_OPTS.phase;
  beforeAll(() => void (CLOSURE_OPTS.phase = 'never'));
  afterAll(() => void (CLOSURE_OPTS.phase = was));

  it('from a checkpoint in its box: below the cliff it stays below', () => {
    expect(sides(field([cp(1, 0, -5)]))).toEqual({ low: true, high: false });
  });
  it("never from a boss's exit; the same place as a plain checkpoint counts (the control)", () => {
    expect(sides(field([cp(1, 0, -5), cp(93, 0, 5, 40, { bossExit: 3 })]))).toEqual({ low: true, high: false });
    expect(sides(field([cp(1, 0, -5), cp(93, 0, 5, 40)]))).toEqual({ low: true, high: true });
  });
  it('red when it begins nowhere: no start in the box, only an exit, or a start with no footing', () => {
    expect(() => reachFrom(field([]), DOM, [])).toThrow(NOWHERE);
    expect(() => reachFrom(field([cp(1, 0, -60)]), DOM, [])).toThrow(NOWHERE);
    expect(() => reachFrom(field([cp(93, 0, 5, 40, { bossExit: 3 })]), DOM, [])).toThrow(NOWHERE);
    expect(() => reachFrom(field([cp(1, 0, 1, 20)]), DOM, []), 'a start on the cliff face: the list is not empty, the search is').toThrow(NOWHERE);
  });
  it("so are the reach pins and the woods' reach, which search through it", () => {
    const good = field([cp(1, 0, -5)]), none = field([]);
    expect(Object.keys(reachedPins(good))).toEqual(['2']);
    expect(() => reachedPins(none)).toThrow(NOWHERE);
    expect(() => woodReach(good, good, 2, [])).not.toThrow();
    expect(() => woodReach(none, none, 2, [])).toThrow(NOWHERE);
    expect(() => woodReach(good, none, 2, []), 'only the level with the wood').toThrow(NOWHERE);
  });
});

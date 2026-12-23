// THE REACH SEARCH's OPTION `CLOSURE_OPTS.slideTops`: under 'none' a top that sheds the player is no place to stand and none to take off from, and a solid that
// carries the flag gives no wall run; it stays an obstacle at its full height. 'stand' is the default: every recorded number on main is made with it.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { CLOSURE_OPTS, reachClosure } from './closure';

// a pit from x 4 to `far`, too wide for one flight of the search (24.1 m level onto bare ground); what stands in it decides.
// 36 m: a step half way takes him over. 29 m: a wall run does (13.75 m along the wall, then at most 18.4 m off its end), 36 m would be too far for it.
const STEP = 40, RUN = 33;
const level = (solids: object[], far: number): Level => ({
  terrain: terrainFromFn(-20, -12, 1, 81, 25, (x) => (x > 4 && x < far ? -30 : 0)), zones: [], rivers: [], decor: [], forts: [], checkpoints: [],
  spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] }, solids: solids as Solid[],
}) as unknown as Level;
const over = (solids: object[], slideTops: 'stand' | 'none', far = STEP): boolean => {
  CLOSURE_OPTS.slideTops = slideTops;
  const cl = reachClosure(level(solids, far), { x0: -18, z0: -10, x1: 58, z1: 10 }, [{ x: 0, y: 0, z: 0 }]);
  return cl.nodes.some((n, i) => cl.reached[i] && n.x > far);
};
const pillar = (o = {}) => ({ id: 1, box: box3(21, -30, -1, 23, 0, 1), material: 'stone', ...o });
// (a wall along the pit, beside the way: he can run on it)
const wall = (o = {}) => ({ id: 2, box: box3(2, -30, 1.2, 34, 9, 2), material: 'stone', ...o });

describe('a top that sheds him, in the search', () => {
  afterEach(() => void (CLOSURE_OPTS.slideTops = 'stand'));
  it('the default is what it always was', () => expect(CLOSURE_OPTS.slideTops).toBe('stand'));
  it('nothing in the pit: no way over, in either mode', () => expect([STEP, RUN].flatMap((far) => [over([], 'stand', far), over([], 'none', far)])).toEqual([false, false, false, false]));
  it('a pillar half way: a step for him; one that sheds him is none under `none`', () => {
    expect([over([pillar()], 'stand'), over([pillar()], 'none')]).toEqual([true, true]);
    expect([over([pillar({ slideTop: true })], 'stand'), over([pillar({ slideTop: true })], 'none')]).toEqual([true, false]);
  });
  it('a wall along the pit carries him over by a run; one that sheds him does not under `none`', () => {
    expect([over([wall()], 'stand', RUN), over([wall()], 'none', RUN)]).toEqual([true, true]);
    expect([over([wall({ slideTop: true })], 'stand', RUN), over([wall({ slideTop: true })], 'none', RUN)]).toEqual([true, false]);
  });
  it('it stays an obstacle at its full height: a shedding wall right across, 12 m high, shuts the way over the pillar', () => {
    const across = { id: 3, box: box3(30, -30, -12, 31, 12, 12), material: 'stone', slideTop: true };
    expect([over([pillar()], 'none'), over([pillar(), across], 'none')]).toEqual([true, false]);
  });
});

// "Drop tree climbing: trees are scenery you collide with at the base" (user ruling): a 'trunk' solid is never jumped
// and never stood on by blade steering — always walked around, whatever its height (a 1.8 m column is under the
// obstacle-jump clearance, ≈ 1.82 m, and would otherwise be leapt onto).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { MOVE } from '../shared/tuning';
import { at, flatLevel, setup, solid, spawn } from './testkit';

const column = (x: number, z: number, h = 1.8, r = 0.25, trunk = true): Solid => {
  const s = solid(box3(x - r, 0, z - r, x + r, h, z + r), 'wood');
  return trunk ? { ...s, tag: 'trunk' } : s;
};
/** Two staggered rows of columns across the blade's line (x = 0), one of them right on it. */
const stand = (trunk: boolean): Solid[] => [
  ...[-3.6, -1.8, 0, 1.8, 3.6].map((x) => column(x, 4, 1.8, 0.25, trunk)),
  ...[-2.7, -0.9, 0.9, 2.7].map((x) => column(x, 7.5, 1.8, 0.25, trunk)),
];

describe('trunks are scenery: walked around, never jumped, never stood on', () => {
  for (const mode of ['walking (patrol)', 'chasing (alert)'] as const)
    it(`1.8 m 'trunk' columns in a blade's path, ${mode}: it gets through, never a jump, feet never above a step`, () => {
      const route = [at(0, 0, -2), at(0, 0, 14)];
      const w = setup([spawn(990, route[0], 0, mode === 'walking (patrol)' ? { patrol: route } : {})], mode === 'chasing (alert)' ? at(0, 0, 12) : at(60, 0, 60), flatLevel(stand(true)));
      const n = w.ninjas[0];
      if (mode === 'chasing (alert)') n.notice(w.ctx(), w.player.pos, 'group');
      let maxFeet = 0;
      let reached = false;
      w.run(20, emptyInput(), () => {
        w.player.health.invuln = 5;
        maxFeet = Math.max(maxFeet, n.pos.y);
        if (n.pos.z > 9) reached = true;
      });
      const jumps = w.events('jump', (p) => (p as { id: number }).id === 990).length;
      expect(jumps, 'jumps').toBe(0);
      expect(maxFeet).toBeLessThanOrEqual(MOVE.stepHeight + 0.01);
      expect(reached, `${mode}: through the stand (z ${n.pos.z.toFixed(2)})`).toBe(true);
    });
  it('control: the same 1.8 m columns WITHOUT the trunk tag are jumped (the check above can see a jump)', () => {
    const route = [at(0, 0, -2), at(0, 0, 14)];
    const solids = [column(0, 3, 1.8, 0.6, false), ...[-1.2, 1.2].map((x) => solid(box3(x - 0.6, 0, 2.4, x + 0.6, 1.8, 3.6), 'wood'))];
    const w = setup([spawn(991, route[0], 0, { patrol: route })], at(60, 0, 60), flatLevel(solids));
    w.run(10, emptyInput());
    expect(w.events('jump', (p) => (p as { id: number }).id === 991).length).toBeGreaterThan(0);
    void distXZ;
  });
});

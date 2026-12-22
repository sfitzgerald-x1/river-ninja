// ON FOOT FIRST (the K3 terrace, found when two unrelated walls left leg 3): a player on a DECK that lies level with the
// ground beside it — its own surface to the route search, whose only link up is the ledge on its low, far side — below a
// blade on a terrace. The blade walks down to him; it does not go past him to climb back up, nor stand at the edge throwing.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { at, flatLevel, setup, spawn } from './testkit';

const PI = Math.PI;
/** z ≥ 12: a terrace at 6.2; 2 … 11: ground at 3; south of the deck (z < −3): ground at 0. The deck: z −3 … 2, top 3.05. */
const terrace = (): Level => flatLevel([{ id: 1, box: box3(-6, -1, -3, 6, 3.05, 2), material: 'wood' } as Solid], [], (_x, z) => (z >= 12 ? 6.2 : z >= 2 ? 3 : 0));

describe('a player on a deck level with the ground beside it', () => {
  it('the blade on the terrace above comes down on foot and strikes; it is never "covering" on the way', () => {
    const w = setup([spawn(7401, at(0, 6.2, 18), PI)], at(0, 3.1, 0), terrace(), 0);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let down = -1, struck = -1, threw = 0;
    for (let i = 0; i < 480 && struck < 0; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      if (down < 0 && n.pos.y < 4) down = i / 60;
      if (n.debug().action === 'throwWindup') threw++;
      if (n.debug().action === 'windup') struck = i / 60;
      expect(n.debug().pursuit?.[0]?.kind, `t ${(i / 60).toFixed(2)}`).not.toBe('ledge');
    }
    expect(down).toBeGreaterThan(0);
    expect(down).toBeLessThan(3.5);
    expect(struck).toBeGreaterThan(0);
    expect(struck).toBeLessThan(6);
    expect(threw).toBe(0);
  });
  it('a player it cannot walk to is still climbed to (a 3 m block beside it: the ledge is the way)', () => {
    const w = setup([spawn(7402, at(0, 0, 10), PI)], at(0, 3.05, 0), flatLevel([{ id: 2, box: box3(-3, -1, -3, 3, 3, 3), material: 'stone' } as Solid]), 0);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let up = false;
    for (let i = 0; i < 600 && !up; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      up = n.pos.y > 2.8;
    }
    expect(up).toBe(true);
  });
});

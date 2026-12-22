// ON FOOT FIRST (the K3 terrace, found when two unrelated walls left leg 3): a player on a DECK that lies level with the
// ground beside it — its own surface to the route search, whose only link up is the ledge on its low, far side — below a
// blade on a terrace. The blade walks down to him; it does not go past him to climb back up, nor stand at the edge throwing.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { canWalk } from './steer';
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
  /** What it does until its first wind-up at him: when that is, how often it throws, its route's first link on every step. */
  const watch = (level: Level, from: { x: number; y: number; z: number }, he: { x: number; y: number; z: number }) => {
    const w = setup([spawn(7403, from, PI)], he, level, 0);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let struck = Infinity, threw = 0, turns = 0, last = '';
    for (let i = 0; i < 720 && struck === Infinity; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      const a = n.debug().action, k = n.debug().pursuit?.length ? 'climb' : 'foot';
      if (a === 'throwWindup') threw++;
      if (a === 'windup') struck = i / 60;
      if (a === 'none' && n.pos.y > 1 && k !== last) { if (last) turns++; last = k; }
    }
    return { struck, threw, turns };
  };
  const deck = (id: number, z0: number, z1: number, x0 = -4, x1 = 4): Solid => ({ id, box: box3(x0, -1, z0, x1, 3, z1), material: 'wood' }) as Solid;
  it('level with him but no ground between: it climbs, and does not first stand in the dip as if there were no way', () => {
    // a natural terrace level with his deck (z −3 … 3), a dip at 0 between them; the red near the terrace's edge. It strikes when
    // it does without the rule (3.1 and 3.9 s); told there is no way up, it stood in the dip first (5.0 s, both)
    for (const [edge, top, by] of [[6, 3, 3.5], [6, 4, 3.5], [7, 3.5, 4.3]] as const) {
      const l = flatLevel([{ ...deck(3, -3, 3), box: box3(-4, -1, -3, 4, top, 3) } as Solid], [], (_x, q) => (q >= edge ? top : 0));
      expect(watch(l, at(0, top, edge + 0.6), at(0, top + 0.05, 0)).struck, `dip ${edge - 3} m, ${top} m deep`).toBeLessThan(by);
    }
    // two decks of one height
    expect(watch(flatLevel([deck(4, -3, 3), deck(5, 9, 15)]), at(0, 3.05, 12), at(0, 3.05, 0)).struck).toBeLessThan(4.5);
  });
  it('round a wall in the straight line it still goes on foot; a wall too wide to see round leaves the climb', () => {
    const base = (x0: number, x1: number): Level => flatLevel([{ id: 6, box: box3(-6, -1, -3, 6, 3.05, 2), material: 'wood' } as Solid, { id: 7, box: box3(x0, 3, 6, x1, 7, 6.6), material: 'stone' } as Solid], [], (_x, z) => (z >= 2 ? 3 : 0));
    const narrow = base(-1.2, 1.2), wide = base(-20, 20);
    expect(canWalk(new PhysicsWorld(narrow), at(0, 3, 12), at(0, 3.05, 0))).toBe(true);
    expect(canWalk(new PhysicsWorld(wide), at(0, 3, 12), at(0, 3.05, 0))).toBe(false);
    const r = watch(narrow, at(0, 3, 12), at(0, 3.1, 0));
    expect(r.struck, 'sooner than by the climb (3.1 s)').toBeLessThan(2.6);
    expect(r.turns).toBe(0);
  });
});

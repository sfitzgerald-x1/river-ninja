// The Bandit King CAUGHT ON A DETOUR in his own camp: the route round a barricade leads through a gap where his body catches the corner by a few cm. The search says there is a
// way, so nothing else took over, and he pressed against the corner for as long as the player stood still (86 s in one of his
// recorded fights, decent seed 58, on a draft of his planner; from x -12.79 here it held him for all of the 30 s on main too).
import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { fortBenchLevel } from './fortBench';
import { setupReal } from './kingkit';

describe('the Bandit King caught at a corner on his way round', () => {
  it('he comes away from it within 8 s and gets to the player, from every place beside it', () => {
    const lv = fortBenchLevel();
    const spawn = lv.spawns.enemies.find((e) => e.boss === 'banditKing')!;
    const held: string[] = [];
    for (const x of [-12.8, -12.79, -12.78, -12.77, -12.76, -12.74]) {
      const w = setupReal([{ ...spawn }], { x: 0, y: 0, z: 8 }, lv, 0, { henchmen: false, check: false });
      const p = w.player, king = w.king()!;
      const hold = (at: { x: number; y: number; z: number }, s: number, each?: () => void) => {
        for (let i = 0; i < Math.round(s * 60); i++) {
          Object.assign(p.pos, at);
          Object.assign(p.vel, { x: 0, y: 0, z: 0 });
          p.health.hp = p.health.max;
          w.step(scriptedInput([], [], [], 0));
          each?.();
        }
      };
      hold({ x: 0, y: 0, z: 0 }, 3);
      expect(king.bossInfo().engaged).toBe(true);
      // behind the barricade (x -12 to -10, z -11 to -9), he on the other side of it at the gap to the palisade
      Object.assign(king.pos, { x, y: 0, z: -8.2 });
      Object.assign(king.vel, { x: 0, y: 0, z: 0 });
      // …already on his detour, as there: until a line to the player opens he starts nothing
      Object.assign(king as unknown as Record<string, unknown>, { campDetouring: true, campProg: { d: 2.3, t: w.sim.time, walked: 0 }, campSeen: w.sim.time, plan: null });
      let from = { ...king.pos }, since = w.sim.time, longest = 0, near = Infinity;
      hold({ x: -5.35, y: 0, z: -11.33 }, 30, () => {
        const t = w.sim.time;
        if (distXZ(from, king.pos) >= 0.5 || !['approach', 'hold'].includes(king.currentState())) { from = { ...king.pos }; since = t; }
        longest = Math.max(longest, t - since);
        near = Math.min(near, distXZ(king.pos, p.pos));
      });
      if (longest > 8 || near > 3.5) held.push(`x ${x}: held ${longest.toFixed(1)} s, nearest ${near.toFixed(1)} m`);
    }
    expect(held).toEqual([]);
  }, 60_000);
});

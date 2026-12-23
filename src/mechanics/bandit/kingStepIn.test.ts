// A player who stands in the water beside the Bandit King's fort: water deeper than 0.15 m ended the step-in of his flurry (a rule made for his charge). He stopped 2.2 m away, a few
// centimetres out of his reach, and did nothing for as long as the player stood there.
import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { setupReal } from './kingkit';

describe('the Bandit King before a player who stands in the water', () => {
  it('he strikes him there, and does not stand before him doing nothing', () => {
    const lv = buildJourney(1);
    const spawn = lv.spawns.enemies.find((e) => e.boss === 'banditKing')!;
    const wrong: string[] = [];
    for (const [name, from, to] of [
      ['the stream east of his fort, 0.3 m deep', [20.34, -128.47], [18, -134]],
      ['the stream south-east of it, 0.4 m deep', [29.53, -162.34], [24, -160]],
    ] as [string, [number, number], [number, number]][]) {
      const w = setupReal([{ ...spawn }], { ...spawn.pos, x: spawn.pos.x + 3 }, lv, 0, { henchmen: false, check: false });
      const p = w.player, king = w.king()!, ph = w.sim.physics;
      const ground = ([x, z]: [number, number]): Vec3 => ({ x, y: ph.groundHeight(x, z, 40).y + 0.01, z });
      const hold = (at: Vec3, s: number, each?: (t: number) => void) => {
        for (let i = 1; i <= s * 60; i++) {
          Object.assign(p.pos, at);
          Object.assign(p.vel, { x: 0, y: 0, z: 0 });
          p.health.hp = p.health.max;
          w.step(scriptedInput([], [], [], 0));
          each?.(i / 60);
        }
      };
      hold({ x: spawn.pos.x + 3, y: spawn.pos.y, z: spawn.pos.z }, 4);
      expect(king.bossInfo().engaged).toBe(true);
      Object.assign(king.pos, ground(from));
      Object.assign(king.vel, { x: 0, y: 0, z: 0 });
      let hits = 0, stood = { ...king.pos }, since = 0, longest = 0;
      w.sim.events.on('hit', (e) => {
        if (e.targetId === p.id && e.attackerId === king.id) hits++;
      });
      hold(ground(to), 20, (t) => {
        if (distXZ(king.pos, stood) >= 0.5 || !['approach', 'hold'].includes(king.currentState())) [stood, since] = [{ ...king.pos }, t];
        longest = Math.max(longest, t - since);
      });
      if (hits < 3 || longest > 4) wrong.push(`${name}: ${hits} hits in 20 s, stood before him for ${longest.toFixed(1)} s`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

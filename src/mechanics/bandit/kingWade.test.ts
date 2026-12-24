// The Bandit King at the limit of the water he wades: a step was refused whenever it ended in water over the limit, also one that led OUT of it; from standing his first step is
// less than a centimetre, so he stood there for as long as the player stayed where he was, though his planner knew the way (the stream north-east of his fort; the old deep pool).
import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import type { SimContext } from '../../core/contract';
import { BANDIT_MOAT_ON } from '../../world/banditMoat';
import { BANDIT_KING } from '../shared/tuning';
import { KING_AI } from './king';
import { setupReal } from './kingkit';

describe('the Bandit King at the limit of the water he wades', () => {
  // (with the moat its bank is a wall to one edge of his body, too steep to walk: without `wayAside` he pushes against it for 8 s)
  it.each([['as the ground was', false], ['with the moat round his fort', true]] as const)('%s: he comes out of it and gets to the player, and goes no deeper on the way', (_name, moat) => {
    const was = BANDIT_MOAT_ON.on;
    BANDIT_MOAT_ON.on = moat;
    const lv = buildJourney(1);
    BANDIT_MOAT_ON.on = was;
    const spawn = lv.spawns.enemies.find((e) => e.boss === 'banditKing')!;
    const wrong: string[] = [];
    for (const [name, from, to, near, time] of [
      // (5 m: he may stop on the causeway, two metres above the player, and throw from there)
      ['the stream, a player by the causeway', [18, -116.3], [-10, -115.7], 5, 30],
      ['the stream, a player in the west', [18.6, -116.9], [-28, -140], 3.5, 30],
      ['the old pool, a player in the west', [14, -110], [-28, -140], 3.5, 30],
      // (only his second look finds the way there, groundPath.ts `footing`; from the bank above the player he throws)
      ['the stream, a player in the south', [18, -116.3], [-8, -165], 10, 45],
    ] as [string, [number, number], [number, number], number, number][]) {
      const w = setupReal([{ ...spawn }], { ...spawn.pos, x: spawn.pos.x + 3 }, lv, 0, { henchmen: false, check: false });
      const p = w.player, king = w.king()!, ph = w.sim.physics;
      const ground = ([x, z]: [number, number]): Vec3 => ({ x, y: ph.groundHeight(x, z, 40).y + 0.01, z });
      const wet = () => (king as unknown as { waterDepth(c: SimContext, x: number, z: number, y: number): number }).waterDepth({ physics: ph } as unknown as SimContext, king.pos.x, king.pos.z, king.pos.y);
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
      const at = ground(to), start = wet();
      let stood = { ...king.pos }, since = 0, longest = 0, there = Infinity, deepest = 0;
      hold(at, time, (t) => {
        if (there < Infinity) return;
        if (distXZ(king.pos, at) < near) there = t;
        if (distXZ(king.pos, stood) >= 0.5 || !['approach', 'hold'].includes(king.currentState())) [stood, since] = [{ ...king.pos }, t];
        longest = Math.max(longest, t - since);
        deepest = Math.max(deepest, wet());
      });
      const most = Math.max(start, BANDIT_KING.pursuit.wadeDepth + KING_AI.wadeSlack) + 0.02;
      if (longest > 4 || there > time || deepest > most) wrong.push(`${name}: stood ${longest.toFixed(1)} s, there after ${there.toFixed(1)} s, ${deepest.toFixed(2)} m deep (at most ${most.toFixed(2)}, from ${start.toFixed(2)})`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

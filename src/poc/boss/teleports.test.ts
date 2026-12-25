import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createShogun, type Shogun } from '../../mechanics/boss';
import { isBossActor, spawnEnemies } from '../../mechanics/shared/enemy';
import { stubShuriken, StubPlayer } from '../../mechanics/shared/testing/stubs';
import { DROP } from '../../mechanics/shared/tuning';
import { PLAYER_START, TELEPORTS } from './teleports';

describe('boss POC teleports (S5)', () => {
  it('wall top → plunge reaches the ambush window while he is still dormant; then the courtyard', () => {
    expect(TELEPORTS.map((t) => t.name.split(' ')[0])).toEqual(['south', 'plunge', 'courtyard', 'outside', 'south']);
    const level = makeTestLevel();
    const sim = new Sim(level);
    const player = new StubPlayer({ spawn: PLAYER_START });
    sim.add(player);
    spawnEnemies(level, { shogun: createShogun }, { shuriken: stubShuriken }, (a) => sim.add(a));
    const boss = sim.actors.find(isBossActor) as unknown as Shogun;
    const go = (i: number) => {
      const t = TELEPORTS[i];
      player.pos.x = t.pos.x;
      player.pos.y = t.pos.y;
      player.pos.z = t.pos.z;
      player.vel.x = player.vel.y = player.vel.z = 0;
    };
    const run = (n: number, each?: () => void) => {
      for (let i = 0; i < n; i++) {
        sim.step(emptyInput(), FIXED_DT);
        each?.();
      }
    };
    run(10);
    go(0); // wall top: outside the courtyard, he stays dormant
    run(60);
    expect(boss.currentState()).toBe('dormant');
    go(1); // plunge: falling over his head
    let window = 0;
    // (majors are never assassinated: the plunge is an AMBUSH — a drop attack onto him while he is dormant)
    run(60, () => {
      const above = player.pos.y > boss.pos.y + 2.9 && Math.hypot(player.pos.x - boss.pos.x, player.pos.z - boss.pos.z) <= DROP.aimRadius;
      if (boss.currentState() === 'dormant' && above) window++;
      expect(boss.canBeAssassinatedBy(player)).toBe(false);
    });
    expect(window).toBeGreaterThan(5); // ≥ 0.08 s to start the drop
    expect(boss.currentState()).toBe('dormant');
    go(2); // courtyard, in plain view: he engages
    run(5);
    expect(boss.bossInfo().engaged).toBe(true);
  });
});

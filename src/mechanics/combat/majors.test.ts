// C5 — NO ASSASSINATION ON MAJORS (user: "assassination should not work on major enemies"). Shared isMajorEnemy keeps
// the heavy samurai and every shogun / boss out of findAssassinationTarget; combat verifies it with the REAL modules:
// no assassination behind / above a major (a heavy offers a backstab, a boss nothing), attack there is a swipe or drop attack, and those hits carry what the
// receiver needs for its own AMBUSH rule (attackerId, kind, pos). Light blades are assassinated as before.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { createShogun } from '../boss';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createPlayer } from '../player';
import type { EnemyActor, EnemyFactory } from '../shared/enemy';
import { isMajorEnemy } from '../shared/perception';
import type { PlayerOptions } from '../shared/player';
import { AT, makeArena, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };

/** Add a real enemy (unaware, facing +Z = away from a player standing at lower z). */
function addEnemy(w: Arena, make: EnemyFactory, spawn: Partial<EnemySpawn> & { id: number; kind: EnemySpawn['kind']; pos: EnemySpawn['pos'] }): EnemyActor {
  const e = make({ yaw: 0, groupId: 900 + spawn.id, ...spawn } as EnemySpawn, w.sim.level as Level, { shuriken: w.kit.shuriken });
  w.sim.add(e);
  return e;
}
const HEAVY = (w: Arena, z: number) => addEnemy(w, createHeavy, { id: 300, kind: 'ninja', class: 'heavy', pos: AT(-20, z) } as never);
const SHOGUN = (w: Arena, z: number) => addEnemy(w, createShogun, { id: 310, kind: 'shogun', pos: AT(-20, z) });
const BLADE = (w: Arena, z: number) => addEnemy(w, createNinja, { id: 320, kind: 'ninja', pos: AT(-20, z) });

describe('C5: majors cannot be assassinated (real heavy samurai, legacy shogun); light blades still can', () => {
  useDepth(ALL_ON);
  for (const [name, make, gap, prompt] of [
    ['heavy samurai', HEAVY, 1.9, 'Backstab'], // (the user, 25 Dec: three times the damage for one who sneaks up on him)
    ['legacy shogun', SHOGUN, 2.3, null], // ("bosses are completely immune and do not have the prompt at all")
  ] as const) {
    it(`${name}: sneaking behind it shows ${prompt ?? 'no prompt'}, never an assassination; attack is a swipe whose hit carries attackerId / kind / pos`, () => {
      const w = makeArena(real, AT(-20, 0), 0);
      const e = make(w, gap);
      expect(isMajorEnemy(e)).toBe(true);
      w.settle();
      for (let k = 0; k < 15; k++) {
        w.step(w.input(['sneak']));
        expect([null, prompt], `step ${k}`).toContain(w.kit.combat.hud().prompt);
      }
      expect(w.kit.combat.hud().prompt, 'right behind it').toBe(prompt);
      expect(['unaware', 'suspicious']).toContain(e.awareness());
      w.clear();
      w.step(w.input(['sneak'], ['attack']));
      w.step(w.input(['sneak'], [], ['attack']), 20);
      expect(w.events('assassinate')).toHaveLength(0);
      expect(w.events('swipe')).toHaveLength(1);
      const h = w.events('hit').find((x) => x.targetId === e.id);
      expect(h, 'the swipe lands').toBeDefined();
      expect(h).toMatchObject({ attackerId: w.p.id, kind: 'swipe' });
      expect(h!.pos).toBeDefined();
    });

    it(`${name}: no plunge prompt from above; attack while falling is a DROP ATTACK (kind 'drop', from above)`, () => {
      const w = makeArena(real, AT(-20, gap - 1.2, 7), 0);
      const e = make(w, gap);
      w.step();
      let prompted = false;
      let n = 0;
      while (w.p.vel.y >= 0 && n++ < 10) {
        w.step();
        if (w.kit.combat.hud().prompt) prompted = true;
      }
      w.step();
      if (w.kit.combat.hud().prompt) prompted = true;
      expect(prompted).toBe(false);
      w.clear();
      w.tap('attack');
      n = 0;
      while (!w.log.some((x) => (x[0] as string) === 'dropImpact') && n++ < 90) w.step();
      expect(w.events('assassinate')).toHaveLength(0);
      expect(w.log.some((x) => (x[0] as string) === 'dropStart')).toBe(true);
      const h = w.events('hit').find((x) => x.targetId === e.id);
      expect(h, 'the drop lands on it').toBeDefined();
      expect(h).toMatchObject({ attackerId: w.p.id, kind: 'drop' });
      expect(h!.pos.y).toBeGreaterThan(e.pos.y); // struck from above
    });
  }

  it('a light blade (unaware, back turned): the prompt shows and attack assassinates it, as before', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    const e = BLADE(w, 1.6);
    expect(isMajorEnemy(e)).toBe(false);
    w.settle();
    w.step(w.input(['sneak']), 12);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.step(w.input(['sneak'], ['attack']));
    w.step(w.input(['sneak']), 30);
    expect(w.events('assassinate')).toHaveLength(1);
    expect(e.alive()).toBe(false);
  });
});

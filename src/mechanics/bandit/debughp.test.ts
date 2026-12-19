// TEST BUILDS ONLY: EnemySpawn.debugHp (the game's `?bosshp=N`, a practice run) is the King's starting and max health;
// absent, nothing changes.
import { describe, expect, it, vi } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING, COMBAT } from '../shared/tuning';
import { kingSpawn } from './arena';
import { ascentCampLevel } from './ascent';
import { fight } from './bots';
import { at, setupReal } from './kingkit';

vi.setConfig({ testTimeout: 60_000 });

const sealed = () => {
  const lv = ascentCampLevel();
  lv.forts = lv.forts.map((f) => ({ ...f, seal: [box3(-3, 0, 20, 3, 4, 20.5)] }));
  return lv;
};

describe('EnemySpawn.debugHp (test builds): the King spawns with it as his health', () => {
  it('debugHp 40: he spawns at 40 / 40; one heavy combo kills him; bossDefeated fires once; the exit seal opens', () => {
    const spawn = { ...kingSpawn(), debugHp: 40 } as EnemySpawn;
    const w = setupReal([spawn], at(4, 0, 3.5), sealed(), 0, { henchmen: false, autoRespawn: false });
    const k = w.king();
    w.run(0.2);
    expect(k.hp()).toBe(40);
    expect(k.maxHp()).toBe(40);
    k.notice(w.ctx(), w.player.pos, 'hit');
    w.run(0.2);
    // the light-light-heavy combo's three blows (his guard halves each outside an opening)
    for (const [i, s] of COMBAT.swipes.entries()) {
      if (!k.alive()) break;
      deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: s.damage, heavy: i === COMBAT.swipes.length - 1, knockback: 0 }));
      w.run(0.2);
    }
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'heavy' as never, damage: 40, heavy: true, knockback: 0 }));
    w.run(0.5);
    expect(k.alive()).toBe(false);
    expect(w.events('bossDefeated')).toHaveLength(1);
    expect(w.events('gate', (e) => e.seal === true && e.closed === false)).toHaveLength(1);
  });

  it('absent: he spawns at his tuned health and max (nothing else reads the field), and a seeded fight replays tick for tick', () => {
    const w = setupReal([kingSpawn()], at(4, 0, 3.5), ascentCampLevel(), 0, { henchmen: false, autoRespawn: false });
    expect(w.king().hp()).toBe(BANDIT_KING.hp);
    expect(w.king().maxHp()).toBe(BANDIT_KING.hp);
    const trace = () => {
      const out: string[] = [];
      fight('decent', 1, { camp: 'ascent', maxTime: 20, onStep: (u) => out.push(`${u.king().pos.x.toFixed(4)},${u.king().pos.z.toFixed(4)},${u.king().hp()},${u.player.pos.x.toFixed(4)},${u.player.hp()}`) });
      return out;
    };
    const a = trace();
    const b = trace();
    expect(a.length).toBeGreaterThan(100);
    expect(b).toEqual(a);
  });
});

// A10 against the REAL receivers (blade, archer, bandit grunt): the finisher is EXECUTED by the receiver's own rule
// (HitResultEx.executed) and heals; an unaware one assassinated from behind heals by the stealth row. Probe-armed: a
// receiver class without `finishable()` (main before the enemies' E-FINISH) is skipped.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createArcher } from '../archer';
import { createBandit } from '../bandit';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyFactory } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { REWARD } from '../shared/tuning';
import { SLIDE_HIT } from './playerCombat';
import { AT, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const ev = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
const phase = (w: Arena) => (w.kit.combat as unknown as { phase(): string }).phase();
const CLASSES: [string, EnemyFactory][] = [
  ['blade', createNinja],
  ['archer', createArcher],
  ['bandit', createBandit],
];
const hurt = (w: Arena, pips: number) => {
  const ctx = w.sim.context(emptyInput(), FIXED_DT);
  const from = { id: 999, pos: { x: w.p.pos.x + 5, y: 0, z: w.p.pos.z - 5 } };
  deliverHit(ctx, w.p, makeHit(from, w.p, { kind: 'enemySlash', damage: pips, knockback: 0, heavy: false }));
  w.step(emptyInput(), stepAt(1.2));
};
const spawnAhead = (w: Arena, make: EnemyFactory, dz: number, yaw: number): Actor => {
  const e = make({ id: 900, kind: 'ninja', pos: { x: -20, y: 0, z: w.p.pos.z + dz }, yaw, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
  w.sim.add(e);
  return e;
};

describe('A10 on the REAL receivers', () => {
  useDepth(ALL_ON);
  for (const [name, make] of CLASSES) {
    it(`${name}: knocked down / staggered, the Finish prompt and the attack button EXECUTE it (the receiver's own rule) — the finisher event, kind 'finisher', a whole-pip heal`, () => {
      const w = makeArena(real, AT(-20, 0), 0, []);
      w.settle();
      const e = spawnAhead(w, make, 1.6, Math.PI);
      if (typeof (e as { finishable?: unknown }).finishable !== 'function') return; // (no E-FINISH receiver on this tree)
      w.step(emptyInput(), 2);
      hurt(w, 2);
      const ctx = () => w.sim.context(emptyInput(), FIXED_DT);
      const fin = () => (e as unknown as { finishable(): boolean }).finishable();
      deliverHit(ctx(), e, makeHit(w.p, e, { kind: SLIDE_HIT, damage: 1, knockback: 0, heavy: true }));
      if (!fin()) deliverHit(ctx(), e, makeHit(w.p, e, { kind: 'heavy', damage: 1, knockback: 0, heavy: true, poiseDamage: 999 }));
      let k = 0;
      // (an archer keeps its distance and a bandit is pushed back by the hit: walk in until the prompt shows)
      while (w.kit.combat.hud().prompt !== 'Finish' && k++ < 60) w.step(w.input(Math.hypot(e.pos.x - w.p.pos.x, e.pos.z - w.p.pos.z) > 1.8 ? ['forward' as Action] : []));
      expect(fin(), `${name} is finishable`).toBe(true);
      expect(w.kit.combat.hud().prompt).toBe('Finish');
      const hp0 = w.p.hp();
      w.clear();
      w.step(w.input([], ['attack']));
      expect(w.events('hit').find((h) => h.targetId === e.id)?.kind).toBe('finisher');
      k = 0;
      while (phase(w) !== 'idle' && k++ < 90) w.step(w.input([]));
      expect(e.alive()).toBe(false);
      expect(ev(w, 'finisher')).toHaveLength(1);
      expect(ev(w, 'heal')).toEqual([{ amount: REWARD.streak.finisherHeal[0], source: 'finisher' }]);
      expect(w.p.hp()).toBe(hp0 + REWARD.streak.finisherHeal[0]);
      expect(ev(w, 'playerKill')[0]).toMatchObject({ how: 'finisher' });
    });
    it(`${name}: an UNAWARE one assassinated from behind heals by the stealth row (+${REWARD.stealth.heal[0]})`, () => {
      const w = makeArena(real, AT(-20, 0), 0, []);
      w.settle();
      const e = spawnAhead(w, make, 1.8, 0);
      w.step(emptyInput(), 2);
      hurt(w, 2);
      if ((e as unknown as { awareness(): string }).awareness() !== 'unaware') return;
      w.step(w.input(['sneak' as Action]), 15);
      w.clear();
      w.step(w.input(['sneak' as Action], ['attack']));
      let k = 0;
      while (phase(w) !== 'idle' && k++ < 120) w.step(w.input(['sneak' as Action]));
      expect(ev(w, 'assassinate')).toHaveLength(1);
      expect(e.alive()).toBe(false);
      expect(ev(w, 'heal')).toEqual([{ amount: REWARD.stealth.heal[0], source: 'assassination' }]);
    });
  }
});

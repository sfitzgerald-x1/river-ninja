// TEST BUILDS ONLY (`?bosshp=N`): EnemySpawn.debugHp is her starting AND max health; every share of her health follows
// the max (phase two at half, a reset's refill); absent, nothing changes.
import { describe, expect, it } from 'vitest';
import { makeHit, deliverHit } from '../shared/damage';
import { EMPRESS } from '../shared/tuning';
import { empressCourt } from './court';
import { court } from './testkit';

const withHp = (hp?: number) => {
  const level = empressCourt({ heavies: false });
  const boss = level.spawns.enemies.find((e) => e.boss === 'dragonEmpress')!;
  if (hp !== undefined) boss.debugHp = hp;
  const w = court({ level, playerAt: { x: 0, y: 0, z: -1 } });
  w.step();
  return w;
};

describe('debugHp (test builds): her starting and max health', () => {
  it('absent: her health is EMPRESS.hp, start and max', () => {
    const w = withHp();
    expect(w.empress.hp()).toBe(EMPRESS.hp);
    expect(w.empress.maxHp()).toBe(EMPRESS.hp);
  });
  it('debugHp 30: she starts at 30 of 30; phase two at half of THAT; one blow past it ends the fight; a reset refills to 30', () => {
    const w = withHp(30);
    const E = w.empress;
    expect(E.hp()).toBe(30);
    expect(E.maxHp()).toBe(30);
    expect(E.bossInfo().phase).toBe(1);
    deliverHit(w.ctx(), E, makeHit(w.player, E, { kind: 'swipe', damage: 16 / EMPRESS.damageTakenMul, knockback: 0 }));
    expect(E.hp()).toBeLessThanOrEqual(15);
    expect(E.bossInfo().phase).toBe(2);
    (E as unknown as { resetFight(c: unknown): void }).resetFight(w.ctx()); // the encounter's reset (a leash, his death)
    expect(E.hp()).toBe(30);
    expect(E.maxHp()).toBe(30);
    w.run(1.5); // past any invulnerability window
    deliverHit(w.ctx(), E, makeHit(w.player, E, { kind: 'swipe', damage: 100 / EMPRESS.damageTakenMul, knockback: 0 }));
    expect(E.alive()).toBe(false);
  });
  it('a debugHp of 0 or below is ignored (her real health)', () => {
    expect(withHp(0).empress.maxHp()).toBe(EMPRESS.hp);
    expect(withHp(-5).empress.maxHp()).toBe(EMPRESS.hp);
  });
});

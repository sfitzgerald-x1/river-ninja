// FODDER ARCHERS (Mechanics Lead 5db9317c; Combat c9b501ab):
// - `EnemySpawn.fodder`: 20 health (falls to two light swipes) and `readonly fodder: boolean` on the actor.
// - Unmarked: 28 health and `fodder === false`.
// - `debugHp` wins over `fodder`.
import { describe, expect, it } from 'vitest';
import { deliverHit, makeHit } from '../shared/damage';
import { ARCHER, COMBAT } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at } from './testkit';

describe('EnemySpawn.fodder on archers', () => {
  const light = (w: ReturnType<typeof arena>, a: ReturnType<typeof arena>['archers'][0]) =>
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: COMBAT.swipes[0].damage, knockback: 1, lift: 0, poiseDamage: COMBAT.swipes[0].poise, from: w.player.pos }));

  it('a fodder archer has 20 health, carries fodder=true, and falls to two light swipes', () => {
    const w = arena([{ ...archerSpawn(9401, at(0, 0, 12), Math.PI), fodder: true }], at(0, 0, 10));
    const a = w.archers[0];
    w.run(0.05);
    expect(a.fodder).toBe(true);
    expect(a.maxHp()).toBe(ARCHER_AI.fodderHp);
    expect(a.hp()).toBe(20);
    const h1 = light(w, a);
    expect(h1.applied).toBe(true);
    expect(a.alive()).toBe(true);
    const h2 = light(w, a);
    expect(h2.killed).toBe(true);
    expect(a.alive()).toBe(false);
  });

  it('an unmarked archer keeps her 28 health, fodder=false, and survives two light swipes', () => {
    const w = arena([archerSpawn(9402, at(0, 0, 12), Math.PI)], at(0, 0, 10));
    const a = w.archers[0];
    w.run(0.05);
    expect(a.fodder).toBe(false);
    expect(a.maxHp()).toBe(ARCHER.hp);
    expect(a.hp()).toBe(28);
    light(w, a);
    light(w, a);
    expect(a.alive()).toBe(true);
    expect(a.hp()).toBe(ARCHER.hp - 2 * COMBAT.swipes[0].damage);
  });

  it('debugHp wins over fodder', () => {
    const w = arena([{ ...archerSpawn(9403, at(0, 0, 12), Math.PI), fodder: true, debugHp: 12 }], at(0, 0, 10));
    const a = w.archers[0];
    w.run(0.05);
    expect(a.fodder).toBe(true);
    expect(a.maxHp()).toBe(12);
    expect(a.hp()).toBe(12);
  });
});

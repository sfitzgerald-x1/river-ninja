// THE PALACE'S SHOGUN (the user: 10 % more health in his first half): a spawn's `stage1HpMul` raises his armoured first
// stage's pool only — 340 → 374 at 1.1. The armour break (his half-way change), stage 2's pool, the kneel's cap and every
// stage-2 threshold are unchanged; a spawn without the field is today's Shogun.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../../core/contract';
import { finishable } from '../../combat/reward';
import { makeHit } from '../../shared/damage';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, setup, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const S = MASTER_AI.stages;
const fight = (over: Partial<EnemySpawn> = {}) => {
  const w = setup(at(0, 0, -6), { ...masterSpawn(at(0, 0, 6)), ...over }, templeHall());
  w.run(0.05);
  engage(w);
  return { w, m: w.master as B };
};
/** Full damage whatever the hit's kind: an exposed-free, unarmoured strike straight to his pool. */
const strike = (f: ReturnType<typeof fight>, damage: number) => f.m.receiveHit(makeHit(f.w.player, f.m, { kind: 'swipe', heavy: false, damage, knockback: 0 }), f.w.ctx());

describe('stage1HpMul: the palace’s Shogun', () => {
  it('stage 1 is 374 at 1.1; without the field (or with 1) it is 340', () => {
    for (const [mul, pool] of [[1.1, 374], [1, 340], [undefined, 340]] as const) {
      const f = fight(mul === undefined ? {} : { stage1HpMul: mul });
      expect([f.m.hp(), f.m.maxHp(), f.m.view().hp, f.m.view().maxHp]).toEqual([pool, pool, pool, pool]);
      expect(f.m.stagePool(2)).toBe(420);
    }
  });

  it('at least 1 HP however small the factor, at most 100 times the pool however large; one that is not a finite positive number is ignored', () => {
    for (const [mul, pool] of [[1e-6, 1], [1e308, 34000], [Infinity, 340], [NaN, 340], [0, 340], [-2, 340]] as const) expect(fight({ stage1HpMul: mul }).m.maxHp(), `${mul}`).toBe(pool);
  });

  it('the damage from full health to the armour break: 374 against 340; the break empties the pool and nothing carries over', () => {
    const dealt = (mul?: number) => {
      const f = fight(mul ? { stage1HpMul: mul } : {});
      let sum = 0;
      for (let i = 0; i < 5000 && f.m.stageNow() === 1; i++) {
        f.m.invuln = 0;
        sum += strike(f, 7).damage;
      }
      expect(f.m.stageNow()).toBe(2);
      expect([f.m.hp(), f.m.maxHp()]).toEqual([420, 420]);
      expect(f.m.view().armourCracked).toBe(true);
      return sum;
    };
    const [palace, today] = [dealt(1.1), dealt()];
    console.log(`[stage1] damage to the break: ${palace.toFixed(1)} against ${today.toFixed(1)} (+${((palace / today - 1) * 100).toFixed(1)} %)`);
    expect(palace).toBeCloseTo(374, 6);
    expect(today).toBeCloseTo(340, 6);
  });

  it('his fire still starts at 60 % of the first pool (224.4 HP; 204 today)', () => {
    const f = fight({ stage1HpMul: 1.1 });
    f.m.health.hp = 225.4;
    strike(f, 0.9);
    expect(f.m.phase).toBe(1);
    strike(f, 0.2);
    expect(f.m.phase).toBe(2);
  });

  it('stage 2 is today’s: the kneel’s cap 63 HP, his low threshold 210 HP', () => {
    const f = fight({ stage1HpMul: 1.1 });
    f.m.health.hp = 1;
    strike(f, 50);
    for (let i = 0; i < 6; i++) {
      strike(f, 40);
      f.w.step();
    }
    expect(420 - f.m.hp()).toBeCloseTo(S.kneelCapFrac * 420, 6);
    f.m.health.hp = 210.1;
    expect(f.m.stage2Low()).toBe(false);
    f.m.health.hp = 210;
    expect(f.m.stage2Low()).toBe(true);
  });

  it('a reset fight has the raised pool again, full', () => {
    const f = fight({ stage1HpMul: 1.1 });
    f.m.health.hp = 1;
    strike(f, 50);
    f.m.disengage(f.w.ctx());
    expect([f.m.stageNow(), f.m.hp(), f.m.maxHp()]).toEqual([1, 374, 374]);
  });

  it('no finisher at any health in either stage, as today', () => {
    const f = fight({ stage1HpMul: 1.1 });
    for (const hp of [374, 187, 1]) {
      f.m.health.hp = hp;
      expect(finishable(f.m, true)).toBe(false);
    }
    strike(f, 50); // the break: a stagger
    expect(f.m.view().anim).toBe('stagger');
    for (const hp of [420, 210, 1]) {
      f.m.health.hp = hp;
      expect(finishable(f.m, true)).toBe(false);
    }
  });

  it('`?bosshp=N`: N is still the TOTAL of both stages, split 374 : 420', () => {
    const f = fight({ stage1HpMul: 1.1, debugHp: 794 / 10 });
    expect(f.m.maxHp()).toBeCloseTo(37.4, 6);
    expect(f.m.stagePool(2)).toBeCloseTo(42, 6);
    const one = fight({ stage1HpMul: 1.1, debugHp: 1 });
    expect(one.m.maxHp() + one.m.stagePool(2)).toBeCloseTo(1, 9);
  });
});

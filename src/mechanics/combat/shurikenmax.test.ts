// THE SHURIKEN MAXIMUM CAN CHANGE DURING A RUN (PlayerCombat.setShurikenMax), real player + kit: a find adds exactly one to
// the hand and to the maximum, a spawn / resume fills the hand, and regeneration, refill, respawn and the refund of a throw
// still in the hand all go to the maximum in force, not to COMBAT.shurikenMax.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import type { DummyOptions } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
const BASE = COMBAT.shurikenMax;
const REGEN = stepAt(COMBAT.shurikenRegen);
/** Steps from one throw's press to the next possible one (the first shuriken has left the hand long before). */
const NEXT = stepAt(COMBAT.throwCooldown) + 2;

const arena = (dummies: DummyOptions[] = []) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies);
  w.settle();
  w.clear();
  const hand = () => w.kit.combat.hud().shuriken;
  const max = () => w.kit.combat.hud().shurikenMax;
  const press = () => w.step(w.input([], ['throw']));
  /** Throw `n` shurikens, each out of the hand: n × NEXT steps. */
  const throwAway = (n: number) => {
    for (let k = 0; k < n; k++) {
      press();
      w.step(emptyInput(), NEXT - 1);
    }
    expect(w.events('throw')).toHaveLength(n);
    w.clear();
  };
  return { ...w, hand, max, press, throwAway };
};

describe('setShurikenMax: the shuriken maximum changes during a run', () => {
  useDepth({ whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true });

  it('never called: the maximum and the hand are COMBAT.shurikenMax', () => {
    const w = arena();
    expect(w.max()).toBe(BASE);
    expect(w.hand()).toBe(BASE);
    w.throwAway(1);
    expect(w.hand()).toBe(BASE - 1);
    w.step(emptyInput(), 3 * REGEN);
    expect(w.max()).toBe(BASE);
    expect(w.hand()).toBe(BASE);
  });

  it('gained: one more in the hand, the two thrown are not refilled; they regenerate one at a time up to the new maximum', () => {
    const w = arena();
    w.throwAway(2);
    const before = w.hand();
    expect(before).toBe(BASE - 2);
    w.kit.combat.setShurikenMax(BASE + 1, true);
    expect(w.max()).toBe(BASE + 1);
    expect(w.hand()).toBe(before + 1);
    // the clock runs since the first press (step 0) and the find does not restart it
    const grew: [number, number][] = [];
    for (let n = 2 * NEXT; n <= 4 * REGEN; n++) {
      const had = w.hand();
      w.step();
      if (w.hand() !== had) grew.push([n, w.hand()]);
    }
    expect(grew).toEqual([
      [REGEN, BASE],
      [2 * REGEN, BASE + 1],
    ]);
  });

  it('not gained: the hand is full at exactly the new maximum, higher or lower than before; floored, never below 0', () => {
    const w = arena();
    w.throwAway(2);
    for (const [asked, max] of [
      [BASE + 2, BASE + 2],
      [BASE - 1, BASE - 1],
      [BASE + 0.9, BASE],
      [-1, 0],
    ]) {
      w.kit.combat.setShurikenMax(asked, false);
      expect(w.max(), `asked ${asked}`).toBe(max);
      expect(w.hand(), `asked ${asked}`).toBe(max);
      w.step(emptyInput(), REGEN + 2);
      expect(w.hand(), `asked ${asked}, later`).toBe(max);
    }
  });

  for (const max of [BASE + 1, BASE - 1]) {
    it(`outlives a refill and a respawn: the hand is full at the new maximum (COMBAT.shurikenMax ${max > BASE ? '+' : '-'} 1)`, () => {
      const w = arena();
      w.kit.combat.setShurikenMax(max, false);
      w.throwAway(1);
      expect(w.hand()).toBe(max - 1);
      w.kit.combat.refill();
      expect(w.max()).toBe(max);
      expect(w.hand()).toBe(max);
      w.throwAway(1);
      expect(w.hand()).toBe(max - 1);
      w.p.respawn(AT(-20, 0), w.sim.context(emptyInput(), FIXED_DT));
      expect(w.max()).toBe(max);
      expect(w.hand()).toBe(max);
      w.step(emptyInput(), REGEN + 2);
      expect(w.hand()).toBe(max);
    });
  }

  it('an interrupted throw is refunded up to the new maximum', () => {
    const w = arena();
    w.kit.combat.setShurikenMax(BASE + 1, true);
    expect(w.hand()).toBe(BASE + 1);
    w.press();
    expect(w.hand()).toBe(BASE);
    w.kit.combat.interrupt('hurt');
    expect(w.hand()).toBe(BASE + 1);
    w.step(emptyInput(), NEXT);
    expect(w.events('throw')).toHaveLength(0); // it never left the hand
    expect(w.hand()).toBe(BASE + 1);
  });

  it('a throw cancelled by an assassination is refunded up to the new maximum', () => {
    const w = arena([dummy(50, AT(-20, 1.8), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    w.kit.combat.setShurikenMax(BASE + 1, true);
    w.step(w.input(['sneak']), 10);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.step(w.input(['sneak'], ['throw']));
    expect(w.hand()).toBe(BASE);
    w.step(w.input(['sneak'], ['attack']));
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.events('throw')).toHaveLength(0);
    expect(w.hand()).toBe(BASE + 1);
  });

  it('not gained with a throw still in the hand: that one stays spent; interrupted it comes back once, thrown it is gone', () => {
    for (const interrupted of [true, false]) {
      const w = arena();
      w.press();
      w.kit.combat.setShurikenMax(BASE + 1, false);
      expect(w.max()).toBe(BASE + 1);
      expect(w.hand()).toBe(BASE);
      if (interrupted) w.kit.combat.interrupt('hurt');
      expect(w.hand()).toBe(interrupted ? BASE + 1 : BASE);
      w.step(emptyInput(), NEXT);
      expect(w.events('throw')).toHaveLength(interrupted ? 0 : 1);
      expect(w.hand()).toBe(interrupted ? BASE + 1 : BASE);
    }
  });
});

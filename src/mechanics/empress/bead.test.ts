// EMP-BEAD — THE BLEEDING BOSS (REWARD.boss; the Bandit King's contract): the Dragon Empress holds one ink bead when her
// health first falls below 2/3 and one below 1/3, kept until taken; none after a reset or in a fresh group. Combat calls
// takeInkBead() after a sword hit lands: true only while she is alive, holds a bead and is inside a BREAK THE PLAYER
// CAUSED — her broken cast (act 'drop': the fall, the stun on the ground, the air stun it owes) or her poise-break
// stagger (act 'stagger'). Never a plain recovery (landing 'recover', two-cut 'cutRecover'), a flinch, or a
// levitation of her own. finishable() is always false on her. Real player and kit.
import { describe, expect, it } from 'vitest';
import { type HitKind } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { EMPRESS, REWARD } from '../shared/tuning';
import { empressCourt } from './court';
import { court, type Court } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const E = (w: Court) => w.empress as unknown as Any;
const act = (w: Court) => w.empress.debug().act as string;
const beads = (w: Court) => (w.empress.view() as { inkBeads?: number }).inkBeads;
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);

function setup(heavies = false) {
  const w = court({ level: empressCourt({ heavies }), playerAt: { x: 0, y: 0, z: -1 } });
  w.step();
  w.engage();
  w.step();
  return w;
}
/** Lower her to `frac` of her health with ONE plain hit of the player (no break, no stagger). */
function damageTo(w: Court, frac: number) {
  const max = EMPRESS.hp;
  const want = Math.max(1, w.empress.hp() - frac * max + 0.5);
  E(w).poise = 1e9; // keep the hit plain (no poise break)
  deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: want, knockback: 0 }));
  E(w).poise = EMPRESS.poise;
}
/** Run until she charges a cast (the player standing off so she casts). */
function untilCharging(w: Court) {
  for (let i = 0; i < 1200 && act(w) !== 'charge'; i++) {
    w.step();
    heal(w);
  }
  expect(act(w)).toBe('charge');
}
/** Break her cast with the player's shuriken hits (EMPRESS.levitate.breakShurikens). */
function breakCast(w: Court) {
  untilCharging(w);
  for (let i = 0; i < EMPRESS.levitate.breakShurikens; i++) deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'shuriken', damage: 1, knockback: 0 }));
  expect(act(w)).toBe('drop');
}

describe('EMP-BEAD: the bleeding Empress', () => {
  it('beads 0 → 1 → 2 at the thresholds (2/3, 1/3 of her health), on her view', () => {
    const w = setup();
    expect(REWARD.boss.thresholds).toEqual([2 / 3, 1 / 3]);
    expect(beads(w)).toBe(0);
    damageTo(w, 0.7);
    expect(beads(w)).toBe(0);
    damageTo(w, 0.66);
    expect(beads(w)).toBe(1);
    damageTo(w, 0.4);
    expect(beads(w)).toBe(1);
    damageTo(w, 0.3);
    expect(beads(w)).toBe(2);
    expect(w.empress.finishable()).toBe(false);
    expect((w.empress.view() as { finishable?: boolean }).finishable).toBe(false);
  });

  it('a broken cast: taken while she FALLS and in the STUN on the ground, one per call, none left after two; nothing emitted', () => {
    const w = setup();
    damageTo(w, 0.3);
    expect(beads(w)).toBe(2);
    breakCast(w);
    const n0 = w.log.length;
    expect(w.empress.takeInkBead()).toBe(true); // falling ('drop')
    expect(w.log.length).toBe(n0);
    expect(beads(w)).toBe(1);
    for (let i = 0; i < 240 && !(act(w) === 'drop' && w.empress.view().grounded); i++) w.step();
    expect(act(w)).toBe('drop'); // landed: the stun (act 'drop' on the ground, anim 'stagger')
    expect(w.empress.view().grounded).toBe(true);
    expect(w.empress.view().anim).toBe('stagger');
    expect(w.empress.takeInkBead()).toBe(true);
    expect(beads(w)).toBe(0);
    expect(w.empress.takeInkBead()).toBe(false);
  });

  it('her air stun (the broken cast that could not land): counted', () => {
    const w = setup();
    damageTo(w, 0.6);
    breakCast(w);
    E(w).startAirStun(w.ctx());
    expect(E(w).airStun).toBe(true);
    expect(w.empress.takeInkBead()).toBe(true);
  });

  it('a poise-break stagger on the ground: counted', () => {
    const w = setup();
    damageTo(w, 0.6);
    for (let i = 0; i < 1200 && act(w) !== 'move'; i++) w.step();
    E(w).poise = 1;
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'heavy' as HitKind, damage: 1, knockback: 0, heavy: true }));
    expect(act(w)).toBe('stagger');
    expect(w.empress.takeInkBead()).toBe(true);
  });

  it('refused while she levitates untouched (rise / charge), in her landing recovery, and in a flinch', () => {
    const w = setup();
    damageTo(w, 0.3);
    untilCharging(w);
    expect(w.empress.takeInkBead()).toBe(false);
    for (let i = 0; i < 900 && act(w) !== 'recover'; i++) {
      w.step();
      heal(w);
    }
    expect(act(w)).toBe('recover');
    expect(w.empress.takeInkBead()).toBe(false);
    for (let i = 0; i < 900 && act(w) !== 'move'; i++) w.step();
    deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage: 1, knockback: 0 }));
    if (act(w) === 'flinch') expect(w.empress.takeInkBead()).toBe(false);
    expect(beads(w)).toBe(2);
  });

  it('none after her reset on the player\'s death; none in a fresh group; a retired or dead Empress returns false', () => {
    const w = setup();
    damageTo(w, 0.3);
    expect(beads(w)).toBe(2);
    (w.player as unknown as Any).health.damage(99);
    (w.player as unknown as Any).die(w.ctx());
    for (let i = 0; i < 10; i++) w.step();
    expect(w.empress.hp()).toBe(EMPRESS.hp);
    expect(beads(w)).toBe(0);
    const fresh = setup();
    expect(beads(fresh)).toBe(0);
    damageTo(fresh, 0.6);
    breakCast(fresh);
    fresh.empress.retire(fresh.ctx());
    expect(fresh.empress.takeInkBead()).toBe(false);
    const d = setup();
    damageTo(d, 0.6);
    deliverHit(d.ctx(), d.empress, makeHit(d.player, d.empress, { kind: 'swipe', damage: 999, knockback: 0 }));
    expect(d.empress.alive()).toBe(false);
    expect(d.empress.takeInkBead()).toBe(false);
  });
});

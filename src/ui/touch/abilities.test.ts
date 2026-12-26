import { describe, expect, it } from 'vitest';
import type { AbilityView } from '../../core/contract';
import { ringOffset, throwPips, unavailable } from './abilities';

const base: AbilityView = { id: 'berserk', unlocked: true, cooldown: 15, cooldownMax: 30 };

describe('touch ability rings', () => {
  it('counts down the active effect before showing cooldown or charge', () => {
    for (const a of [base, { ...base, id: 'phase' as const, charges: 0 }]) {
      const full = a.id === 'phase' ? 10 : 5;
      expect(ringOffset({ ...a, active: full })).toBe(0);
      expect(ringOffset({ ...a, active: full / 4 })).toBe(75);
      expect(unavailable({ ...a, cooldown: 0, active: 1 })).toBe(a.id === 'berserk');
    }
    expect(ringOffset({ ...base, active: 0 })).toBe(50);
    expect(unavailable(base)).toBe(true);
    expect(unavailable({ ...base, cooldown: 0 })).toBe(false);
  });
  it('keeps Phase jumps free after throwing ends vanish at zero charge, without filling the ring', () => {
    const phase: AbilityView = { ...base, id: 'phase', chargesMax: 1, cooldown: 7, cooldownMax: 10 };
    for (const charges of [0, 0.5, 1]) {
      expect(ringOffset({ ...phase, charges })).toBe(100 - charges * 100);
      expect(unavailable({ ...phase, charges, active: 0 })).toBe(false);
    }
    expect(unavailable(phase)).toBe(false); // cooldown-only HUD
    expect(unavailable({ ...phase, unlocked: false })).toBe(true);
  });
  it('only blocks Fire at zero charges, not while refilling a spent pip', () => {
    for (const charges of [0, 1, 2, 3]) {
      expect(unavailable({ ...base, id: 'fire', charges, chargesMax: 3 })).toBe(charges === 0);
    }
  });
});

describe('throw pips', () => {
  const target = { x: 0, y: 1, z: -8 };
  const fire = (o: Partial<AbilityView> = {}): AbilityView => ({ id: 'fire', unlocked: true, cooldown: 0, cooldownMax: 6, charges: 2, chargesMax: 3, ...o });
  it('lights each pip only while that action can go now and has someone to hit', () => {
    expect(throwPips({ shuriken: 3, lockOn: null, throwTarget: target, abilities: [fire()] })).toEqual({ shuriken: true, fire: true });
    expect(throwPips({ shuriken: 3, lockOn: target, throwTarget: null, abilities: [fire()] })).toEqual({ shuriken: true, fire: true });
    expect(throwPips({ shuriken: 3, lockOn: null, throwTarget: null, abilities: [fire()] })).toEqual({ shuriken: false, fire: false });
  });
  it('keeps the shuriken pip off with no shurikens, even with a target or a lock-on', () => {
    expect(throwPips({ shuriken: 0, lockOn: null, throwTarget: target, abilities: [fire()] }).shuriken).toBe(false);
    expect(throwPips({ shuriken: 0, lockOn: target, throwTarget: null, abilities: [fire()] }).shuriken).toBe(false);
  });
  it('keeps the Fire pip off on cooldown with no charge, locked, or missing, even with a target or a lock-on', () => {
    for (const hud of [{ lockOn: target, throwTarget: null }, { lockOn: null, throwTarget: target }]) {
      expect(throwPips({ shuriken: 3, ...hud, abilities: [fire({ charges: 0, cooldown: 2.5 })] }).fire).toBe(false);
      expect(throwPips({ shuriken: 3, ...hud, abilities: [fire({ unlocked: false })] }).fire).toBe(false);
      expect(throwPips({ shuriken: 3, ...hud, abilities: [] }).fire).toBe(false);
      expect(throwPips({ shuriken: 3, ...hud }).fire).toBe(false);
    }
  });
  it('the reviewer’s case: a lock-on alone, no shurikens, Fire cooling down: both pips off', () => {
    expect(throwPips({ shuriken: 0, lockOn: target, throwTarget: null, abilities: [fire({ charges: 0, cooldown: 3 })] }))
      .toEqual({ shuriken: false, fire: false });
  });
  it('Fire’s pip follows its own pick when combat publishes one, else the shared one', () => {
    const other = { x: 2, y: 1, z: -6 };
    expect(throwPips({ shuriken: 0, lockOn: null, throwTarget: null, fireTarget: other, abilities: [fire()] })).toEqual({ shuriken: false, fire: true });
    expect(throwPips({ shuriken: 3, lockOn: null, throwTarget: target, fireTarget: null, abilities: [fire()] }).fire).toBe(true);
    expect(throwPips({ shuriken: 3, lockOn: null, throwTarget: null, fireTarget: null, abilities: [fire()] }).fire).toBe(false);
    expect(throwPips({ shuriken: 3, lockOn: null, throwTarget: target, fireTarget: other, abilities: [fire({ charges: 0, cooldown: 2 })] }).fire).toBe(false);
  });
  it('Fire’s pip follows combat’s live Fire affordance when the view has one: off in the cast cooldown with charges left', () => {
    const hud = { shuriken: 3, lockOn: null, throwTarget: target, abilities: [fire({ charges: 2, cooldown: 0 })] };
    expect(throwPips({ ...hud, affordances: ['move', 'throw', 'fire'] }).fire).toBe(true);
    // Just after a press: two charges left, but the 0.5 s cast cooldown runs and combat drops the cue.
    expect(throwPips({ ...hud, affordances: ['move', 'throw'] }).fire).toBe(false);
    // Fire castable but nobody to hit: still off.
    expect(throwPips({ ...hud, throwTarget: null, affordances: ['fire'] }).fire).toBe(false);
    // The shuriken pip is untouched by it.
    expect(throwPips({ ...hud, affordances: [] }).shuriken).toBe(true);
  });
});

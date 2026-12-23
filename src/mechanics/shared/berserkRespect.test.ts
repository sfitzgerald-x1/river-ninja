import { describe, expect, it } from 'vitest';
import { BERSERK_RESPECT, BerserkRespect } from './berserkRespect';

describe('Berserk and the strong single enemies: the shared rule', () => {
  it('no class follows it until its own change adds its word, and such a class is none whatever happens', () => {
    expect(BERSERK_RESPECT.classes.has('berserker')).toBe(false);
    const r = new BerserkRespect(200, 'berserker');
    r.step(true, true);
    r.took(150);
    expect(r.step(true, true)).toBe('none');
  });

  it('wary while Berserk runs, away once it has cost MORE than half of his full health, none again when it ends', () => {
    const r = new BerserkRespect(200, 'berserker', true);
    expect(r.step(false, true)).toBe('none');
    expect(r.step(true, true)).toBe('wary');
    r.took(100);
    expect(r.step(true, true)).toBe('wary'); // exactly half is not more than half
    r.took(10);
    expect(r.step(true, true)).toBe('away');
    expect(r.step(true, true)).toBe('away');
    expect(r.step(false, true)).toBe('none');
    expect(r.cost()).toBe(110);
  });

  it('the count is of ONE Berserk: damage outside it does not count, and the next Berserk begins at nothing', () => {
    const r = new BerserkRespect(200, 'berserker', true);
    r.step(false, true);
    r.took(120); // (before any Berserk)
    expect(r.step(true, true)).toBe('wary');
    r.took(60);
    r.step(true, true);
    r.step(false, true);
    r.took(80); // (between two)
    expect(r.step(true, true)).toBe('wary');
    expect(r.cost()).toBe(0);
    r.took(101);
    expect(r.step(true, true)).toBe('away');
  });

  it('one who does not know of the player is none, and takes up the rule as he notices him', () => {
    const r = new BerserkRespect(44, 'sorcerer', true);
    expect(r.step(true, false)).toBe('none');
    r.took(20); // (a blow from hiding, in Berserk: it counts toward the half)
    expect(r.step(true, true)).toBe('wary');
    r.took(10);
    expect(r.step(true, true)).toBe('away');
  });

  it('once away he stays away until that Berserk ends', () => {
    const r = new BerserkRespect(44, 'sorcerer', true);
    r.step(true, true);
    r.took(30);
    expect(r.step(true, true)).toBe('away');
    expect(r.step(true, false)).toBe('none'); // (he lost him: nothing to keep away from)
    expect(r.step(true, true)).toBe('away');
  });
});

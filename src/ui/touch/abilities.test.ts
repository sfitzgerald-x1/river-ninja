import { describe, expect, it } from 'vitest';
import type { AbilityView } from '../../core/contract';
import { ringOffset, unavailable } from './abilities';

const base: AbilityView = { id: 'berserk', unlocked: true, cooldown: 15, cooldownMax: 30 };

describe('touch ability rings', () => {
  it('counts down the active effect before showing cooldown or charge', () => {
    for (const a of [base, { ...base, id: 'phase' as const, charges: 0 }]) {
      expect(ringOffset({ ...a, active: 5 })).toBe(0);
      expect(ringOffset({ ...a, active: 1.25 })).toBe(75);
      expect(unavailable({ ...a, cooldown: 0, active: 1 })).toBe(true);
    }
    expect(ringOffset({ ...base, active: 0 })).toBe(50);
    expect(unavailable(base)).toBe(true);
    expect(unavailable({ ...base, cooldown: 0 })).toBe(false);
  });
  it('keeps a half Phase usable regardless of refill time', () => {
    const phase: AbilityView = { ...base, id: 'phase', chargesMax: 1, cooldown: 7, cooldownMax: 10 };
    for (const charges of [0, 0.5, 1]) {
      expect(ringOffset({ ...phase, charges })).toBe(100 - charges * 100);
      expect(unavailable({ ...phase, charges })).toBe(charges === 0);
    }
  });
  it('only blocks Fire at zero charges, not while refilling a spent pip', () => {
    for (const charges of [0, 1, 2, 3]) {
      expect(unavailable({ ...base, id: 'fire', charges, chargesMax: 3 })).toBe(charges === 0);
    }
  });
});

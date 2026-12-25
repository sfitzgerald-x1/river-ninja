import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { findAssassinationTarget } from '../shared/perception';
import { arena, at, flat, spawn } from './testkit';

describe('Sorcerer Part D — immune to assassination, warps immediately on stealth attempt', () => {
  it('1. canBeAssassinatedBy is false (unaware, suspicious, and even when player is Phased) and findAssassinationTarget returns null', () => {
    const w = arena([spawn(3105, at(0, 0, 5), 0)], at(0, 0, 3.6), { level: flat() });
    const s = w.sorcerers[0];
    w.step();
    const ctx = w.sim.context(scriptedInput(), FIXED_DT);
    expect(s.canBeAssassinatedBy()).toBe(false);
    expect(findAssassinationTarget(ctx, w.player)).toBeNull();
    const phased = Object.assign(Object.create(Object.getPrototypeOf(w.player)), w.player, {
      stealth: () => ({ sneaking: true, phased: true, noiseRadius: 0 }),
    });
    expect(findAssassinationTarget(ctx, phased)).toBeNull();
  });

  it('2. rear melee (any gait) and drop from above against unaware sorcerer: warps immediately, returns EVADED, 0 damage, becomes alert', () => {
    for (const kind of ['swipe', 'drop'] as const) {
      const w = arena([spawn(3105, at(0, 0, 5), 0)], at(0, kind === 'drop' ? 3 : 0, 3.6), { level: flat() });
      const s = w.sorcerers[0];
      w.step();
      const hp0 = s.view().hp;
      const ctx = w.sim.context(scriptedInput(), FIXED_DT);
      const res = s.receiveHit(
        { attackerId: w.player.id, kind, damage: 10, heavy: kind === 'drop', knockback: { x: 0, y: 0, z: 1 }, pos: s.pos },
        ctx,
      );
      expect(res.applied, `${kind}: evaded (applied=false)`).toBe(false);
      expect(res.evaded, `${kind}: evaded=true`).toBe(true);
      expect(s.view().hp, `${kind}: 0 damage taken`).toBe(hp0);
      expect(s.stats.warps, `${kind}: warped immediately`).toBe(1);
      expect(s.awareness(), `${kind}: alerts into ordinary combat`).toBe('alert');
    }
  });
});

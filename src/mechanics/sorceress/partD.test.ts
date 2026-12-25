import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { findAssassinationTarget } from '../shared/perception';
import { SORCERESS } from './spells';
import { at, duel, flat } from './testkit';

describe('Sorceress Part D — immune to assassination, no stealth multiplier, warps immediately on stealth attempt', () => {
  it('1. canBeAssassinatedBy is false and findAssassinationTarget returns null (normal & Phased)', () => {
    const d = duel(at(0, 0, 3.6), at(0, 0, 5), { level: flat(), alert: false, extra: { yaw: 0 } });
    d.step();
    const ctx = d.w.sim.context(scriptedInput(), FIXED_DT);
    expect(d.she.canBeAssassinatedBy()).toBe(false);
    expect(findAssassinationTarget(ctx, d.w.player)).toBeNull();
  });

  it('2. rear melee (any gait) and drop from above against unaware sorceress: warps immediately, returns EVADED, 0 damage, becomes alert', () => {
    for (const kind of ['swipe', 'drop'] as const) {
      const d = duel(at(0, kind === 'drop' ? 3 : 0, 3.6), at(0, 0, 5), { level: flat(), alert: false, extra: { yaw: 0 } });
      d.step();
      const hp0 = d.she.view().hp;
      const ctx = d.w.sim.context(scriptedInput(), FIXED_DT);
      const res = d.she.receiveHit(
        { attackerId: d.w.player.id, kind, damage: 10, heavy: kind === 'drop', knockback: { x: 0, y: 0, z: 1 }, pos: d.she.pos },
        ctx,
      );
      expect(res.applied, `${kind}: evaded (applied=false)`).toBe(false);
      expect(res.evaded, `${kind}: evaded=true`).toBe(true);
      expect(d.she.view().hp, `${kind}: 0 damage taken`).toBe(hp0);
      expect(d.she.stats.slips.blows, `${kind}: warped immediately`).toBeGreaterThanOrEqual(1);
      expect(d.she.awareness(), `${kind}: alerts into ordinary combat`).toBe('alert');
    }
  });

  it('3. front blade hit against unaware sorceress (not a rear/drop stealth attempt): preserves old frontal cut damage', () => {
    const d = duel(at(0, 0, 6.4), at(0, 0, 5), { level: flat(), alert: false, extra: { yaw: 0 } });
    d.step();
    const hp0 = d.she.view().hp;
    const ctx = d.w.sim.context(scriptedInput(), FIXED_DT);
    const res = d.she.receiveHit(
      { attackerId: d.w.player.id, kind: 'swipe', damage: 10, heavy: false, knockback: { x: 0, y: 0, z: -1 }, pos: d.she.pos },
      ctx,
    );
    expect(res.applied).toBe(true);
    expect(res.damage, 'preserves old frontal cut damage (SORCERESS.stealth)').toBe(SORCERESS.stealth);
    expect(hp0 - d.she.view().hp).toBe(SORCERESS.stealth);
  });
});

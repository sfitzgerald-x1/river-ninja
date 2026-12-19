// CharacterView.attackRate (contract #250): the Player's view copies the combat module's attackRate() — present only
// when it is not 1 (2 while Berserk is active), so Characters can speed the swing poses. A module without attackRate()
// (a stub kit) publishes nothing.
import { describe, expect, it } from 'vitest';
import { createCombatKit } from '../combat/kit';
import { FREE } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const rateOf = (v: unknown) => (v as { attackRate?: number }).attackRate;

describe('CharacterView.attackRate from the combat module', () => {
  it('the real kit: absent before Berserk, 2 for its whole duration, absent the tick after', () => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
    r.p.grantAbility('berserk');
    r.run(5, { yaw: 0 });
    expect(rateOf(r.p.view())).toBeUndefined();
    r.step({ yaw: 0, down: ['ability1'], pressed: ['ability1'] });
    const active = () => (r.p.hud().abilities!.find((a) => a.id === 'berserk')!.active ?? 0) > 0;
    expect(active()).toBe(true);
    let ticks = 0;
    let wrong = 0;
    while (active() && ticks < 600) {
      if (rateOf(r.p.view()) !== ABILITY.berserk.attackRate) wrong++;
      r.step({ yaw: 0 });
      ticks++;
    }
    expect(wrong).toBe(0);
    expect(ticks).toBeGreaterThanOrEqual(Math.floor(ABILITY.berserk.duration * 60) - 2);
    expect(rateOf(r.p.view())).toBeUndefined(); // the tick the effect has ended
  });
  it('a combat module without attackRate(): nothing published, no throw', () => {
    const stub = { update: () => FREE, interrupt: () => {}, hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }) };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: stub as never, level: flatLevel([]) });
    r.run(10, { yaw: 0, down: ['forward'] });
    expect(rateOf(r.p.view())).toBeUndefined();
  });
});

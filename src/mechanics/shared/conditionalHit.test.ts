import { describe, expect, it } from 'vitest';
import type { GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { deliverHit, type MechanicsHitInfo } from './damage';
import { StubPlayer } from './testing/stubs';

/** A conditional hit (MechanicsHitInfo.conditional): refusals run as for a real hit; a landing is WITHHELD. */
describe('deliverHit: a conditional hit asks, it does not hit', () => {
  const setup = () => {
    const sim = new Sim(makeTestLevel());
    const p = new StubPlayer({ spawn: { x: -15, y: 0, z: 5 } });
    sim.add(p);
    for (let i = 0; i < 6; i++) sim.step(emptyInput(), FIXED_DT);
    const log: (keyof GameEvents)[] = [];
    sim.events.onAny((t) => log.push(t));
    const ctx = () => sim.context(emptyInput(), FIXED_DT);
    const hit = (conditional: boolean): MechanicsHitInfo => ({
      attackerId: 900,
      damage: 2,
      kind: 'swipe',
      heavy: false,
      pos: { ...p.pos },
      knockback: { x: 3, y: 1, z: 0 },
      ...(conditional ? { conditional: true as const } : {}),
    });
    return { sim, p, log, ctx, hit };
  };

  it('would land: withheld: no damage, no knockback, no hit / deflect / playerDamaged event; the same hit for real then lands', () => {
    const s = setup();
    const hp = s.p.hp();
    const vel = { ...s.p.vel };
    const res = deliverHit(s.ctx(), s.p, s.hit(true));
    expect(res).toMatchObject({ applied: false, withheld: true, damage: 0 });
    expect(s.p.hp()).toBe(hp);
    expect(s.p.vel).toEqual(vel);
    expect(s.log.filter((t) => t === 'hit' || t === 'deflect' || t === 'playerDamaged')).toEqual([]);
    const real = deliverHit(s.ctx(), s.p, s.hit(false));
    expect(real.applied).toBe(true);
    expect(s.p.hp()).toBe(hp - 2);
    expect(s.log).toContain('hit');
  });

  it('would be refused: exactly the real refusal: dodge i-frames answer evaded with their perfectDodge; post-hit invulnerability answers evaded; neither is withheld', () => {
    const s = setup();
    s.p.dodgeInvulnerable = true;
    const dodged = deliverHit(s.ctx(), s.p, s.hit(true));
    expect(dodged.evaded).toBe(true);
    expect(dodged.withheld).toBeFalsy();
    expect(s.log.filter((t) => t === 'perfectDodge').length).toBe(1);
    s.p.dodgeInvulnerable = false;
    deliverHit(s.ctx(), s.p, s.hit(false)); // a real hit: he is now in post-hit invulnerability
    const hp = s.p.hp();
    const mercy = deliverHit(s.ctx(), s.p, s.hit(true));
    expect(mercy.evaded).toBe(true);
    expect(mercy.withheld).toBeFalsy();
    expect(s.p.hp()).toBe(hp);
  });
});

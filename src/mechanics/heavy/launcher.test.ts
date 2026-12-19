// §11.10: the heavy samurai takes the launcher as POISE (never launched) — light, light, launcher (the production
// values) breaks a FRESH heavy's poise.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { COMBAT, HEAVY, LAUNCH, STROKES } from '../shared/tuning';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

describe('§11.10: light, light, launcher on a fresh heavy', () => {
  it(`${COMBAT.swipes[0].poise} + ${COMBAT.swipes[1].poise} + ${STROKES.launcher.poise} poise ≥ ${HEAVY.poise}: its poise breaks (stagger), it is never launched`, () => {
    const w = setup([spawn(301, at(0, 0, 2.2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    Object.assign(w.player.pos, { x: 0, y: 0, z: 3.8 }); // HEAVY-GUARD: from behind (his front deflects the two lights)
    const h = w.heavies[0] as unknown as { poise: number; pos: { y: number }; debug(): { action: string }; view(): { anim: string } };
    expect(h.poise).toBe(HEAVY.poise); // fresh
    const y0 = h.pos.y;
    const hit = (s: { damage: number; poise: number; heavy: boolean }, extra: Partial<MechanicsHitInfo> = {}) =>
      deliverHit(w.ctx(), w.heavies[0], { ...makeHit(w.player as never, w.heavies[0], { kind: 'swipe', damage: s.damage, poiseDamage: s.poise, heavy: s.heavy, knockback: 0 }), ...extra } as HitInfo);
    hit(COMBAT.swipes[0]);
    w.step();
    hit(COMBAT.swipes[1]);
    w.step();
    hit({ damage: STROKES.launcher.damage, poise: STROKES.launcher.poise, heavy: true }, { launch: LAUNCH.vy, pierce: true });
    expect(h.debug().action).toBe('stagger');
    let top = y0;
    for (let i = 0; i < 30; i++) {
      w.step();
      top = Math.max(top, h.pos.y);
    }
    expect(top - y0).toBeLessThan(0.05);
    expect(h.view().anim).not.toBe('launched');
  });
});

describe('job 3.5: the player Fire on a heavy samurai', () => {
  it('a committed wind-up TRADES with it (not interrupted); its 10 m/s push never carries it into a kill volume', () => {
    const level = flatLevel();
    level.zones.push({ id: 7600, kind: 'killVolume', box: { min: { x: -6, y: -1, z: 3.4 }, max: { x: 6, y: 3, z: 12 } } });
    const w = setup([spawn(301, at(0, 0, 2.6), Math.PI)], at(0, 0, 0), level, 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const h = w.heavies[0] as unknown as { debugStartAttack(k: string, c: unknown): boolean; debug(): { action: string }; hp(): number; alive(): boolean; bounds(): never };
    expect(h.debugStartAttack('cleave', w.ctx())).toBe(true);
    w.step();
    const hp0 = h.hp();
    deliverHit(w.ctx(), w.heavies[0], { ...makeHit(w.player as never, w.heavies[0], { kind: 'fire', damage: 18, poiseDamage: 25, heavy: false, knockback: 0 }), thrown: true, knockback: { x: 0, y: 0, z: 10 } } as HitInfo);
    expect(h.hp()).toBeLessThan(hp0);
    expect(h.debug().action).toBe('windup'); // traded, not interrupted
    let overlap = 0;
    for (let i = 0; i < 90; i++) {
      w.step();
      if (w.sim.physics.inZone(h.bounds(), 'killVolume')) overlap++;
    }
    expect(overlap).toBe(0);
    expect(h.alive()).toBe(true);
  });
});

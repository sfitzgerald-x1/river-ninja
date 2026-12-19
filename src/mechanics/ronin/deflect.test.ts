// (rework, the Lead's ruling) THE IAI'S SHEATHED DRAW DEFLECTS: a hit on the Ronin during his iai dash's tell does no damage,
// builds no poise and causes no evade; the dash follows its tell. Published as a GUARD deflect (shared HitResultEx.deflected:
// deliverHit emits `deflect` with guard: true — the player's swing bounces, a thrown weapon ricochets). A burning-ground
// tick is not deflected. Outside the tell nothing changes (a poised Ronin still evades).
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { RONIN } from '../shared/tuning';
import { RONIN_HP } from './ronin';
import { at, engage, graveyard, RONIN_ID, roninSpawns, setup, type World } from './testkit';

function inTell(): World {
  const w = setup(roninSpawns(0), at(0, 0, -6), graveyard(), 0);
  w.run(0.05);
  engage(w);
  expect(w.ronin.debugStartAttack('dash', w.ctx())).toBe(true);
  for (let i = 0; i < 30 && w.ronin.debug().state !== 'dashWindup'; i++) w.step();
  expect(w.ronin.debug().state).toBe('dashWindup');
  w.run(0.1);
  return w;
}
const hit = (w: World, kind: HitInfo['kind'], damage = 10, poise = 8) => deliverHit(w.ctx(), w.ronin, makeHit(w.player, w.ronin, { kind, damage, poiseDamage: poise, heavy: false, knockback: 3 }));

describe("the iai's sheathed tell deflects", () => {
  for (const kind of ['swipe', 'shuriken', 'spin', 'fire'] as const)
    it(`a ${kind} during the tell: deflected (no damage, no poise, no evade), one guard deflect event; the dash follows its tell`, () => {
      const w = inTell();
      const r = w.ronin;
      const poise = r.poise;
      const n0 = w.log.length;
      const res = hit(w, kind) as { applied: boolean; deflected?: boolean; evaded?: boolean; damage: number };
      expect(res.applied).toBe(false);
      expect(res.deflected).toBe(true);
      expect(res.evaded).toBeUndefined();
      expect(r.hp()).toBe(RONIN_HP);
      expect(r.poise).toBe(poise);
      const def = w.log.slice(n0).filter((e) => e.type === 'deflect');
      expect(def).toHaveLength(1);
      expect(def[0].p.guard).toBe(true);
      expect(def[0].p.targetId).toBe(RONIN_ID);
      expect(w.log.slice(n0).some((e) => e.type === 'teleport')).toBe(false); // no evade
      expect(r.debug().state).toBe('dashWindup');
      for (let i = 0; i < Math.round(RONIN.iaiDash.telegraph / FIXED_DT) + 5 && r.debug().state === 'dashWindup'; i++) w.step();
      expect(['dash', 'recover']).toContain(r.debug().state);
    });
  it('a burning-ground tick during the tell is not deflected: it lands', () => {
    const w = inTell();
    const res = hit(w, 'fire', 1, 0);
    expect(res.applied).toBe(true);
    expect(w.ronin.hp()).toBeLessThan(RONIN_HP);
  });
  it('outside the tell nothing changes: a hit on a poised, idle Ronin is evaded (no deflect)', () => {
    const w = setup(roninSpawns(0), at(0, 0, -2), graveyard(), 0);
    w.run(0.05);
    engage(w);
    w.run(0.3);
    const res = hit(w, 'swipe') as { evaded?: boolean; deflected?: boolean };
    expect(res.evaded).toBe(true);
    expect(res.deflected).toBeUndefined();
  });
});

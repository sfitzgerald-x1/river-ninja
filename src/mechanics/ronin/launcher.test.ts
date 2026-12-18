// The production combat kit's new strokes against the Hollow Ronin: the LAUNCHER inside his exposed window deals its
// damage and POISE only (he is a boss: never launched); the heavy stroke lands in the window too.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { LAUNCH, STROKES } from '../shared/tuning';
import { at, engage, graveyard, roninSpawns, setup } from './testkit';

type R = { pos: { y: number }; vel: { y: number }; poise: number; hp(): number; debug(): { state: string; exposedT: number }; view(): { anim: string } };
const strike = (w: ReturnType<typeof setup>, r: unknown, spec: { damage: number; poise: number; heavy: boolean; launch?: number; pierce?: boolean }) =>
  deliverHit(w.ctx(), r as never, { ...makeHit(w.player as never, r as never, { kind: 'swipe', damage: spec.damage, poiseDamage: spec.poise, heavy: spec.heavy, knockback: 0 }), launch: spec.launch, pierce: spec.pierce } as MechanicsHitInfo as HitInfo) as { applied: boolean; damage: number; evaded?: boolean };

describe('the Ronin and the production launcher / heavy stroke', () => {
  for (const which of ['launcher', 'heavy'] as const) {
    it(`a ${which} inside his EXPOSED window lands (damage, poise) and never launches him`, () => {
      const w = setup(roninSpawns(0), at(0, 0, -1), graveyard(), 0);
      w.run(0.3);
      engage(w);
      const r = w.ronin as unknown as R;
      // the first hit forces an evade; he is EXPOSED on arrival
      expect(strike(w, r, { damage: 10, poise: 8, heavy: false }).evaded).toBe(true);
      for (let i = 0; i < 120 && !(r.debug().exposedT > 0 && r.view().anim !== 'portal'); i++) w.step();
      expect(r.debug().exposedT).toBeGreaterThan(0);
      const hp0 = r.hp();
      const poise0 = r.poise;
      const y0 = r.pos.y;
      const spec =
        which === 'launcher'
          ? { damage: STROKES.launcher.damage, poise: STROKES.launcher.poise, heavy: true, launch: LAUNCH.vy, pierce: true }
          : { damage: STROKES.heavy.damage, poise: STROKES.heavy.poise, heavy: true, pierce: true };
      const res = strike(w, r, spec);
      expect(res.applied).toBe(true);
      expect(r.hp()).toBeLessThan(hp0);
      expect(r.poise).toBeLessThan(poise0);
      let top = y0;
      for (let i = 0; i < 30; i++) {
        w.step();
        top = Math.max(top, r.pos.y);
      }
      expect(top - y0).toBeLessThan(0.05); // never launched
      expect(r.view().anim).not.toBe('launched');
    });
  }
});

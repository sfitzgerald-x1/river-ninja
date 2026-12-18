// Job 3.1: the launcher on phantoms — a vertical launch never enters a hazard; one eligibility rule for the cue and the
// receiver; the shared juggle rule.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { KNOCKDOWN, LAUNCH } from '../shared/tuning';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

type Ph = { launchable(): boolean; view(): { anim: string; presence?: number }; debug(): { seq: string }; pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number }; alive(): boolean; bounds(): ReturnType<typeof box3>; receiveHit(h: HitInfo, c: never): unknown };
const steps = (s: number) => Math.round(s / FIXED_DT);
function hitIt(w: ReturnType<typeof setup>, ph: Ph, extra: Partial<MechanicsHitInfo>, damage = 1) {
  return deliverHit(w.ctx(), ph as never, { ...makeHit(w.player as never, ph as never, { kind: 'swipe', damage, poiseDamage: 1, heavy: true, knockback: 0 }), ...extra } as HitInfo);
}
const one = (zones: ReturnType<typeof flatLevel>['zones'] = []) => {
  const w = setup([spawn(601, at(0, 0, 4), Math.PI)], at(0, 0, 0), flatLevel([], zones), 0);
  w.run(0.05);
  return { w, ph: w.enemies[0] as unknown as Ph };
};

describe('job 3.1: launch hazards (B1)', () => {
  for (const kind of ['killVolume', 'deepWater'] as const) {
    it(`a phantom launched straight up under a ${kind} whose lower face is at 2.0 m never enters it (and lives)`, () => {
      const { w, ph } = one([{ id: 7100, kind, box: box3(-3, 2.0, 1, 3, 6, 7) }]);
      hitIt(w, ph, { launch: 8 });
      let overlap = 0;
      for (let i = 0; i < steps(2); i++) {
        w.step();
        if (w.sim.physics.inZone(ph.bounds(), kind)) overlap++;
      }
      expect(overlap).toBe(0);
      expect(ph.alive()).toBe(true);
    });
  }
});

describe('job 3.1: one launch-eligibility rule (B2)', () => {
  it('on the first PHYSICAL vanish frame, and in the portal tell at ≥ 50 % presence: not launchable, not launched', () => {
    for (const phase of ['vanish', 'tell'] as const) {
      const w = setup([spawn(601, at(0, 0, 6), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const ph = w.enemies[0] as unknown as Ph;
      alertOn(w, ph as never);
      for (let i = 0; i < steps(8); i++) {
        w.step();
        const pr = ph.view().presence ?? 1;
        if (ph.debug().seq === phase && pr >= 0.5) break;
      }
      expect(ph.debug().seq).toBe(phase);
      expect(ph.launchable()).toBe(false);
      hitIt(w, ph, { launch: LAUNCH.vy });
      w.step();
      expect(ph.view().anim).not.toBe('launched');
    }
  });
  it('already airborne from a knockback: no relaunch', () => {
    const { w, ph } = one();
    hitIt(w, ph, { knockback: { x: 0, y: 6, z: 0 } } as never);
    w.step();
    w.step();
    expect(ph.launchable()).toBe(false);
    hitIt(w, ph, { launch: LAUNCH.vy });
    w.step();
    expect(ph.view().anim).not.toBe('launched');
  });
  it('right after getting up from a launch (inside the knockdown immunity): no second launch', () => {
    const { w, ph } = one();
    hitIt(w, ph, { launch: LAUNCH.vy });
    for (let i = 0; i < steps(4) && ph.view().anim !== 'getUp'; i++) w.step();
    for (let i = 0; i < steps(2) && ph.view().anim === 'getUp'; i++) w.step();
    expect(ph.launchable()).toBe(false); // KNOCKDOWN.immunity is running
    hitIt(w, ph, { launch: LAUNCH.vy });
    w.step();
    expect(ph.view().anim).not.toBe('launched');
    w.run(KNOCKDOWN.immunity + 0.2);
    expect(ph.launchable()).toBe(true);
  });
});

describe('job 3.1: juggling (S1)', () => {
  it(`air hits lift by ${LAUNCH.juggleVy} × ${LAUNCH.juggleFalloff}^n for ${LAUNCH.juggleMax} hits; the next only damages; an ordinary air hit never lifts`, () => {
    const { w, ph } = one();
    hitIt(w, ph, { launch: LAUNCH.vy }, 0.01);
    w.step();
    const got: number[] = [];
    for (let n = 0; n < LAUNCH.juggleMax + 1; n++) {
      w.step();
      const before = ph.vel.y;
      hitIt(w, ph, {}, 0.01);
      got.push(n < LAUNCH.juggleMax ? ph.vel.y : ph.vel.y - before);
    }
    expect(got[0]).toBeCloseTo(6.0, 6);
    expect(got[1]).toBeCloseTo(3.6, 6);
    expect(got[2]).toBeCloseTo(2.16, 6);
    expect(got[3]).toBeCloseTo(0, 6); // the 4th: vertical speed unchanged
    // an ordinary airborne hit (not launched): vy = min(current, knockback.y)
    const o = one();
    hitIt(o.w, o.ph, { knockback: { x: 0, y: 5, z: 0 } } as never, 0.01);
    o.w.step();
    const vy0 = o.ph.vel.y;
    hitIt(o.w, o.ph, { knockback: { x: 2, y: 9, z: 0 } } as never, 0.01);
    expect(o.ph.vel.y).toBeCloseTo(Math.min(vy0, 9), 6);
  });
});

describe('job 3.2: B1 — the juggle never carries it over a hazard, and a descent never enters one', () => {
  for (const kind of ['killVolume', 'deepWater'] as const) {
    it(`a ${kind} slab at y 1.86–1.94 m beside it: launched, juggled sideways toward it, then straight up — never in it, alive`, () => {
      const { w, ph } = one([{ id: 7200, kind, box: box3(0.6, 1.86, 2.5, 4, 1.94, 5.5) }]);
      hitIt(w, ph, { launch: LAUNCH.vy }, 0.01);
      let overlap = 0;
      const tick = () => {
        w.step();
        if (w.sim.physics.inZone(ph.bounds(), kind)) overlap++;
      };
      for (let i = 0; i < 8; i++) tick();
      hitIt(w, ph, { knockback: { x: 6, y: 0, z: 0 } } as never, 0.01); // a juggle with a sideways carry
      for (let i = 0; i < 10; i++) tick();
      hitIt(w, ph, { knockback: { x: 0, y: 0, z: 0 } } as never, 0.01); // a zero-horizontal juggle
      for (let i = 0; i < steps(2); i++) tick();
      expect(overlap).toBe(0);
      expect(ph.alive()).toBe(true);
    });
  }
});

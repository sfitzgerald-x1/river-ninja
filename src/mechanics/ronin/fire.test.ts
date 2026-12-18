// Job 3.5: the player's Fire is a THROWN hit (shared isThrownHit). The Ronin evades its direct hit outside his exposed
// window and takes it inside; a burst's SPLASH is evaded the same way while poised (job 3.5b ruling: the evade is a
// teleport, so Fire can force one and open his window) and lands inside the window; its knockback never moves him;
// an unreachable perch's Fire is cut like a shuriken.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { RONIN } from '../shared/tuning';
import { at, engage, graveyard, roninSpawns, setup, solid } from './testkit';

type R = { pos: { x: number; y: number; z: number }; poise: number; hp(): number; debug(): { exposedT: number; unreachable: boolean }; view(): { anim: string } };
const fire = (w: ReturnType<typeof setup>, r: unknown, extra: Partial<MechanicsHitInfo> = {}) =>
  deliverHit(w.ctx(), r as never, { ...makeHit(w.player as never, r as never, { kind: 'fire', damage: 18, poiseDamage: 25, heavy: false, knockback: 0 }), thrown: true, knockback: { x: 0, y: 0, z: 10 }, ...extra } as MechanicsHitInfo as HitInfo) as { applied: boolean; damage: number; evaded?: boolean };
function engaged() {
  const w = setup(roninSpawns(0), at(0, 0, -1), graveyard(), 0);
  w.run(0.3);
  engage(w);
  return { w, r: w.ronin as unknown as R };
}
function exposed(w: ReturnType<typeof setup>, r: R) {
  const first = deliverHit(w.ctx(), r as never, makeHit(w.player as never, r as never, { kind: 'swipe', damage: 10, poiseDamage: 8, heavy: false, knockback: 0 })) as { evaded?: boolean };
  expect(first.evaded).toBe(true);
  for (let i = 0; i < 120 && !(r.debug().exposedT > 0 && r.view().anim !== 'portal'); i++) w.step();
  expect(r.debug().exposedT).toBeGreaterThan(0);
}

describe('job 3.5: the Ronin and the player Fire', () => {
  it('a thrown Fire direct hit while POISED is evaded (no damage)', () => {
    const { r, w } = engaged();
    const hp = r.hp();
    expect(fire(w, r).evaded).toBe(true);
    expect(r.hp()).toBe(hp);
  });
  it('inside his EXPOSED window the direct hit lands (damage and poise); its 10 m/s knockback never moves him', () => {
    const { r, w } = engaged();
    exposed(w, r);
    const hp = r.hp();
    const poise = r.poise;
    const p0 = { ...r.pos };
    expect(fire(w, r).applied).toBe(true);
    expect(r.hp()).toBeLessThan(hp);
    expect(r.poise).toBeLessThan(poise);
    for (let i = 0; i < 20; i++) w.step();
    expect(distXZ(r.pos, p0)).toBeLessThan(0.05);
  });
  const splashAt = (w: ReturnType<typeof setup>, r: R) => fire(w, r, { splash: true, pos: { x: r.pos.x + 2, y: 0, z: r.pos.z } } as never);
  const st = (r: R) => (r as unknown as { debug(): { state: string } }).debug().state;
  it('job 3.5b: a burst SPLASH while POISED is evaded (no damage): he teleports, and is exposed for 0.9 s after arriving', () => {
    const { r, w } = engaged();
    const hp = r.hp();
    const p0 = { ...r.pos };
    expect(splashAt(w, r).evaded).toBe(true);
    expect(r.hp()).toBe(hp);
    expect(st(r)).toBe('evade');
    for (let i = 0; i < 120 && st(r) === 'evade'; i++) w.step();
    expect(distXZ(r.pos, p0)).toBeGreaterThan(4); // a real teleport (4.5–8 m)
    let frames = 0;
    while (r.debug().exposedT > 0 && frames < 200) {
      w.step();
      frames++;
    }
    expect(Math.abs(frames - Math.round(RONIN.exposed / FIXED_DT))).toBeLessThanOrEqual(1);
    expect(r.hp()).toBe(hp);
  });
  it('job 3.5b: inside his EXPOSED window a splash lands (damage and poise) and never moves him', () => {
    const { r, w } = engaged();
    exposed(w, r);
    const hp = r.hp();
    const poise = r.poise;
    const p0 = { ...r.pos };
    expect(splashAt(w, r).applied).toBe(true);
    expect(r.hp()).toBeLessThan(hp);
    expect(r.poise).toBeLessThan(poise);
    for (let i = 0; i < 20; i++) w.step();
    expect(distXZ(r.pos, p0)).toBeLessThan(0.05);
  });
  for (const lag of [1, 8, 16]) {
    it(`job 3.5b: two bursts in quick succession (the second ${lag} frame(s) into his evade): the second finds nothing, no double evade`, () => {
      const { r, w } = engaged();
      const hp = r.hp();
      const vanishes0 = w.events('teleport').filter((e) => (e.p as { phase?: string }).phase === 'vanish').length;
      expect(splashAt(w, r).evaded).toBe(true);
      for (let i = 0; i < lag; i++) w.step();
      expect(st(r)).toBe('evade');
      const second = splashAt(w, r);
      expect(second.applied).toBe(false);
      expect(r.hp()).toBe(hp);
      for (let i = 0; i < 40; i++) w.step();
      const vanishes = w.events('teleport').filter((e) => (e.p as { phase?: string }).phase === 'vanish').length - vanishes0;
      expect(vanishes).toBe(1);
      expect(r.hp()).toBe(hp);
    });
  }
  it('from the unreachable 3.1 m perch, the thrown Fire is CUT like a shuriken once the guard is armed', () => {
    const level = graveyard();
    level.solids.push(solid(box3(-0.6, 0, -6.6, 0.6, 3.1, -5.4), 'stone', 'perch'));
    const w = setup(roninSpawns(0), at(0, 3.1, -6), level, 0);
    w.run(0.3);
    engage(w);
    const r = w.ronin as unknown as R;
    w.run(2.5);
    expect(r.debug().unreachable).toBe(true);
    const hp = r.hp();
    expect(fire(w, r).applied).toBe(false);
    expect(r.hp()).toBe(hp);
  });
});

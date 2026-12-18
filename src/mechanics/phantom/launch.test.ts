// Job 3.1: the launcher on phantoms — a vertical launch never enters a hazard; one eligibility rule for the cue and the
// receiver; the shared juggle rule.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { emptyInput } from '../../core/input';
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

describe('job 3.3: no teleport of any kind', () => {
  // the reviewer's recovery fixtures: a phantom launched at x −0.8, then (geometry changed under it) descending at x 0.95
  // over a lethal slab, a CLOSED GATE between it and where it came from — or a gate over its old column itself
  for (const variant of ['gate between', 'gate over the old column'] as const) {
    it(`${variant}: it never moves sideways by more than its own drift in a frame, never passes the gate, is released to fall`, () => {
      const gate = variant === 'gate between' ? box3(-0.15, 0, -4, 0.15, 5, 8) : box3(-1.4, 0, -4, -0.2, 5, 8);
      const level = flatLevel([{ id: 9301, box: gate, material: 'wood', tag: 'gate' }], [{ id: 7300, kind: 'killVolume', box: box3(0.4, 1.86, 2.5, 3, 1.94, 5.5) }]);
      const w = setup([spawn(601, at(-0.8, 0, 4), Math.PI)], at(0, 0, -3), level, 0);
      w.run(0.05);
      const ph = w.enemies[0] as unknown as Ph;
      if (variant === 'gate over the old column') Object.assign(ph.pos, { x: -1.9, y: 0.001, z: 4 });
      hitIt(w, ph, { launch: LAUNCH.vy }, 0.01);
      w.step();
      Object.assign(ph.pos, { x: 0.95, y: 2.4, z: 4 }); // geometry changed under it: it is now over the slab, beyond the gate
      ph.vel.x = 0;
      ph.vel.z = 0;
      ph.vel.y = 0;
      let worstJump = 0;
      let crossed = false;
      let launchedFrames = 0;
      for (let i = 0; i < steps(3); i++) {
        const x0 = ph.pos.x;
        const z0 = ph.pos.z;
        const vx = ph.vel.x;
        const vz = ph.vel.z;
        w.step();
        worstJump = Math.max(worstJump, Math.hypot(ph.pos.x - x0, ph.pos.z - z0) - Math.hypot(vx, vz) * FIXED_DT);
        if (ph.pos.x < 0.15) crossed = true;
        if (ph.view().anim === 'launched') launchedFrames++;
      }
      expect(worstJump).toBeLessThan(0.05); // no snap: at most its own drift (+ separation noise)
      expect(crossed).toBe(false);
      // released: from 2.4 m it falls in ≈ 0.4 s — never held 'launched' beyond 0.3 s + that
      expect(launchedFrames * FIXED_DT).toBeLessThan(0.3 + 0.6);
    });
  }
});

describe('job 3.4: the separation push of an airborne body', () => {
  for (const kind of ['killVolume', 'deepWater'] as const) {
    it(`the real player walks into a launched phantom beside a ${kind} slab (x ≥ 0.40, y 2.19–2.35): 0 overlap frames, alive`, async () => {
      const { setupReal } = await import('./testkit');
      const w = setupReal([spawn(601, at(0, 0, 4), Math.PI)], at(-0.95, 0, 4), flatLevel([], [{ id: 7400, kind, box: box3(0.4, 2.19, 2, 4, 2.35, 6) }]), Math.PI / 2);
      w.run(0.05);
      const ph = w.enemies[0] as unknown as Ph;
      // the production launcher: 8 damage, a 1.5 m/s carry away from the player, 11.5 m/s lift
      deliverHit(w.ctx(), ph as never, { ...makeHit(w.player as never, ph as never, { kind: 'swipe', damage: 8, poiseDamage: 16, heavy: true, knockback: 0 }), knockback: { x: 1.5, y: 0, z: 0 }, launch: 11.5 } as HitInfo);
      let overlap = 0;
      for (let i = 0; i < steps(2.5); i++) {
        const p = w.player.pos;
        w.step({ ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: Math.atan2(ph.pos.x - p.x, ph.pos.z - p.z) });
        if (w.sim.physics.inZone(ph.bounds(), kind)) overlap++;
      }
      expect(overlap).toBe(0);
      expect(ph.alive()).toBe(true);
    });
  }
});

describe('job 3.5: the player Fire and the kerb', () => {
  it('the Fire (18 + 25 poise, 10 m/s push) toward deep water: an ordinary non-heavy hit, the push never carries it in', () => {
    const { w, ph } = one([{ id: 7500, kind: 'deepWater', box: box3(-6, -2, 5.2, 6, 0.6, 12) }]);
    const hp0 = (ph as unknown as { hp(): number }).hp();
    deliverHit(w.ctx(), ph as never, { ...makeHit(w.player as never, ph as never, { kind: 'fire', damage: 18, poiseDamage: 25, heavy: false, knockback: 0 }), thrown: true, knockback: { x: 0, y: 0, z: 10 } } as HitInfo);
    let overlap = 0;
    for (let i = 0; i < steps(1.5); i++) {
      w.step();
      if (w.sim.physics.inZone(ph.bounds(), 'deepWater')) overlap++;
    }
    expect(overlap).toBe(0);
    expect((ph as unknown as { hp(): number }).hp()).toBeLessThan(hp0);
  });
  it('GUARD (not a repro — the phantom\'s separation stops at the kerb face, so the blades\' kerb case cannot be produced here): the player overlapping it at x −0.35 beside a 0.36 m kerb under a kill slab (y 1.90–2.02): 0 overlap frames, not dead', async () => {
    const { setupReal } = await import('./testkit');
    // (the enemies reviewer's case: the player overlapping it at x −0.35, so separation pushes it at once toward the kerb)
    const level = flatLevel([{ id: 9500, box: box3(0.4, 0, 2, 4, 0.36, 6), material: 'stone', tag: 'kerb' }], [{ id: 7501, kind: 'killVolume', box: box3(0.4, 1.9, 2, 4, 2.02, 6) }]);
    const w = setupReal([spawn(601, at(0, 0, 4), Math.PI)], at(-0.35, 0, 4), level, Math.PI / 2);
    w.run(0.05);
    const ph = w.enemies[0] as unknown as Ph;
    let overlap = 0;
    for (let i = 0; i < steps(2.5); i++) {
      const p = w.player.pos;
      w.step({ ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: Math.atan2(ph.pos.x - p.x, ph.pos.z - p.z) });
      if (w.sim.physics.inZone(ph.bounds(), 'killVolume')) overlap++;
    }
    expect(overlap).toBe(0);
    expect((ph as unknown as { isDead(): boolean }).isDead()).toBe(false); // (alive() is false while it vanishes into a portal)
  });
});

// Dragon's Breath secondary invocation on charged circle attack (Captain 1290043f / 3b415b07).
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { AT, dummy, makeArena, stepAt, wall } from './testing';
import { ABILITY } from '../shared/tuning';
import { SWIRL_FIRE } from './playerCombat';

const real = (o: Parameters<typeof createPlayer>[0]) => createPlayer(o);
const fireView = (w: ReturnType<typeof makeArena>) => w.kit.combat.hud().abilities!.find((a) => a.id === 'fire')!;

function holdAndRelease(w: ReturnType<typeof makeArena>, windupSecs: number) {
  w.step(w.input([], ['attack']));
  let guard = 0;
  while (w.kit.combat.phase() !== 'windup' && guard++ < 80) w.step(w.input(['attack']));
  expect(w.kit.combat.phase(), 'entered windup').toBe('windup');
  const holdTicks = Math.max(0, Math.round(windupSecs / FIXED_DT));
  for (let k = 0; k < holdTicks; k++) w.step(w.input(['attack']));
  const fcDuringHold = (w.kit.combat.hud() as { fireCharge?: { level: number; progress: number; holding: boolean } }).fireCharge;
  const swirlLvlDuringHold = w.p.view().swirlFire;
  w.clear();
  w.step(w.input([], [], ['attack']));
  return { fcDuringHold, swirlLvlDuringHold };
}

describe("Dragon's Breath charged swirl (secondary invocation)", () => {
  it('before Dragon Breath is unlocked or with 0 charges, charged swirl is unchanged and emits no fire ring', () => {
    const w0 = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, -4.5), { hp: 100 })]);
    w0.settle();
    const { fcDuringHold, swirlLvlDuringHold } = holdAndRelease(w0, 0.2);
    expect(fcDuringHold).toBeUndefined();
    expect(swirlLvlDuringHold).toBeUndefined();
    w0.step(emptyInput(), 60);
    expect(w0.events('chargeRelease')[0]?.fireLevel).toBeUndefined();
    expect(w0.ds[0].log).toHaveLength(0);

    const w1 = makeArena(real, AT(-20, 0), 0, [dummy(51, AT(-20, -4.5), { hp: 100 })]);
    w1.kit.combat.grantAbility('fire');
    w1.kit.combat.ab.fireCharges = 0;
    w1.kit.combat.ab.fireRecharge = ABILITY.fire.recharge;
    w1.settle();
    const r1 = holdAndRelease(w1, 0.2);
    expect(r1.fcDuringHold).toBeUndefined();
    expect(r1.swirlLvlDuringHold).toBeUndefined();
    w1.step(emptyInput(), 60);
    expect(w1.events('chargeRelease')[0]?.fireLevel).toBeUndefined();
    expect(w1.ds[0].log).toHaveLength(0);

    const w2 = makeArena(real, AT(-20, 0), 0, []);
    w2.kit.combat.grantAbility('fire');
    w2.settle();
    w2.step(w2.input(['attack'], ['attack']));
    w2.step(w2.input([], [], ['attack']));
    w2.step(emptyInput(), 20);
    expect(fireView(w2).charges).toBe(ABILITY.fire.charges);
  });

  it('charging levels 1/2/3 match held fireball times & costs, show on HUD fireCharge + CharacterView.swirlFire, and reach 5 / 6.5 / 8 m on release', () => {
    const cases = [
      { hold: 0.1, level: 1 as const, inside: 4.5, outside: 5.9 },
      { hold: ABILITY.fire.levelTimes[0] + 0.05, level: 2 as const, inside: 6.0, outside: 7.4 },
      { hold: ABILITY.fire.levelTimes[1] + 0.05, level: 3 as const, inside: 7.5, outside: 9.0 },
    ];
    for (const c of cases) {
      const w = makeArena(real, AT(-20, 0), 0, [
        dummy(50, AT(-20 + c.inside, 0), { hp: 200 }),
        dummy(51, AT(-20 + c.outside, 0), { hp: 200 }),
      ]);
      w.kit.combat.grantAbility('fire');
      w.settle();
      w.step(w.input([], ['attack']));
      let g = 0;
      while (w.kit.combat.phase() !== 'windup' && g++ < 80) w.step(w.input(['attack']));
      for (let k = 0; k < Math.round(c.hold / FIXED_DT); k++) w.step(w.input(['attack']));
      w.ds[0].pos.x = w.p.pos.x + c.inside;
      w.ds[0].pos.z = w.p.pos.z;
      w.ds[1].pos.x = w.p.pos.x + c.outside;
      w.ds[1].pos.z = w.p.pos.z;
      const fcDuringHold = (w.kit.combat.hud() as { fireCharge?: { level: number; progress: number; holding: boolean } }).fireCharge;
      expect(fcDuringHold?.level, `L${c.level} HUD fireCharge`).toBe(c.level);
      expect(fcDuringHold?.holding).toBe(true);
      expect(w.p.view().swirlFire, `L${c.level} CharacterView.swirlFire`).toBe(c.level);

      w.clear();
      w.step(w.input([], [], ['attack']));
      expect(fireView(w).charges, `L${c.level} spent ${c.level} charges`).toBe(ABILITY.fire.charges - c.level);

      const cr = w.events('chargeRelease')[0];
      expect(cr.fireLevel).toBe(c.level);
      expect(cr.fireRadius).toBe(SWIRL_FIRE[c.level - 1].radius);
      expect(cr.fireDuration).toBe(SWIRL_FIRE[c.level - 1].duration);
      expect(cr.groundY).toBeCloseTo(w.p.pos.y, 1);

      const x0 = w.ds[0].pos.x;
      w.step(emptyInput(), stepAt(SWIRL_FIRE[c.level - 1].duration + 0.2));
      const inHits = (w.ds[0].log as (HitInfo & { splash?: boolean; thrown?: boolean; level?: number })[]).filter((h) => h.kind === 'fire');
      expect(inHits.length, `L${c.level} hits dummy at ${c.inside} m`).toBeGreaterThanOrEqual(1);
      expect(inHits[0].damage).toBe(SWIRL_FIRE[c.level - 1].damage);
      expect(inHits[0].splash).toBe(true);
      expect(inHits[0].thrown).toBe(true);
      expect(inHits[0].level).toBe(c.level);
      expect(w.ds[0].pos.x, `L${c.level} pushes outer enemy outward`).toBeGreaterThan(x0 + 0.5);
      expect(w.ds[1].log, `L${c.level} misses dummy beyond ${c.outside} m`).toHaveLength(0);
    }
  });

  it('enemy inside blade reach takes both blade + fire damage but is pushed ONCE (not twice as far)', () => {
    const runOne = (grantFire: boolean) => {
      const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-18.0, 0), { hp: 200 })]);
      if (grantFire) w.kit.combat.grantAbility('fire');
      w.settle();
      w.step(w.input([], ['attack']));
      let g = 0;
      while (w.kit.combat.phase() !== 'windup' && g++ < 80) w.step(w.input(['attack']));
      for (let k = 0; k < 6; k++) w.step(w.input(['attack']));
      w.ds[0].pos.x = w.p.pos.x + 2.0;
      w.ds[0].pos.z = w.p.pos.z;
      const x0 = w.ds[0].pos.x;
      w.clear();
      w.step(w.input([], [], ['attack']));
      w.step(emptyInput(), 45);
      return { push: w.ds[0].pos.x - x0, log: w.ds[0].log, hp: w.p.hp(), maxHp: w.p.maxHp() };
    };
    const plain = runOne(false);
    const fire = runOne(true);

    const kinds = fire.log.map((h) => h.kind);
    expect(kinds).toContain('spin');
    expect(kinds).toContain('fire');
    expect(fire.push).toBeGreaterThan(plain.push * 0.8);
    expect(fire.push).toBeLessThan(plain.push * 1.35);
    expect(fire.hp, 'never hurts the player').toBe(fire.maxHp);
  });

  it('stops at walls, does not cross floors / galleries, and spends 0 charges when interrupted during windup', () => {
    const w = makeArena(real, AT(-20, 0), 0, [
      dummy(50, AT(-15.8, 0), { hp: 100 }),
      dummy(51, { x: -20, y: 3.01, z: -2.0 }, { hp: 100 }),
    ]);
    w.sim.physics.setDynamicSolids([
      wall(9001, -17.5, 0, -4, -17.0, 4, 4),
      wall(9002, -22, 2.5, -4, -18, 3.0, -0.5),
    ]);
    w.kit.combat.grantAbility('fire');
    w.settle();
    w.step(w.input([], ['attack']));
    let g = 0;
    while (w.kit.combat.phase() !== 'windup' && g++ < 80) w.step(w.input(['attack']));
    for (let k = 0; k < 6; k++) w.step(w.input(['attack']));
    w.ds[0].pos.x = -15.8;
    w.ds[0].pos.z = w.p.pos.z;
    w.clear();
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 50);
    expect(w.ds[0].log, 'blocked by wall').toHaveLength(0);
    expect(w.ds[1].log, 'gallery above floor untouched').toHaveLength(0);

    const h = makeArena(real, AT(-20, 0), 0, []);
    h.kit.combat.grantAbility('fire');
    h.settle();
    h.step(h.input([], ['attack']));
    let g2 = 0;
    while (h.kit.combat.phase() !== 'windup' && g2++ < 80) h.step(h.input(['attack']));
    h.step(h.input(['attack']), 20);
    h.kit.combat.interrupt('hurt');
    h.step(emptyInput(), 10);
    expect(fireView(h).charges, 'interrupted windup spends nothing').toBe(ABILITY.fire.charges);
    expect(h.events('chargeRelease')).toHaveLength(0);
  });

  it('shallow water suppresses fire gathering (no HUD fireCharge / swirlFire, 0 spent on release); walking onto dry ground while holding begins gathering from level 1', () => {
    const w = makeArena(real, AT(-20, 0), 0, []);
    w.kit.combat.grantAbility('fire');
    // Patch physics.waterAt so z < 2 is shallow ankle-deep water (surfaceY = 0.25 > feet y = 0, not deep enough to swim)
    const origWater = w.sim.physics.waterAt.bind(w.sim.physics);
    w.sim.physics.waterAt = (x, z) => (z < 2 ? ({ surfaceY: 0.25, depth: 0.25, river: {} } as ReturnType<typeof origWater>) : origWater(x, z));
    w.settle();

    // 1. Charge for 2.0 s while standing in shallow water: no fire gathers, release spends 0 charges and emits no fireLevel
    w.step(w.input([], ['attack']));
    let g = 0;
    while (w.kit.combat.phase() !== 'windup' && g++ < 80) w.step(w.input(['attack']));
    for (let k = 0; k < Math.round(2.0 / FIXED_DT); k++) {
      w.step(w.input(['attack']));
      expect(w.p.view().swirlFire, 'no swirlFire while in shallow water').toBeUndefined();
      expect((w.kit.combat.hud() as { fireCharge?: unknown }).fireCharge, 'no HUD fireCharge while in shallow water').toBeUndefined();
    }
    w.clear();
    w.step(w.input([], [], ['attack']));
    expect(w.events('chargeRelease')[0]?.fireLevel).toBeUndefined();
    expect(fireView(w).charges).toBe(ABILITY.fire.charges);

    // 2. Start holding in shallow water for 1.8 s, then walk onto dry ground (z >= 2) while still holding:
    //    gathering begins only once dry (starts at level 1, not jumping to level 3), and release spends 1 charge!
    w.step(emptyInput(), 40);
    w.p.pos.z = 0;
    w.step(w.input([], ['attack']));
    g = 0;
    while (w.kit.combat.phase() !== 'windup' && g++ < 80) w.step(w.input(['attack']));
    for (let k = 0; k < Math.round(1.8 / FIXED_DT); k++) w.step(w.input(['attack']));
    expect(w.p.view().swirlFire).toBeUndefined();
    // Step onto dry ground while still holding attack
    w.p.pos.z = 3.0;
    w.step(w.input(['attack']), 3);
    expect(w.p.view().swirlFire, 'begins gathering at level 1 upon leaving water').toBe(1);
    expect((w.kit.combat.hud() as { fireCharge?: { level: number } }).fireCharge?.level).toBe(1);
    w.clear();
    w.step(w.input([], [], ['attack']));
    expect(w.events('chargeRelease')[0]?.fireLevel).toBe(1);
    expect(fireView(w).charges).toBe(ABILITY.fire.charges - 1);
  });
});

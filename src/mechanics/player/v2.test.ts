// Movement v2: re-review findings a–h (+ the world reviewer's safe-ground repro) and water (plan §2 "Water").
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, forwardFromYaw, type Vec3 } from '../../core/math';
import { FREE, ROOTED, type MotorDirective, type MotorMode, type MotorView, type PlayerCombatModule } from '../shared/player';
import { MOVE, PLAYER, STEALTH } from '../shared/tuning';
import { LOCAL } from './motor';
import { rig, type InputSpec, type Rig } from './testkit';

const DT = FIXED_DT;
const EAST = -Math.PI / 2; // camera yaw whose forward is −X
const MEADOW = { x: -15, y: 0, z: 0 };
const POOL = box3(-24, -4, 44, -12, -0.4, 56);
const overlaps = (a: ReturnType<typeof box3>, b: ReturnType<typeof box3>) =>
  a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;

function combatRig(spawn: Vec3, opts: { yaw?: number; settle?: number; level?: (l: Level) => void } = {}) {
  let decide: (m: MotorView) => MotorDirective = () => FREE;
  const seen: { grounded: boolean; mode: MotorMode }[] = [];
  const interrupts: string[] = [];
  const combat: PlayerCombatModule = {
    update: (_c, _s, m) => {
      seen.push({ grounded: m.grounded, mode: m.mode });
      return decide(m);
    },
    interrupt: (r) => interrupts.push(r),
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  };
  const r = rig(spawn, { ...opts, combat });
  return { ...r, seen, interrupts, set: (f: (m: MotorView) => MotorDirective) => (decide = f), fixed: (d: MotorDirective) => (decide = () => d) };
}

// ================================================================================================= Part 1
describe('a: a dodge start drops the cancelled action for the whole step', () => {
  it('an immediate backward roll out of a forward swipe drive moves backward on its first tick', () => {
    const r = combatRig(MEADOW);
    const swipe: MotorDirective = { ...FREE, setVelXZ: { x: 0, z: 5 }, snapYaw: 0, anim: { anim: 'swipe', time: 0, progress: 0.1 } };
    r.fixed(swipe);
    r.run(3);
    const z0 = r.p.pos.z;
    r.step({ down: ['back'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('dodge');
    expect(r.events('dodge')[0].dir.z).toBeLessThan(-0.99);
    expect(r.p.pos.z).toBeLessThan(z0); // not +0.083 m first
  });
  it('the same for an air dash', () => {
    const r = combatRig(MEADOW);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(4, { down: ['jump'] });
    r.fixed({ ...FREE, setVelXZ: { x: 0, z: 5 }, anim: { anim: 'airSwipe', time: 0, progress: 0.1 } });
    const z0 = r.p.pos.z;
    r.step({ down: ['back'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('airDash');
    expect(r.p.pos.z).toBeLessThan(z0);
  });
});

describe('b: support is resolved before combat on the first update', () => {
  it('combat sees a grounded motor on tick one (meadow, no settle)', () => {
    const r = combatRig(MEADOW, { settle: 0 });
    r.step({ pressed: ['attack'] });
    expect(r.seen[0]).toEqual({ grounded: true, mode: 'ground' });
  });
  it('a first-tick Space on the hill slope (25, 0, 20) is a ground jump', () => {
    const r = rig({ x: 25, y: 0, z: 20 }, { settle: 0 });
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
  });
  it('after a respawn too', () => {
    const r = combatRig(MEADOW);
    r.p.respawn({ x: 25, y: 0, z: 20 }, r.sim.context(emptyInput(), DT));
    r.seen.length = 0;
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.seen[0]).toEqual({ grounded: true, mode: 'ground' });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
  });
});

describe('c: safe ground over water, dynamic support, local search', () => {
  it('the log bridge and the stepping stones at z 48 / 51 are safe spots', () => {
    const r = rig(MEADOW);
    expect(r.p.body.isSafeSpot({ x: -1, y: 0.301, z: 50 })).toBe(true);
    expect(r.p.body.isSafeSpot({ x: 8, y: 0.201, z: 48 })).toBe(true);
    expect(r.p.body.isSafeSpot({ x: 8, y: 0.201, z: 51 })).toBe(true);
    expect(r.p.body.isSafeSpot({ x: -6, y: -1.39, z: 50 })).toBe(false); // feet in deep water
  });
  it('a dynamic (moving) solid is never safe ground', () => {
    const lift: Solid = { id: 777, box: box3(-17, 0, -2, -13, 2, 2), material: 'wood' };
    const r = rig(MEADOW);
    r.sim.physics.setDynamicSolids([lift]);
    expect(r.p.body.isSafeSpot({ x: -15, y: 2.001, z: 0 })).toBe(false);
  });
  it('falling off the bridge into the deep pool returns you to the bridge', () => {
    const r = rig({ x: -1, y: 0.31, z: 45 }); // camera yaw 0: forward = +Z along the deck
    r.run(40, { down: ['forward'], move: { x: 0, y: 0.4 } });
    expect(r.p.pos.y).toBeCloseTo(0.3, 1);
    const onDeck = { ...r.p.body.lastSafe };
    expect(onDeck.y).toBeCloseTo(0.3, 1);
    r.p.pos.x = -18; // into the deep pool
    r.p.pos.y = -2;
    r.p.pos.z = 50;
    r.step();
    expect(r.events('playerDamaged')).toHaveLength(1);
    expect(Math.hypot(r.p.pos.x - onDeck.x, r.p.pos.z - onDeck.z)).toBeLessThan(0.01);
    expect(r.p.pos.y).toBeCloseTo(0.3, 1);
  });
  for (const [bank, spawn, yaw] of [
    ['south', { x: -18, y: 0, z: 36 }, 0],
    ['north', { x: -18, y: 0, z: 64 }, Math.PI],
  ] as const)
    it(`sloping ${bank} bank of the pool: the return lands within 3 m of where the player left dry ground`, () => {
      const r = rig(spawn, { yaw });
      let lastDry: Vec3 = { ...r.p.pos };
      r.until(() => r.events('playerDamaged').length > 0, () => {
        const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z);
        if (!w || r.p.pos.y > w.surfaceY) lastDry = { ...r.p.pos };
        return { down: ['forward'], yaw, move: { x: 0, y: 0.5 } };
      }, 600);
      expect(r.events('playerDamaged')).toHaveLength(1);
      expect(Math.hypot(r.p.pos.x - lastDry.x, r.p.pos.z - lastDry.z)).toBeLessThan(3);
      expect(overlaps(r.p.bounds(), POOL)).toBe(false);
    });
  it('when the recorded spot itself fails validation, a nearby ring spot is used before any checkpoint', () => {
    const r = rig({ x: -18, y: 0, z: 36 });
    r.run(10);
    // corrupt the recorded spot: put it into the pool margin; the ring search must find dry ground within 3 m
    r.p.body.lastSafe = { x: -18, y: 0, z: 43.4 };
    r.p.pos.x = -18;
    r.p.pos.y = -2;
    r.p.pos.z = 50;
    r.step();
    expect(Math.hypot(r.p.pos.x + 18, r.p.pos.z - 43.4)).toBeLessThanOrEqual(3.01);
    expect(r.p.body.isSafeSpot(r.p.pos)).toBe(true);
  });
});

describe('d: overhanging tops', () => {
  it('the fort tower top (0.6 m roof slab over the face) is auto-mantled from (17, 0, 177)', () => {
    const r = rig({ x: 17, y: 0, z: 177 });
    const n = r.until(() => r.p.motor.grounded && r.p.pos.y > 12.5, { down: ['forward'] }, 900);
    expect(n).toBeGreaterThan(0);
    expect(r.p.pos.y).toBeCloseTo(12.6, 1);
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
  });
});

describe('e: a solid moving into a scripted move aborts it', () => {
  it('a dynamic solid dropped over the vault destination after take-off: abort to the last free pose, no ejection', () => {
    const r = rig({ x: 4, y: 0, z: 13 });
    r.until(() => r.p.motor.mode === 'mantle' && r.p.motor.modeTime > 0.05, { down: ['forward'] }, 200);
    const route = [...r.p.body.mantleRoute()];
    const dest = route[route.length - 1];
    r.sim.physics.setDynamicSolids([{ id: 778, box: box3(dest.x - 1, dest.y - 0.5, dest.z - 0.6, dest.x + 1, dest.y + 2, dest.z + 1), material: 'wood' }]);
    const p0 = { ...r.p.pos };
    for (let i = 0; i < 30; i++) {
      r.step({ down: ['forward'] });
      expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
      expect(Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z)).toBeLessThan(2);
    }
    expect(r.p.motor.mode).not.toBe('mantle');
    expect(r.p.body.mantleRoute()).toHaveLength(0);
  });
});

describe('f: directive matrix with the original direction still held', () => {
  const ATTACHED: { mode: MotorMode; spawn: Vec3; input: InputSpec; first?: InputSpec; ready: (r: Rig) => boolean }[] = [
    { mode: 'climb', spawn: { x: 15, y: 0, z: 78 }, input: { down: ['forward'] }, ready: (r) => r.p.motor.mode === 'climb' && r.p.pos.y > 4 },
    { mode: 'ledgeHang', spawn: { x: 0.4, y: 0, z: 19 }, input: { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, first: { down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } }, ready: (r) => r.p.motor.mode === 'ledgeHang' },
    { mode: 'wallRun', spawn: { x: 39, y: 0, z: 85 }, input: { down: ['forward', 'sprint'], yaw: EAST }, ready: (r) => r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.1 },
  ];
  const REATTACH: MotorMode[] = ['climb', 'ledgeHang', 'wallRun', 'wallSlide'];
  for (const a of ATTACHED)
    for (const which of ['snapYaw', 'snapTo'] as const)
      it(`${which} ends ${a.mode}, keeps the yaw and suppresses re-attachment while ${JSON.stringify(a.input.down)} stays held`, () => {
        const r = combatRig(a.spawn);
        if (a.first) r.step(a.first);
        expect(r.until(() => a.ready(r), a.input, 400)).toBeGreaterThanOrEqual(0);
        r.fixed(which === 'snapYaw' ? { ...FREE, snapYaw: 1 } : { ...FREE, snapTo: { ...r.p.pos } });
        r.step(a.input);
        r.fixed(FREE);
        expect(['air', 'ground']).toContain(r.p.motor.mode);
        if (which === 'snapYaw') expect(r.p.yaw).toBeCloseTo(1, 6);
        for (let i = 0; i < Math.floor(MOVE.ledgeRegrabDelay / DT) - 1; i++) {
          r.step(a.input);
          expect(REATTACH).not.toContain(r.p.motor.mode);
        }
      });

  const vaulting = () => {
    const r = combatRig({ x: 4, y: 0, z: 13 });
    r.until(() => r.p.motor.mode === 'mantle' && r.p.motor.modeTime > 0.05, { down: ['forward'] }, 200);
    return r;
  };
  it('mantle / vault: snapTo aborts the move into the air from the valid pose', () => {
    const r = vaulting();
    const y = r.sim.physics.groundHeight(4, 17).y + 0.05;
    r.fixed({ ...FREE, snapTo: { x: 4, y, z: 17 } });
    r.step({ down: ['forward'] });
    expect(['air', 'ground']).toContain(r.p.motor.mode);
    expect(r.p.pos.z).toBeCloseTo(17, 1); // snapped, then one ordinary air step
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
  });
  it('mantle / vault: snapYaw and setVelXZ / setVelY are queued and applied on exit', () => {
    const r = vaulting();
    r.fixed({ ...FREE, snapYaw: 2, setVelXZ: { x: 1, z: 2 }, setVelY: 3 });
    r.step({ down: ['forward'] });
    r.fixed(FREE);
    expect(r.p.motor.mode).toBe('mantle');
    expect(r.p.yaw).not.toBeCloseTo(2, 3);
    r.until(() => r.p.motor.mode !== 'mantle', { down: ['forward'] }, 60);
    // the exit step applied the queue (then the ground step ran on top of it this same tick is not the case: exit = ground)
    expect(r.p.yaw).toBeCloseTo(2, 6);
    expect(r.p.vel.x).toBeCloseTo(1, 6);
    expect(r.p.vel.z).toBeCloseTo(2, 6);
    expect(r.p.vel.y).toBeCloseTo(3, 6);
  });
  it('ROOTED never affects a scripted move: the vault completes with its exit speed', () => {
    const r = vaulting();
    r.fixed(ROOTED);
    r.until(() => r.p.motor.mode !== 'mantle', { down: ['forward'] }, 60);
    expect(r.p.motor.mode).toBe('ground');
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.vaultMinSpeed);
  });
  it('air dash: impulses are queued and applied when the dash ends; ROOTED does not stop it', () => {
    const r = combatRig(MEADOW);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(4, { down: ['jump'] });
    r.step({ down: ['forward'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('airDash');
    r.fixed(ROOTED);
    r.step({ down: ['forward'] });
    expect(r.p.vel.z).toBeCloseTo(MOVE.airDashSpeed, 3);
    r.fixed({ ...FREE, setVelXZ: { x: 3, z: 0 } });
    r.step({ down: ['forward'] });
    r.fixed(FREE);
    expect(r.p.motor.mode).toBe('airDash');
    r.until(() => r.p.motor.mode !== 'airDash', {}, 30);
    expect(r.p.vel.x).toBeCloseTo(3, 0);
  });
});

describe('g: the slide tail is a loud crouch-brake, not a silent sneak', () => {
  it('first grounded frame after a full sprint slide with C held', () => {
    const r = rig(MEADOW);
    r.run(40, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    r.until(() => r.p.motor.mode === 'ground', { down: ['forward', 'sneak'] }, 120);
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.sneakSpeed + 0.5);
    expect(r.p.stealth()).toMatchObject({ sneaking: false, noiseRadius: STEALTH.noiseRun });
    expect(r.p.view().anim).toBe('slide');
    r.until(() => r.p.body.speedXZ() <= MOVE.sneakSpeed + 0.5, { down: ['forward', 'sneak'] }, 60);
    r.step({ down: ['forward', 'sneak'] });
    expect(r.p.stealth()).toMatchObject({ sneaking: true, noiseRadius: 0 });
    expect(r.p.view().anim).toBe('sneak');
  });
});

describe('h: nits', () => {
  it('a neutral dash from vines goes along the facing, not an old wall normal', () => {
    const r = rig({ x: -15, y: 0, z: 18 }, { level: (l) => l.zones.push({ id: 992, kind: 'climb', box: box3(-20, 0, 20, -10, 8, 21) }) });
    r.until(() => r.p.motor.mode === 'climb', { down: ['forward'] }, 120);
    r.run(10, { move: { x: 0, y: 1 } });
    const fwd = forwardFromYaw(r.p.yaw);
    r.step({ pressed: ['dodge'] });
    const dir = r.events('dodge')[0].dir;
    expect(dir.x).toBeCloseTo(fwd.x, 6);
    expect(dir.z).toBeCloseTo(fwd.z, 6);
  });
  it('fresh / stale: re-contact with the same face after its run + jump only slides; Space is the fallback double jump, no refill', () => {
    const r = rig({ x: -33, y: 0, z: 74 }, { yaw: EAST });
    r.until(() => r.p.motor.mode === 'wallRun', { down: ['forward', 'sprint'], yaw: EAST }, 120);
    r.until(() => r.p.motor.mode !== 'wallRun', { down: ['forward'], yaw: EAST }, 60); // the whole run up
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: EAST });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['wall']);
    expect(r.p.body.airJumpAvailable).toBe(true); // a fresh wall jump refills the double jump
    r.run(Math.ceil(MOVE.wallJumpLock / DT) + 1, { yaw: EAST });
    r.step({ down: ['forward'], pressed: ['dodge'], yaw: EAST }); // air dash straight back into the same face
    expect(r.p.motor.mode).toBe('airDash');
    expect(r.until(() => r.p.motor.mode === 'wallSlide', { down: ['forward'], yaw: EAST }, 60)).toBeGreaterThanOrEqual(0);
    expect(r.p.motor.grounded).toBe(false);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: EAST });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['wall', 'double']); // stale face: no wall jump, the fallback
    expect(r.p.body.airJumpAvailable).toBe(false); // and no refill
  });
});

// ================================================================================================= Part 2: water
describe('water', () => {
  it('wades across the shallow ford (x 35) at 0.6 × speed with splashes and loud footsteps', () => {
    const r = rig({ x: 35, y: 0, z: 38 });
    let wadeSpeed = 0;
    let waded = 0;
    let streak = 0;
    r.until(() => r.p.pos.z > 56, () => {
      if (r.p.body.wading) {
        waded++;
        streak++;
        if (streak > 6) wadeSpeed = Math.max(wadeSpeed, r.p.body.speedXZ()); // after braking into the water (normal decel)
        expect(r.p.motor.mode).toBe('ground');
      } else streak = 0;
      return { down: ['forward'] };
    }, 900);
    expect(waded).toBeGreaterThan(30);
    expect(wadeSpeed).toBeLessThanOrEqual(MOVE.runSpeed * MOVE.waterSpeedMul + 0.01);
    expect(r.events('splash').length).toBeGreaterThan(3);
    expect(r.events('footstep').some((e) => e.surface === 'water')).toBe(true);
    expect(r.events('jump')).toHaveLength(0);
  });
  it('sneaking in shallow water is loud (noise × 2) and there is no slide in water', () => {
    const r = rig({ x: 35, y: 0, z: 46 });
    r.run(30, { down: ['forward', 'sneak'] });
    expect(r.p.body.wading).toBe(true);
    expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseWalk * LOCAL.waterNoiseMul);
    r.run(30, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).not.toBe('slide');
  });
  it('sprints across the stream (x 20) on the water without sinking', () => {
    const r = rig({ x: 20, y: 0, z: 36 });
    let skimmed = 0;
    let sank = false;
    r.until(() => r.p.pos.z > 57, () => {
      const m = r.p.body;
      if (m.skimming) {
        skimmed++;
        expect(r.p.view().anim).toBe('waterSkim');
        const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z)!;
        expect(r.p.pos.y).toBeCloseTo(w.surfaceY, 5);
      }
      if (m.mode === 'swim' || m.wading) sank = true;
      return { down: ['forward', 'sprint'] };
    }, 300);
    expect(skimmed).toBeGreaterThan(20);
    expect(sank).toBe(false);
    expect(r.events('splash').length).toBeGreaterThan(3);
    expect(r.p.body.skimming).toBe(false); // ended on the far bank
  });
  it('a long diagonal water run (mostly along the ford) ends when the timer runs out, and does not restart', () => {
    const yaw = 1.2; // mostly +X: a long way across
    const r = rig({ x: 10, y: 0, z: 38 }, { yaw });
    let t = 0;
    let after: string | null = null;
    r.until(() => after !== null, () => {
      if (r.p.body.skimming) t += DT;
      else if (t > 0) after = r.p.motor.mode;
      return { down: ['forward', 'sprint'], yaw };
    }, 400);
    expect(t).toBeGreaterThan(1);
    expect(t).toBeLessThanOrEqual(MOVE.skimTime + DT);
    expect(after).toBe('air'); // sinking …
    r.run(30, { down: ['forward'], yaw });
    expect(['swim', 'ground']).toContain(r.p.motor.mode); // … into the river
    expect(r.p.body.skimming).toBe(false); // no instant re-skim while still fast
  });
  it('a water run can jump off the surface', () => {
    const r = rig({ x: 20, y: 0, z: 36 });
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 200);
    r.run(5, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.p.motor.mode).toBe('air');
    expect(r.events('jump').at(-1)?.kind).toBe('ground');
  });
  it('swims in the deep stream (outside the pool zone), at swim speed, then walks out on the bank with no state leaking', () => {
    const r = rig({ x: -6, y: -1.4, z: 50 });
    expect(r.p.motor.mode).toBe('swim');
    expect(r.p.view().anim).toBe('swim');
    r.run(40, { down: ['forward'] });
    expect(r.p.body.speedXZ()).toBeLessThanOrEqual(MOVE.swimSpeed + 0.01);
    r.until(() => r.p.motor.mode === 'ground' && r.p.pos.y > -0.3, { down: ['forward'] }, 600);
    expect(r.p.body.skimming).toBe(false);
    r.run(30, { down: ['forward'] });
    expect(r.p.body.wading).toBe(false);
    expect(r.p.body.speedXZ()).toBeCloseTo(MOVE.runSpeed, 1);
    expect(r.events('playerDamaged')).toHaveLength(0);
    // a normal jump on dry ground afterwards
    const y0 = r.p.pos.y;
    let top = y0;
    r.step({ down: ['jump'], pressed: ['jump'] });
    for (let i = 0; i < 60; i++) {
      r.step({ down: ['jump'] });
      top = Math.max(top, r.p.pos.y);
    }
    expect(top - y0).toBeGreaterThan(2);
  });
  it('jumps out of the water at × 0.8; climbs out onto a stepping stone from the water (mantle)', () => {
    const r = rig({ x: 6, y: -1.4, z: 48 }, { yaw: Math.PI / 2 });
    expect(r.p.motor.mode).toBe('swim');
    const y0 = r.p.pos.y;
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.p.vel.y).toBeCloseTo(MOVE.jumpSpeed * MOVE.waterJumpMul - MOVE.gravity * DT, 3);
    r.until(() => r.p.motor.mode === 'swim' && r.p.pos.y < y0 + 0.2, {}, 120);
    expect(r.until(() => r.p.motor.mode === 'mantle', { down: ['forward'], yaw: Math.PI / 2 }, 200)).toBeGreaterThan(0);
    r.until(() => r.p.motor.mode !== 'mantle', { down: ['forward'], yaw: Math.PI / 2 }, 60);
    expect(r.p.pos.y).toBeCloseTo(0.2, 1);
    expect(r.p.pos.x).toBeGreaterThan(7.4);
  });
  it("the pool's deepWater zone while submerged is still the hazard", () => {
    const r = rig({ x: -8, y: -1.4, z: 50 }, { yaw: EAST });
    r.until(() => r.events('playerDamaged').length > 0, { down: ['forward'], yaw: EAST }, 600);
    expect(r.p.hp()).toBe(PLAYER.maxHp - 1);
    expect(r.p.body.isSafeSpot(r.p.pos)).toBe(true);
    expect(r.p.motor.mode).toBe('ground');
  });
});

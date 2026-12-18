// Movement acceptance (plan §2): ground, jump, forgiveness, sprint, dodge / air dash, tunnelling. Deterministic at FIXED_DT.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { forwardFromYaw } from '../../core/math';
import { MOVE, REACH } from '../shared/tuning';
import { inp, rig } from './testkit';

const MEADOW = { x: -15, y: 0, z: 0 };
const DT = FIXED_DT;

describe('ground + jump', () => {
  it('moves camera-relative for four camera yaws and turns the body to the motion', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const r = rig(MEADOW);
      r.run(40, { down: ['forward'], yaw });
      const f = forwardFromYaw(yaw);
      expect(r.p.vel.x).toBeCloseTo(f.x * MOVE.runSpeed, 1);
      expect(r.p.vel.z).toBeCloseTo(f.z * MOVE.runSpeed, 1);
      expect(Math.cos(r.p.yaw - yaw)).toBeGreaterThan(0.999);
      // strafing right relative to the camera
      r.run(40, { down: ['right'], yaw });
      const right = { x: -Math.cos(yaw), z: Math.sin(yaw) };
      expect(r.p.vel.x * right.x + r.p.vel.z * right.z).toBeCloseTo(MOVE.runSpeed, 1);
    }
  });

  it('jump apex is 2.2 m ± 0.1 with Space held; an early release gives a much lower hop', () => {
    const apex = (holdSteps: number) => {
      const r = rig(MEADOW);
      const y0 = r.p.pos.y;
      let top = y0;
      r.step({ down: ['jump'], pressed: ['jump'] });
      for (let i = 1; i < 70; i++) {
        r.step(i < holdSteps ? { down: ['jump'] } : {});
        top = Math.max(top, r.p.pos.y);
      }
      expect(r.p.motor.grounded).toBe(true);
      return top - y0;
    };
    const full = apex(999);
    expect(Math.abs(full - REACH.jumpHeight)).toBeLessThan(0.1);
    const hop = apex(1);
    expect(hop).toBeLessThan(full * 0.35);
    expect(hop).toBeGreaterThan(0.2);
    const mid = apex(8);
    expect(mid).toBeGreaterThan(hop);
    expect(mid).toBeLessThan(full);
  });

  it('coyote time works at its limit and fails one frame beyond (double jump instead)', () => {
    // walk +X off the top of the 5 m wall (x 32..34)
    const leaveStep = () => {
      const r = rig({ x: 33, y: 5, z: 90 }, { yaw: Math.PI / 2 });
      return r.until(() => !r.p.motor.grounded, { down: ['forward'], yaw: Math.PI / 2, move: { x: 0, y: 0.4 } });
    };
    const L = leaveStep();
    expect(L).toBeGreaterThan(0);
    const coyoteFrames = Math.round(MOVE.coyoteTime / DT);
    const kindAt = (extra: number) => {
      const r = rig({ x: 33, y: 5, z: 90 }, { yaw: Math.PI / 2 });
      for (let i = 0; i < L + extra; i++) r.step({ down: ['forward'], yaw: Math.PI / 2, move: { x: 0, y: 0.4 } });
      r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: Math.PI / 2, move: { x: 0, y: 0.4 } });
      return r.events('jump').map((e) => e.kind);
    };
    // the jump step after `extra` more steps is (extra + 1) frames after leaving the ground
    expect(kindAt(coyoteFrames - 1)).toEqual(['ground']); // exactly coyoteTime
    expect(kindAt(coyoteFrames)).toEqual(['double']); // one frame beyond
  });

  it('jump buffer works at its limit and fails one frame beyond', () => {
    // jump, double jump at the apex, then press Space shortly before landing (no air jump left)
    const script = (pressAt: number, n: number) => {
      const r = rig(MEADOW);
      let landed = -1;
      for (let i = 0; i < n; i++) {
        const pressed = i === 0 || i === 20 || i === pressAt ? (['jump'] as const) : [];
        const wasAir = !r.p.motor.grounded;
        r.step({ down: i < 40 ? ['jump'] : [], pressed: [...pressed] });
        if (i > 0 && wasAir && r.p.motor.grounded && landed < 0) landed = i;
      }
      return { r, landed };
    };
    const { landed } = script(-1, 120);
    expect(landed).toBeGreaterThan(30);
    const bufferFrames = Math.floor(MOVE.jumpBuffer / DT + 1e-6); // 7
    const groundJumps = (pressAt: number) => script(pressAt, landed + 4).r.events('jump').filter((e) => e.kind === 'ground').length;
    // the buffered press fires on the first grounded step (landed + 1)
    expect(groundJumps(landed + 1 - bufferFrames)).toBe(2);
    expect(groundJumps(landed - bufferFrames)).toBe(1);
  });

  it('exactly one double jump per airtime; restored by landing and by a wall jump', () => {
    const r = rig(MEADOW);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(10, { down: ['jump'] });
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(10, { down: ['jump'] });
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground', 'double']);
    r.until(() => r.p.motor.grounded, {});
    r.run(2);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(10, { down: ['jump'] });
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground', 'double', 'ground', 'double']);
    expect(r.p.body.airJumpAvailable).toBe(false);
  });
});

describe('sprint', () => {
  it('sprints while X is held and latches while the stick stays pushed', () => {
    const r = rig(MEADOW);
    r.run(30, { down: ['forward', 'sprint'] });
    expect(r.p.vel.z).toBeCloseTo(MOVE.sprintSpeed, 1);
    expect(r.p.motor.sprinting).toBe(true);
    r.run(60, { down: ['forward'] }); // X released, W still held: latched
    expect(r.p.vel.z).toBeCloseTo(MOVE.sprintSpeed, 1);
    r.run(Math.ceil(MOVE.sprintGrace / DT) + 2, {}); // stick released past the grace → latch drops
    expect(r.p.body.sprintLatched).toBe(false);
    r.run(40, { down: ['forward'] });
    expect(r.p.vel.z).toBeCloseTo(MOVE.runSpeed, 1);
    expect(r.p.motor.sprinting).toBe(false);
  });

  it('a Shift press dodges first; Shift still held turns into a sprint', () => {
    const r = rig(MEADOW);
    r.step({ down: ['forward'], pressed: ['dodge'], held: { dodge: DT } });
    expect(r.p.motor.mode).toBe('dodge');
    expect(r.events('dodge')).toHaveLength(1);
    for (let i = 1; i < 60; i++) r.step({ down: ['forward', 'dodge'], held: { dodge: (i + 1) * DT } });
    expect(r.p.motor.mode).toBe('ground');
    expect(r.p.motor.sprinting).toBe(true);
    expect(r.p.vel.z).toBeCloseTo(MOVE.sprintSpeed, 1);
    expect(r.events('dodge')).toHaveLength(1); // holding does not re-dodge
  });

  it('a short Shift tap is only a dodge (no sprint afterwards)', () => {
    const r = rig(MEADOW);
    r.step({ down: ['forward'], pressed: ['dodge'], held: { dodge: DT } });
    r.step({ down: ['forward', 'dodge'], held: { dodge: 2 * DT } });
    r.run(60, { down: ['forward'] });
    expect(r.p.motor.sprinting).toBe(false);
    expect(r.p.vel.z).toBeCloseTo(MOVE.runSpeed, 1);
  });
});

describe('dodge + air dash', () => {
  it('dodge roll travels 3.5–4.1 m with i-frames exactly inside the tuned window', () => {
    const r = rig(MEADOW);
    const z0 = r.p.pos.z;
    r.step({ down: ['forward'], pressed: ['dodge'] });
    let invFrames = 0;
    let dist = 0;
    while (r.p.motor.mode === 'dodge') {
      const t = r.p.motor.modeTime;
      expect(r.p.motor.dodgeInvulnerable).toBe(t >= MOVE.dodgeIFrameStart - 1e-6 && t <= MOVE.dodgeIFrameEnd + 1e-6);
      expect(r.p.motor.height).toBeCloseTo(1.05);
      if (r.p.motor.dodgeInvulnerable) invFrames++;
      dist = r.p.pos.z - z0;
      r.step({});
    }
    expect(dist).toBeGreaterThanOrEqual(3.5);
    expect(dist).toBeLessThanOrEqual(4.1);
    expect(invFrames).toBe(Math.floor((MOVE.dodgeIFrameEnd - MOVE.dodgeIFrameStart) / DT + 1e-6) + 1);
    expect(r.p.motor.dodgeInvulnerable).toBe(false);
  });

  it('a jump cancels the roll from dodgeCancelFrom, not before', () => {
    const jumpAt = (t: number) => {
      const r = rig(MEADOW);
      r.step({ down: ['forward'], pressed: ['dodge'] });
      while (r.p.motor.modeTime < t - 1e-6) r.step({ down: ['forward'] });
      r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
      return { mode: r.p.motor.mode, jumps: r.events('jump').length };
    };
    // the press lands on the step after modeTime reached t (modeTime + dt)
    expect(jumpAt(MOVE.dodgeCancelFrom - 2 * DT)).toEqual({ mode: 'dodge', jumps: 0 });
    expect(jumpAt(MOVE.dodgeCancelFrom - DT)).toEqual({ mode: 'air', jumps: 1 });
  });

  it('dodge with no direction is a back-step', () => {
    const r = rig(MEADOW);
    r.step({ pressed: ['dodge'] });
    r.run(3);
    expect(r.p.vel.z).toBeLessThan(-5);
  });

  it('air dash: once per airtime, gravity off, i-frames, exits at 60 % speed', () => {
    const r = rig(MEADOW);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(8, { down: ['jump'] });
    r.step({ down: ['jump', 'forward'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('airDash');
    const y = r.p.pos.y;
    r.run(4, { down: ['forward'] });
    expect(r.p.pos.y).toBeCloseTo(y, 5);
    expect(r.p.motor.dodgeInvulnerable).toBe(true);
    expect(r.p.vel.z).toBeCloseTo(MOVE.airDashSpeed, 3);
    r.until(() => r.p.motor.mode !== 'airDash', {});
    expect(r.p.vel.z).toBeCloseTo(MOVE.airDashSpeed * MOVE.airDashExitMul, 0);
    // a double jump to stay airborne, then wait out the cooldown and try again: no second dash
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(Math.ceil(MOVE.dodgeCooldown / DT), { down: ['jump'] });
    expect(r.p.motor.grounded).toBe(false);
    r.step({ down: ['forward'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('air');
    expect(r.events('dodge').filter((e) => e.air)).toHaveLength(1);
    // landing restores it
    r.until(() => r.p.motor.grounded, {});
    r.run(31);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(5, { down: ['jump'] });
    r.step({ down: ['forward'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('airDash');
  });
});

describe('sneak + slide', () => {
  it('sneak: slow, crouched, silent, and only while really sneaking on the ground', () => {
    const r = rig(MEADOW);
    r.run(40, { down: ['forward', 'sneak'] });
    expect(r.p.vel.z).toBeCloseTo(MOVE.sneakSpeed, 2);
    expect(r.p.motor.height).toBeCloseTo(1.05);
    expect(r.p.stealth()).toMatchObject({ sneaking: true, noiseRadius: 0 });
    expect(r.p.view().anim).toBe('sneak');
    r.step({ down: ['forward', 'sneak', 'jump'], pressed: ['jump'] });
    r.run(3, { down: ['forward', 'sneak'] });
    expect(r.p.stealth().sneaking).toBe(false); // airborne is never sneaking
  });

  it('C pressed while running slides (speed boost) and Space out of the slide is a long jump keeping speed', () => {
    const r = rig(MEADOW);
    r.run(40, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('slide');
    expect(r.p.vel.z).toBeGreaterThan(MOVE.sprintSpeed + 1);
    expect(r.p.motor.height).toBeCloseTo(1.05);
    r.run(10, { down: ['forward'] });
    const vz = r.p.vel.z;
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.p.motor.mode).toBe('air');
    expect(r.p.vel.y).toBeGreaterThan(MOVE.slideJumpSpeed - 1);
    expect(r.p.vel.z).toBeGreaterThan(vz - 0.5);
  });
});

describe('physics robustness', () => {
  it('does not tunnel at 38 m/s through the 0.5 m log bridge or the plateau', () => {
    const r = rig({ x: -1, y: 30, z: 50 }, { settle: 0 });
    r.p.vel.y = -MOVE.maxFallSpeed;
    r.until(() => r.p.motor.grounded, {}, 200);
    expect(r.p.pos.y).toBeCloseTo(0.3, 1);
    const r2 = rig({ x: 0, y: 60, z: 95 }, { settle: 0 });
    r2.p.vel.y = -MOVE.maxFallSpeed;
    r2.until(() => r2.p.motor.grounded, {}, 300);
    expect(r2.p.pos.y).toBeCloseTo(12, 1);
  });

  it('walks up the hill east of the spawn without sinking', () => {
    const r = rig({ x: 10, y: 0, z: 20 }, { yaw: Math.PI / 2 });
    r.run(150, { down: ['forward'], yaw: Math.PI / 2 }); // toward the summit (35, 20)
    const ph = r.sim.physics;
    expect(r.p.pos.x).toBeGreaterThan(30);
    expect(r.p.pos.y).toBeGreaterThan(ph.terrainHeight(r.p.pos.x, r.p.pos.z) - 0.02);
    expect(r.p.pos.y).toBeGreaterThan(4);
    void inp;
  });
});

// Movement v2.3 "sprint feel" (user feedback): sprint only while X / Shift is HELD (no latch), firm release brake,
// carved turns at speed, prompt response; sneak-toggle sanity; the view's 'sprint' anim.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { terrainFromFn } from '../../core/terrain';
import { MOVE } from '../shared/tuning';
import { LOCAL } from './motor';
import { rig, type InputSpec, type Rig } from './testkit';

const DT = FIXED_DT;
const flat = (l: Level) => {
  l.terrain = terrainFromFn(-120, -120, 4, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const field = (yaw = 0) => rig({ x: 0, y: 0, z: -80 }, { yaw, level: flat });
const SPRINT_X: InputSpec = { down: ['forward', 'sprint'] };
/** Sprint (X) until at full sprint speed. */
function atSprint(r: Rig, yaw = 0) {
  r.until(() => r.p.body.speedXZ() >= MOVE.sprintSpeed - 1e-6, { ...SPRINT_X, yaw }, 120);
  expect(r.p.body.speedXZ()).toBeCloseTo(MOVE.sprintSpeed, 3);
}
const steps = (s: number) => Math.round(s / DT);
/** Shift held for `i + 1` steps (the input layer's held timer), with W. */
const shift = (i: number, extra: InputSpec = {}): InputSpec => ({ down: ['forward', 'dodge'], held: { dodge: (i + 1) * DT }, ...(i === 0 ? { pressed: ['dodge'] } : {}), ...extra });

describe('1: sprint lasts only while held', () => {
  it('X released: back to ≤ run speed within 0.15 s (firm, smooth — not an instant clamp)', () => {
    const r = field();
    atSprint(r);
    r.step({ down: ['forward'] });
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.runSpeed + 0.2); // not clamped at once
    const n = r.until(() => r.p.body.speedXZ() <= MOVE.runSpeed + 1e-3, { down: ['forward'] }, 60);
    expect((n + 2) * DT).toBeLessThanOrEqual(0.15 + 1e-9);
  });
  it('Shift-held sprint released: the same', () => {
    const r = field();
    r.step(shift(0));
    r.until(() => r.p.motor.sprinting && r.p.body.speedXZ() >= MOVE.sprintSpeed - 1e-6, (i) => shift(i + 1), 120);
    expect(r.p.motor.sprinting).toBe(true);
    const n = r.until(() => r.p.body.speedXZ() <= MOVE.runSpeed + 1e-3, { down: ['forward'] }, 60);
    expect((n + 1) * DT).toBeLessThanOrEqual(0.15 + 1e-9);
  });
  it('the stick alone never keeps a sprint alive (no latch)', () => {
    const r = field();
    atSprint(r);
    r.run(steps(0.5), { down: ['forward'] });
    expect(r.p.motor.sprinting).toBe(false);
    expect(r.p.body.speedXZ()).toBeCloseTo(MOVE.runSpeed, 3);
  });
  it('a Shift TAP (< 0.2 s) is a dodge and never a sprint', () => {
    const r = field();
    r.run(30, { down: ['forward'] });
    for (let i = 0; i < steps(0.15); i++) r.step(shift(i)); // held < sprintHold
    let sprinted = false;
    for (let i = 0; i < 90; i++) {
      r.step({ down: ['forward'] });
      if (r.p.motor.sprinting) sprinted = true;
    }
    expect(r.events('dodge')).toHaveLength(1);
    expect(sprinted).toBe(false);
  });
  it('a Shift HOLD is a dodge, then a sprint; the roll’s distance and i-frames equal a tap’s', () => {
    const roll = (hold: boolean) => {
      const r = field();
      r.run(30, { down: ['forward'] });
      const z0 = r.p.pos.z;
      let k = 0;
      r.step(shift(k++));
      let iframes = r.p.motor.dodgeInvulnerable ? 1 : 0;
      while (r.p.motor.mode === 'dodge') {
        r.step(hold ? shift(k++) : { down: ['forward'] });
        if (r.p.motor.dodgeInvulnerable) iframes++;
      }
      const dist = r.p.pos.z - z0;
      for (let i = 0; i < 30; i++) r.step(hold ? shift(k++) : { down: ['forward'] });
      return { dist, iframes, sprinting: r.p.motor.sprinting };
    };
    const tap = roll(false);
    const hold = roll(true);
    expect(hold.iframes).toBe(tap.iframes);
    expect(hold.dist).toBeCloseTo(tap.dist, 6);
    expect(tap.sprinting).toBe(false);
    expect(hold.sprinting).toBe(true);
  });
  it('an X hold is a sprint with no roll', () => {
    const r = field();
    atSprint(r);
    expect(r.events('dodge')).toHaveLength(0);
    expect(r.p.motor.sprinting).toBe(true);
  });
  it('releasing in mid-air keeps the air momentum; the landing bleeds it to run by the normal overspeed rule', () => {
    const r = field();
    atSprint(r);
    r.step({ ...SPRINT_X, down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
    r.run(5, { down: ['forward', 'jump'] }); // released X in the air
    expect(r.p.body.speedXZ()).toBeCloseTo(MOVE.sprintSpeed, 3);
    r.until(() => r.p.motor.grounded, { down: ['forward'] }, 120);
    const landed = r.p.body.speedXZ();
    expect(landed).toBeGreaterThan(MOVE.runSpeed + 2);
    r.step({ down: ['forward'] });
    expect(landed - r.p.body.speedXZ()).toBeLessThanOrEqual(MOVE.overspeedDecel * DT + 1e-6); // normal bleed, not the release brake
  });
  it('jumping with the key held keeps sprint speed in the air and on landing', () => {
    const r = field();
    atSprint(r);
    r.step({ down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.motor.grounded, { down: ['forward', 'sprint', 'jump'] }, 120);
    r.run(5, SPRINT_X);
    expect(r.p.body.speedXZ()).toBeCloseTo(MOVE.sprintSpeed, 3);
  });
});

describe('2: carving at sprint speed', () => {
  /** At sprint heading +Z, then hold the stick `deg` to the right (camera fixed). */
  const carve = (deg: number, n = steps(0.6)) => {
    const r = field();
    atSprint(r);
    const a = (deg * Math.PI) / 180;
    let minSpeed = Infinity;
    let settled = -1;
    for (let i = 0; i < n; i++) {
      r.step({ down: ['sprint'], move: { x: Math.sin(a), y: Math.cos(a) } });
      minSpeed = Math.min(minSpeed, r.p.body.speedXZ());
      const vy = Math.atan2(r.p.vel.x, r.p.vel.z);
      const wish = Math.atan2(-Math.sin(a), Math.cos(a)); // camera yaw 0: stick +x = right = −X
      const err = Math.abs(Math.atan2(Math.sin(vy - wish), Math.cos(vy - wish)));
      if (settled < 0 && err < (5 * Math.PI) / 180) settled = i;
    }
    return { r, minSpeed, settled };
  };
  it('a 90° turn at sprint completes in < 0.25 s without dropping below run speed', () => {
    const { minSpeed, settled } = carve(90);
    expect(settled).toBeGreaterThanOrEqual(0);
    expect((settled + 1) * DT).toBeLessThan(0.25);
    expect(minSpeed).toBeGreaterThanOrEqual(MOVE.runSpeed);
  });
  for (const deg of [60, 120])
    it(`a ${deg}° carve keeps ≥ 95 % of sprint speed and settles within 5° in ≈ 0.2 s`, () => {
      const { minSpeed, settled } = carve(deg);
      expect(minSpeed).toBeGreaterThanOrEqual(0.95 * MOVE.sprintSpeed);
      expect((settled + 1) * DT).toBeLessThanOrEqual(0.2);
    });
  it('a 150° reversal skids (brake + turn), not a carve', () => {
    const r = field();
    atSprint(r);
    const a = (150 * Math.PI) / 180;
    let skid = false;
    for (let i = 0; i < 20; i++) {
      r.step({ down: ['sprint'], move: { x: Math.sin(a), y: Math.cos(a) } });
      if (r.p.view().anim === 'skid') skid = true;
    }
    expect(skid).toBe(true);
  });
  it('an S-curve slalom (± 45° every 0.3 s) holds ≥ 11 m/s on average', () => {
    const r = field();
    atSprint(r);
    let sum = 0;
    const n = steps(3);
    for (let i = 0; i < n; i++) {
      const side = Math.floor(i / steps(0.3)) % 2 === 0 ? 1 : -1;
      const a = (side * 45 * Math.PI) / 180;
      r.step({ down: ['sprint'], move: { x: Math.sin(a), y: Math.cos(a) } });
      sum += r.p.body.speedXZ();
    }
    expect(sum / n).toBeGreaterThanOrEqual(11);
  });
});

describe('3: response', () => {
  it(`run → sprint speed within 0.25 s after sprint engages (sprintAccel ${LOCAL.sprintAccel} m/s²)`, () => {
    const r = field();
    r.until(() => r.p.body.speedXZ() >= MOVE.runSpeed - 1e-6, { down: ['forward'] }, 60);
    const n = r.until(() => r.p.body.speedXZ() >= MOVE.sprintSpeed - 1e-6, SPRINT_X, 60);
    expect((n + 1) * DT).toBeLessThanOrEqual(0.25 + 1e-9);
  });
  it('stand → sprint speed within 0.45 s', () => {
    const r = field();
    const n = r.until(() => r.p.body.speedXZ() >= MOVE.sprintSpeed - 1e-6, SPRINT_X, 60);
    expect((n + 1) * DT).toBeLessThanOrEqual(0.45 + 1e-9);
  });
  it('stick released at sprint: stops within 0.3 s and 2 m', () => {
    const r = field();
    atSprint(r);
    const z0 = r.p.pos.z;
    const n = r.until(() => r.p.body.speedXZ() < 0.05, {}, 60);
    expect((n + 1) * DT).toBeLessThanOrEqual(0.3);
    expect(r.p.pos.z - z0).toBeLessThanOrEqual(2);
  });
  it('a stick drop to walk magnitude slows promptly (to walk speed within 0.15 s)', () => {
    const r = field();
    r.until(() => r.p.body.speedXZ() >= MOVE.runSpeed - 1e-6, { down: ['forward'] }, 60);
    const n = r.until(() => r.p.body.speedXZ() <= MOVE.walkSpeed * 0.4 / 0.4 + 0.05, { move: { x: 0, y: 0.4 } }, 60);
    expect((n + 1) * DT).toBeLessThanOrEqual(0.15);
  });
});

describe('5: sneak toggle sanity (down.sneak stays true after one press)', () => {
  it('a slide started by the toggle press ends in a sneak at sneak speed while the toggle stays on', () => {
    const r = field();
    r.until(() => r.p.body.speedXZ() >= MOVE.runSpeed - 1e-6, { down: ['forward'] }, 60);
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('slide');
    r.until(() => r.p.motor.mode !== 'slide', { down: ['forward', 'sneak'] }, 120);
    r.run(30, { down: ['forward', 'sneak'] });
    expect(r.p.stealth().sneaking).toBe(true);
    expect(r.p.body.speedXZ()).toBeCloseTo(MOVE.sneakSpeed, 2);
  });
  it('a held sprint key beats the toggled sneak (sprint), and a dodge press rolls out of the sneak', () => {
    const r = field();
    r.run(30, { down: ['forward', 'sneak'] });
    expect(r.p.stealth().sneaking).toBe(true);
    r.until(() => r.p.body.speedXZ() >= MOVE.sprintSpeed - 1e-6, { down: ['forward', 'sneak', 'sprint'] }, 120);
    expect(r.p.motor.sprinting).toBe(true);
    expect(r.p.stealth().sneaking).toBe(false);
    const r2 = field();
    r2.run(30, { down: ['forward', 'sneak'] });
    r2.step({ down: ['forward', 'sneak', 'dodge'], pressed: ['dodge'] });
    expect(r2.p.motor.mode).toBe('dodge');
  });
});

describe('6: the view', () => {
  it("anim is 'sprint' exactly while sprinting on the ground above run speed; vel is the real velocity", () => {
    const r = field();
    for (let i = 0; i < 90; i++) {
      r.step(i < 60 ? SPRINT_X : { down: ['forward'] });
      const v = r.p.view();
      const m = r.p.body;
      expect(v.anim === 'sprint').toBe(m.sprinting && m.grounded && m.speedXZ() > MOVE.runSpeed);
      expect(v.vel.x).toBeCloseTo(m.vel.x, 9);
      expect(v.vel.z).toBeCloseTo(m.vel.z, 9);
    }
  });
});

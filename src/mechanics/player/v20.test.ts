// CHARGE STEP (user: "once charged for an attack you should just step slower while holding the pose"): combat sends,
// for the whole charge, { moveScale 1, maxSpeed COMBAT.chargeMoveSpeed, allowParkour false, faceYaw }. The motor makes
// that a crisp STEP: at the cap within 0.08 s of input, ≤ 0.05 m/s within 0.08 s of release, any direction at the cap
// with the body held on faceYaw, sprint keys ignored, no downhill creep on ± 20° slopes.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { terrainFromFn } from '../../core/terrain';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { COMBAT } from '../shared/tuning';
import { rig, type InputSpec } from './testkit';

const DT = FIXED_DT;
const CAP = COMBAT.chargeMoveSpeed;
const FACE = 0.4;
const slopeLevel = (deg: number) => (l: Level) => {
  const g = Math.tan((deg * Math.PI) / 180);
  l.terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (_x, z) => z * g);
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** A stand-in combat module holding a charge: the step directive every step. */
const charging = (): PlayerCombatModule => ({
  update: (): MotorDirective => ({ ...FREE, moveScale: 1, maxSpeed: CAP, allowParkour: false, faceYaw: FACE, anim: { anim: 'chargeWindup', time: 0, progress: 0.5, charge: 1 } }),
  interrupt: () => {},
  hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 1, prompt: null, lockOn: null }),
});
const DIRS: [string, { x: number; y: number }][] = [
  ['forward', { x: 0, y: 1 }],
  ['back', { x: 0, y: -1 }],
  ['left', { x: -1, y: 0 }],
  ['right', { x: 1, y: 0 }],
  ['forward-left', { x: -Math.SQRT1_2, y: Math.SQRT1_2 }],
  ['forward-right', { x: Math.SQRT1_2, y: Math.SQRT1_2 }],
  ['back-left', { x: -Math.SQRT1_2, y: -Math.SQRT1_2 }],
  ['back-right', { x: Math.SQRT1_2, y: -Math.SQRT1_2 }],
];

describe('charge step: a crisp slow step while holding the pose', () => {
  for (const deg of [0, 20, -20])
    it(`timing on ${deg === 0 ? 'flat ground' : `a ${Math.abs(deg)}° slope (${deg > 0 ? 'uphill' : 'downhill'})`}: the cap within 0.08 s, ≤ 0.05 m/s within 0.08 s of release, no creep at rest`, () => {
        const r = rig({ x: 0, y: 2, z: 0 }, { combat: charging(), level: slopeLevel(deg) });
        r.run(20, {});
        let reached = -1;
        for (let i = 0; i < 30; i++) {
          r.step({ move: { x: 0, y: 1 } });
          if (reached < 0 && Math.abs(r.p.body.speedXZ() - CAP) < 0.05) reached = i + 1;
        }
        expect(reached).toBeGreaterThan(0);
        expect(reached * DT).toBeLessThanOrEqual(0.08 + 1e-9);
        let stopped = -1;
        for (let i = 0; i < 30; i++) {
          r.step({});
          if (stopped < 0 && r.p.body.speedXZ() <= 0.05) stopped = i + 1;
        }
        expect(stopped).toBeGreaterThan(0);
        expect(stopped * DT).toBeLessThanOrEqual(0.08 + 1e-9);
        const at = { ...r.p.pos };
        r.run(120, {});
        expect(Math.hypot(r.p.pos.x - at.x, r.p.pos.z - at.z)).toBeLessThan(0.01); // (no downhill creep)
      });
  it(`eight stick directions: ${CAP} ± 0.1 m/s in that direction (velocity components checked), the body held on faceYaw (back-steps and strafes do not turn it)`, () => {
    for (const [name, move] of DIRS) {
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: charging(), level: slopeLevel(0) });
      r.run(30, {});
      r.run(40, { move });
      const sp = r.p.body.speedXZ();
      expect(sp, name).toBeGreaterThan(CAP - 0.1);
      expect(sp, name).toBeLessThan(CAP + 0.1);
      expect(Math.abs(r.p.yaw - FACE), name).toBeLessThan(0.02);
      // the same stick without the charge directive gives the camera-relative wish direction: the step follows it
      const free = rig({ x: 0, y: 0, z: 0 }, { level: slopeLevel(0) });
      free.run(30, {});
      free.run(10, { move });
      const fs = free.p.body.speedXZ();
      expect(r.p.vel.x, `${name} vx`).toBeCloseTo((free.p.vel.x / fs) * sp, 1);
      expect(r.p.vel.z, `${name} vz`).toBeCloseTo((free.p.vel.z / fs) * sp, 1);
    }
  });
  it('sprint held (X or Shift held) does nothing under the step: still the cap, not sprinting', () => {
    for (const spec of [{ down: ['sprint'] }, { down: ['dodge'], held: { dodge: 1 } }] as InputSpec[]) {
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: charging(), level: slopeLevel(0) });
      r.run(30, {});
      r.run(60, { ...spec, move: { x: 0, y: 1 } });
      expect(r.p.body.speedXZ()).toBeLessThan(CAP + 0.1);
      expect(r.p.motor.sprinting).toBe(false);
    }
  });
  it('a 5 s hold: steady at the cap, the view keeps combat\u2019s anim, vel is the real velocity', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: charging(), level: slopeLevel(0) });
    r.run(30, {});
    let prev = { ...r.p.pos };
    for (let i = 0; i < 300; i++) {
      r.step({ move: { x: 1, y: 0 } });
      if (i > 10) {
        expect(r.p.body.speedXZ()).toBeCloseTo(CAP, 2);
        const v = r.p.view();
        expect(v.anim).toBe('chargeWindup');
        expect(Math.hypot(v.vel.x - (r.p.pos.x - prev.x) / DT, v.vel.z - (r.p.pos.z - prev.z) / DT)).toBeLessThan(0.05);
      }
      prev = { ...r.p.pos };
    }
  });
});

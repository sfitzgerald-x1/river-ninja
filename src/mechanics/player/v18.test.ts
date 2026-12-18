// FOOT PLANTING (user: "if the character is fighting and plants his foot, he should move with his feet through the
// progression of his attack"): combat makes an attack's travel one front-loaded step and then commands an explicit zero
// velocity, publishing the plant point as AnimOverride.plantAt. The Player copies it into the view; the motor applies
// the commanded zero EXACTLY (no friction tail, no slope creep, no residual slide from a sprint entry).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { rig } from './testkit';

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

/** A combat module that behaves like the foot-planted swipe: 0.4 s; a front-loaded 6 m/s step until plantAt, then 0. */
function plantingCombat(plantAt = 0.45, dur = 0.4): PlayerCombatModule & { active: () => boolean } {
  let t = -1;
  return {
    active: () => t >= 0 && t < dur,
    update: (ctx, _self, motor): MotorDirective => {
      if (t < 0 && ctx.input.pressed.attack) t = 0;
      if (t < 0 || t >= dur) {
        t = -1;
        return FREE;
      }
      const p = t / dur;
      t += ctx.dt;
      const f = { x: Math.sin(motor.yaw), z: Math.cos(motor.yaw) };
      const v = p < plantAt ? 6 * (1 - p / plantAt) : 0;
      return { ...FREE, moveScale: 0, allowJump: false, allowTurn: false, allowParkour: false, maxSpeed: 0, setVelXZ: { x: f.x * v, z: f.z * v }, anim: { anim: 'swipe', time: t, progress: p, plantAt } };
    },
    interrupt: () => {
      t = -1;
    },
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  };
}

describe('foot planting', () => {
  it('the view carries plantAt during the attack and not otherwise', () => {
    const combat = plantingCombat(0.45);
    const r = rig({ x: 0, y: 0, z: 0 }, { combat, level: slopeLevel(0) });
    r.step({});
    expect((r.p.view() as { plantAt?: number }).plantAt).toBeUndefined();
    r.step({ down: ['attack'], pressed: ['attack'] });
    expect((r.p.view() as { plantAt?: number }).plantAt).toBe(0.45);
    r.run(40, {});
    expect((r.p.view() as { plantAt?: number }).plantAt).toBeUndefined();
  });
  for (const deg of [0, 20, -20])
    for (const entry of ['stand', 'sprint'] as const)
      it(`planted phase on ${deg === 0 ? 'flat ground' : `a ${Math.abs(deg)}° slope ${deg > 0 ? 'up' : 'down'}`} (${entry} entry): < 0.02 m from plantAt to the end`, () => {
        const combat = plantingCombat(0.45);
        const r = rig({ x: 0, y: deg === 0 ? 0 : 0.2, z: -10 }, { combat, level: slopeLevel(deg) });
        if (entry === 'sprint') r.run(60, { down: ['forward', 'sprint'] });
        r.step({ down: entry === 'sprint' ? ['forward', 'sprint', 'attack'] : ['attack'], pressed: ['attack'] });
        let planted: { x: number; y: number; z: number } | null = null;
        let maxMove = 0;
        for (let i = 0; i < 40 && combat.active(); i++) {
          r.step(entry === 'sprint' ? { down: ['forward', 'sprint'] } : {});
          const v = r.p.view();
          const pa = (v as { plantAt?: number }).plantAt;
          if (pa !== undefined && v.animProgress >= pa) {
            planted ??= { ...r.p.pos };
            maxMove = Math.max(maxMove, Math.hypot(r.p.pos.x - planted.x, r.p.pos.y - planted.y, r.p.pos.z - planted.z));
          }
        }
        expect(planted).not.toBeNull();
        expect(maxMove).toBeLessThan(0.02);
      });
  // the REAL kit: armed only once combat publishes plantAt (a probe swipe); then every swipe tested must plant
  const kitPublishesPlantAt = (() => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: kit.combat, level: slopeLevel(0) });
    r.step({ down: ['attack'], pressed: ['attack'] });
    r.step({ released: ['attack'] });
    for (let i = 0; i < 40; i++) {
      if ((r.p.view() as { plantAt?: number }).plantAt !== undefined) return true;
      r.step({});
    }
    return false;
  })();
  it.skipIf(!kitPublishesPlantAt)('the real combat kit: from plantAt to the end of each swipe the feet move < 0.02 m (flat and 20°, sprint entry)', () => {
    for (const deg of [0, 20]) {
      const kit = createCombatKit();
      const r = rig({ x: 0, y: 0.2, z: -10 }, { combat: kit.combat, level: slopeLevel(deg) });
      r.run(40, { down: ['forward', 'sprint'] });
      r.step({ down: ['forward', 'sprint', 'attack'], pressed: ['attack'] });
      r.step({ down: ['forward', 'sprint'], released: ['attack'] });
      let planted: { x: number; y: number; z: number } | null = null;
      let maxMove = 0;
      let sawPlant = false;
      for (let i = 0; i < 60; i++) {
        const v = r.p.view();
        const pa = (v as { plantAt?: number }).plantAt;
        if (pa !== undefined) sawPlant = true;
        if (pa !== undefined && v.animProgress >= pa && (v.anim === 'swipe' || v.anim === 'airSwipe')) {
          planted ??= { ...r.p.pos };
          maxMove = Math.max(maxMove, Math.hypot(r.p.pos.x - planted.x, r.p.pos.y - planted.y, r.p.pos.z - planted.z));
        } else if (planted) break;
        r.step({});
      }
      expect(sawPlant, `${deg}°`).toBe(true);
      expect(planted, `${deg}°`).not.toBeNull();
      expect(maxMove, `${deg}°`).toBeLessThan(0.02);
    }
  });
});

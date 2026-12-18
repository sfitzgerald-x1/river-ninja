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

describe('attackPhase (M-SEAM b)', () => {
  it('the view carries combat\'s attackPhase during an attack and not otherwise', () => {
    let t = -1;
    const combat: PlayerCombatModule = {
      update: (ctx): MotorDirective => {
        if (t < 0 && ctx.input.pressed.attack) t = 0;
        if (t < 0 || t >= 0.3) {
          t = -1;
          return FREE;
        }
        const phase = t < 0.1 ? 'startup' : t < 0.2 ? 'active' : 'recovery';
        t += ctx.dt;
        return { ...FREE, moveScale: 0, anim: { anim: 'swipe', time: t, progress: t / 0.3, attackPhase: phase } as never };
      },
      interrupt: () => {
        t = -1;
      },
      hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { combat, level: slopeLevel(0) });
    r.step({});
    expect(r.p.view().attackPhase).toBeUndefined();
    r.step({ down: ['attack'], pressed: ['attack'] });
    const seen: string[] = [];
    for (let i = 0; i < 24; i++) {
      const ph = r.p.view().attackPhase;
      if (ph && seen.at(-1) !== ph) seen.push(ph);
      r.step({});
    }
    expect(seen).toEqual(['startup', 'active', 'recovery']);
    expect(r.p.view().attackPhase).toBeUndefined();
  });
});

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
  /** Every planted span (from animProgress ≥ plantAt to the end of that attack anim / combo step) and its foot travel. */
  const ATTACKS = new Set(['swipe', 'airSwipe', 'sprintAttack']);
  const spans = (r: ReturnType<typeof rig>, steps: number, press: (i: number) => boolean) => {
    const out: { key: string; move: number }[] = [];
    let cur: { key: string; at: { x: number; y: number; z: number }; move: number } | null = null;
    let sawPlant = false;
    for (let i = 0; i < steps; i++) {
      const p = press(i);
      r.step(p ? { down: ['attack'], pressed: ['attack'] } : { released: ['attack'] });
      const v = r.p.view();
      const pa = (v as { plantAt?: number }).plantAt;
      if (pa !== undefined) sawPlant = true;
      const key = `${v.anim}#${v.comboIndex}`;
      if (pa !== undefined && ATTACKS.has(v.anim) && v.animProgress >= pa) {
        if (!cur || cur.key !== key) {
          if (cur) out.push({ key: cur.key, move: cur.move });
          cur = { key, at: { ...r.p.pos }, move: 0 };
        }
        cur.move = Math.max(cur.move, Math.hypot(r.p.pos.x - cur.at.x, r.p.pos.y - cur.at.y, r.p.pos.z - cur.at.z));
      } else if (cur) {
        out.push({ key: cur.key, move: cur.move });
        cur = null;
      }
    }
    if (cur) out.push({ key: cur.key, move: cur.move });
    return { out, sawPlant };
  };
  it.skipIf(!kitPublishesPlantAt)('the real combat kit, SPRINT entry: the sprint attack (or a swipe) is planted from plantAt to its end — the feet move < 0.02 m (flat and 20°)', () => {
    for (const deg of [0, 20]) {
      const kit = createCombatKit();
      const r = rig({ x: 0, y: 0.2, z: -10 }, { combat: kit.combat, level: slopeLevel(deg) });
      r.run(40, { down: ['forward', 'sprint'] });
      r.step({ down: ['forward', 'sprint', 'attack'], pressed: ['attack'] });
      const { out, sawPlant } = spans(r, 80, () => false);
      console.info(`sprint entry, ${deg}°: planted spans ${out.map((s) => `${s.key} ${s.move.toFixed(4)} m`).join(' · ')}`);
      expect(sawPlant, `${deg}°`).toBe(true);
      expect(out.length, `${deg}°`).toBeGreaterThan(0);
      for (const s of out) expect(s.move, `${deg}° ${s.key}`).toBeLessThan(0.02);
    }
  });
  it.skipIf(!kitPublishesPlantAt)('the real combat kit, WALK entry: each plain swipe of a three-press combo is planted (feet move < 0.02 m, flat and 20°)', () => {
    for (const deg of [0, 20]) {
      const kit = createCombatKit();
      const r = rig({ x: 0, y: 0.2, z: -10 }, { combat: kit.combat, level: slopeLevel(deg) });
      r.run(40, { down: ['forward', 'sprint'] });
      r.run(21, { move: { x: 0, y: 0.4 } }); // (sprint released: walk 0.35 s)
      const { out, sawPlant } = spans(r, 120, (i) => i === 0 || i === 14 || i === 28);
      console.info(`walk entry, ${deg}°: planted spans ${out.map((s) => `${s.key} ${s.move.toFixed(4)} m`).join(' · ')}`);
      expect(sawPlant, `${deg}°`).toBe(true);
      expect(out.filter((s) => s.key.startsWith('swipe')).length, `${deg}°: swipes`).toBeGreaterThanOrEqual(2);
      for (const s of out) expect(s.move, `${deg}° ${s.key}`).toBeLessThan(0.02);
    }
  });
});

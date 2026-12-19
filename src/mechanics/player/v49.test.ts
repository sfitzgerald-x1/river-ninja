// v5.1 (user: "unlimited phase forward … even mid air" · "lets limit to two phases in the air for each jump"): the
// motor rate-limits the free Phase step itself — ABILITY.phase.stepLockout between two applied steps; at most
// ABILITY.phase.airSteps per AIRBORNE period, refilled exactly where the air dash is; an air step keeps the vertical
// speed (never height, never a cancelled fall, never a refreshed double jump / air dash); no standable ground is needed
// under an end in the air (safeDrop ∞).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
/** A stand-in combat module: `step(true)` asks for a forward Phase step on every update. */
function seam() {
  let on = false;
  const m: PlayerCombatModule & { step(v: boolean): void } = {
    step: (v) => void (on = v),
    update: (): MotorDirective => ({ ...FREE, ...(on ? { phaseStep: { x: 0, z: 1 } } : {}) }) as MotorDirective,
    interrupt: () => {},
    hud: HUD,
  };
  return m;
}
type M = { snapResult?: string; phaseBlock?: string; phaseLockT: number; airPhaseLeft: number; airJumpAvailable: boolean; airDashAvailable: boolean; grounded: boolean };
const motor = (r: Rig) => r.p.body as unknown as M;
const view = (r: Rig) => r.p.view() as unknown as { phaseLock?: number; airPhaseLeft?: number };
/** (the shared keys, with the motor's defaults until they are on main) */
const STEP_LOCKOUT = (ABILITY.phase as { stepLockout?: number }).stepLockout ?? 0.5;
const AIR_STEPS = (ABILITY.phase as { airSteps?: number }).airSteps ?? 2;
const LOCK = Math.round(STEP_LOCKOUT * 60);
const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' });

describe('v5.1: ground steps are free, at the lockout', () => {
  it('20 steps in a row on flat ground: applied exactly every stepLockout (30 ticks), ≈ 12 m/s', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: -40 }, { yaw: 0, combat: c, level: flatLevel([]) });
    c.step(true);
    const applied: number[] = [];
    const z0 = r.p.pos.z;
    for (let t = 0; t < 20 * LOCK - 1; t++) {
      r.step({ yaw: 0 });
      if (motor(r).snapResult === 'applied') applied.push(t);
      else expect(motor(r).phaseBlock).toBe('lockout');
    }
    expect(applied.length).toBe(20);
    for (let i = 1; i < applied.length; i++) expect(applied[i] - applied[i - 1]).toBe(LOCK);
    const speed = (r.p.pos.z - z0) / ((applied[19] - applied[0]) / 60 + 1 / 60);
    expect(speed).toBeGreaterThan(11);
    expect(speed).toBeLessThan(12.8);
  });
  it('CharacterView.phaseLock counts down from stepLockout to 0; ready again exactly then', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: -40 }, { yaw: 0, combat: c, level: flatLevel([]) });
    c.step(true);
    r.step({ yaw: 0 });
    c.step(false);
    expect(view(r).phaseLock).toBeCloseTo(STEP_LOCKOUT, 6);
    r.run(LOCK - 1, { yaw: 0 });
    expect(view(r).phaseLock).toBeCloseTo(1 / 60, 6);
    r.step({ yaw: 0 });
    expect(view(r).phaseLock).toBe(0);
  });
});

describe('v5.1: air steps — at most airSteps per airborne period, vertical motion untouched', () => {
  /** Off a 30 m deck edge (a long fall), stepping at every chance while airborne. */
  const fall = (steps: boolean) => {
    const c = seam();
    const r = rig({ x: 0, y: 30, z: -10 }, { yaw: 0, combat: c, level: flatLevel([P(1, -10, -1, -20, 10, 30, -9)]) });
    const rows: { y: number; vy: number; dj: boolean; dash: boolean; res?: string; why?: string; left?: number; t: number }[] = [];
    for (let t = 0; t < 120; t++) {
      c.step(steps && !r.p.body.grounded);
      r.step({ yaw: 0, down: ['forward'] });
      const m = motor(r);
      rows.push({ t, y: r.p.pos.y, vy: r.p.vel.y, dj: m.airJumpAvailable, dash: m.airDashAvailable, res: m.snapResult, why: m.phaseBlock, left: view(r).airPhaseLeft });
      if (m.grounded && t > 20) break;
    }
    return { r, rows };
  };
  it(`airSteps (${AIR_STEPS}) applied, the next refused 'airSteps' (free); the double jump / air dash and the fall untouched`, () => {
    const a = fall(true);
    const b = fall(false);
    const applied = a.rows.filter((x) => x.res === 'applied');
    expect(applied.length).toBe(AIR_STEPS);
    expect(applied[1].t - applied[0].t).toBe(LOCK);
    expect(a.rows.some((x) => x.why === 'airSteps')).toBe(true);
    // the vertical profile is exactly the no-step fall's, sample for sample, while airborne
    for (let i = 0; i < Math.min(a.rows.length, b.rows.length, 100); i++) {
      expect(a.rows[i].y).toBeCloseTo(b.rows[i].y, 9);
      expect(a.rows[i].vy).toBeCloseTo(b.rows[i].vy, 9);
      expect(a.rows[i].dj).toBe(b.rows[i].dj);
      expect(a.rows[i].dash).toBe(b.rows[i].dash);
    }
    // airPhaseLeft counts 2 → 1 → 0 while airborne
    expect(a.rows.map((x) => x.left).filter((x) => x !== undefined)).toContain(0);
    expect(a.rows.find((x) => x.res === 'applied')!.left).toBe(AIR_STEPS - 1);
  });
  it('a double jump adds none; landing on dry ground gives them back (the view: absent on the ground)', () => {
    const c = seam();
    // (a 30 m deck: a long airtime)
    const r = rig({ x: 0, y: 30, z: -9.5 }, { yaw: 0, combat: c, level: flatLevel([P(1, -10, -1, -20, 10, 30, -9)]) });
    r.step({ yaw: 0, down: ['jump', 'forward'], pressed: ['jump'] });
    c.step(true);
    r.run(LOCK + 2, { yaw: 0, down: ['jump'] });
    expect(motor(r).airPhaseLeft).toBe(AIR_STEPS - 2);
    c.step(false);
    r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] }); // the double jump
    expect(motor(r).airPhaseLeft).toBe(0);
    r.run(LOCK, { yaw: 0 }); // (past the lockout: only the air-step limit can refuse it now)
    c.step(true);
    r.step({ yaw: 0 });
    expect(motor(r).snapResult).toBe('blocked');
    expect(motor(r).phaseBlock).toBe('airSteps');
    c.step(false);
    r.until(() => r.p.body.grounded, { yaw: 0 }, 300);
    r.run(3, { yaw: 0 });
    expect(motor(r).airPhaseLeft).toBe(AIR_STEPS);
    expect(view(r).airPhaseLeft).toBeUndefined();
  });
  it('an air step needs no ground below (safeDrop ∞): from a deck edge out over a 30 m drop, the full distance', () => {
    const c = seam();
    const r = rig({ x: 0, y: 30, z: -9.5 }, { yaw: 0, combat: c, level: flatLevel([P(1, -10, -1, -20, 10, 30, -9)]) });
    r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] });
    const z0 = r.p.pos.z;
    c.step(true);
    r.step({ yaw: 0 });
    expect(motor(r).snapResult).toBe('applied');
    expect(r.p.pos.z - z0).toBeGreaterThan(ABILITY.phase.distance - 0.3);
  });
  it('an air step over a deepWater zone is allowed (he would be returned, unhurt); never INTO a kill volume', () => {
    for (const kind of ['deepWater', 'killVolume'] as const) {
      const c = seam();
      const lvl = (l: Level) => {
        flatLevel([P(1, -10, -1, -20, 10, 3, -9)])(l);
        l.zones = [{ id: 7, kind, box: box3(-10, -5, -9, 10, kind === 'killVolume' ? 6 : -0.5, 20) }];
      };
      const r = rig({ x: 0, y: 3, z: -9.5 }, { yaw: 0, combat: c, level: lvl });
      r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] });
      c.step(true);
      r.step({ yaw: 0 });
      if (kind === 'deepWater') expect(motor(r).snapResult).toBe('applied');
      else expect(r.sim.physics.inZone(r.p.bounds(), 'killVolume')).toBe(false);
    }
  });
});

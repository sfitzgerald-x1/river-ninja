// v4.3 (abilities review): the Player calls combat.afterMotor once per consulted step, right after the motor has
// answered (snapResult), BEFORE it reads anything it derives from combat for the step; and combat.tickClocks exactly
// once on every step where it does NOT call combat.update (hurt / knocked down, dead, spawn-in) — never with update.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { FREE, type MotorDirective, type MotorView, type PlayerCombatModule } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { createPlayer } from './index';
import { inp, rig } from './testkit';

const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
type Snap = 'applied' | 'blocked' | undefined;
/** A stub combat module recording every call in order; `next` is the directive for the next update. */
function stub(hooks = true) {
  const calls: { step: number; what: string; snap?: Snap; z?: number }[] = [];
  let step = 0;
  let next: Partial<MotorDirective> | null = null;
  let onAfter: ((d: MotorDirective, m: MotorView) => void) | null = null;
  let last: MotorDirective = FREE;
  const m: PlayerCombatModule & Record<string, unknown> = {
    update: (_ctx, _self, mv) => {
      calls.push({ step, what: 'update', z: mv.pos.z });
      last = { ...FREE, ...(next ?? {}) } as MotorDirective;
      next = null;
      return last;
    },
    interrupt: (r) => void calls.push({ step, what: `interrupt:${r}` }),
    hud: HUD,
  };
  if (hooks) {
    m.afterMotor = (_ctx: unknown, _self: unknown, mv: MotorView) => {
      calls.push({ step, what: 'afterMotor', snap: (mv as MotorView & { snapResult?: Snap }).snapResult, z: mv.pos.z });
      onAfter?.(last, mv);
    };
    m.tickClocks = () => void calls.push({ step, what: 'tickClocks' });
  }
  return {
    m,
    calls,
    tick: () => step++,
    once: (d: Partial<MotorDirective>) => void (next = d),
    after: (f: ((d: MotorDirective, m: MotorView) => void) | null) => void (onAfter = f),
  };
}
const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' }) as Solid;

describe('v4.3: afterMotor — after the motor has answered, before anything derived from combat is read', () => {
  it('called exactly once per consulted step, after update, with the POST-step view', () => {
    const s = stub();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: s.m, level: flatLevel([]) });
    s.calls.length = 0;
    for (let i = 0; i < 30; i++) {
      s.tick();
      r.step({ yaw: 0, down: ['forward'] });
      const mine = s.calls.filter((c) => c.step === i + 1);
      expect(mine.map((c) => c.what)).toEqual(['update', 'afterMotor']);
      expect(mine[1].z).toBeCloseTo(r.p.pos.z, 9); // (the view it gets is the motor after its step)
    }
  });
  it('snapResult: "applied" only with ≥ minDistance of real displacement; "blocked" into a wall (nothing moves); undefined on any step without a phaseStep / snapTo', () => {
    const s = stub();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: s.m, level: flatLevel([P(1, -4, -1, 0.9, 4, 4, 2)]) });
    const at = () => s.calls.filter((c) => c.what === 'afterMotor').at(-1)!;
    s.tick();
    const z0 = r.p.pos.z;
    s.once({ phaseStep: { x: 0, z: 1 } } as never);
    r.step({ yaw: 0 });
    expect(at().snap).toBe('blocked');
    expect(r.p.pos.z).toBeCloseTo(z0, 6);
    s.tick();
    r.step({ yaw: 0 });
    expect(at().snap).toBeUndefined();
    s.tick();
    s.once({ phaseStep: { x: 0, z: -1 } } as never);
    r.step({ yaw: 0 });
    expect(at().snap).toBe('applied');
    expect(z0 - r.p.pos.z).toBeGreaterThanOrEqual(ABILITY.phase.minDistance - 1e-9);
    s.tick();
    r.step({ yaw: 0 });
    expect(at().snap).toBeUndefined();
  });
  it('what combat commits IN afterMotor is what the Player publishes for that step (stealth, i-frames): only on "applied"', () => {
    for (const wall of [false, true]) {
      const s = stub();
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: s.m, level: flatLevel(wall ? [P(1, -4, -1, 0.9, 4, 4, 2)] : []) });
      // combat's Phase step: blink + i-frames committed only once the motor says 'applied'
      s.after((d, mv) => {
        if ((mv as MotorView & { snapResult?: Snap }).snapResult === 'applied') Object.assign(d, { vanish: true, invulnerable: true });
      });
      s.once({ phaseStep: { x: 0, z: 1 } } as never);
      r.step({ yaw: 0 });
      const st = r.p.stealth() as { untargetable?: boolean };
      expect(!!st.untargetable, `wall ${wall}`).toBe(!wall);
      const hit = r.p.receiveHit({ attackerId: 77, kind: 'enemySlash', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.p.pos }, heavy: false } as never, r.sim.context(inp({}), 1 / 60));
      expect(hit.applied, `wall ${wall}: a same-frame hit`).toBe(wall);
    }
  });
});

describe('v4.3: tickClocks — exactly once on every step without combat.update, never with it', () => {
  const check = (calls: { step: number; what: string }[], steps: number[]) => {
    for (const i of steps) {
      const w = calls.filter((c) => c.step === i).map((c) => c.what);
      const u = w.filter((x) => x === 'update').length;
      const t = w.filter((x) => x === 'tickClocks').length;
      expect(u + t, `step ${i}: ${w.join(',')}`).toBe(1);
    }
  };
  it('hurt / knocked down: tickClocks on each hurt step, update on the others', () => {
    const s = stub();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: s.m, level: flatLevel([]) });
    s.tick();
    r.p.receiveHit({ attackerId: 77, kind: 'enemySlash', damage: 1, knockback: { x: 0, y: 2, z: -9 }, pos: { x: 0, y: 1, z: 1 }, heavy: true } as never, r.sim.context(inp({}), 1 / 60));
    const steps: number[] = [];
    let hurt = 0;
    for (let i = 0; i < 90; i++) {
      s.tick();
      const k = s.calls.length;
      r.step({});
      steps.push(i + 2);
      if (s.calls.slice(k).some((c) => c.what === 'tickClocks')) hurt++;
    }
    expect(hurt).toBeGreaterThan(5);
    check(s.calls, steps);
    expect(s.calls.filter((c) => c.what === 'afterMotor' && s.calls.some((d) => d.step === c.step && d.what === 'tickClocks'))).toHaveLength(0);
  });
  it('dead (autoRespawn off): tickClocks on every dead step', () => {
    const s = stub();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: s.m, level: flatLevel([]) });
    s.tick();
    r.p.receiveHit({ attackerId: 77, kind: 'enemySlash', damage: 99, knockback: { x: 0, y: 0, z: 0 }, pos: { x: 0, y: 1, z: 1 }, heavy: true } as never, r.sim.context(inp({}), 1 / 60));
    expect(r.p.alive()).toBe(false);
    const steps: number[] = [];
    for (let i = 0; i < 60; i++) {
      s.tick();
      r.step({});
      steps.push(i + 2);
    }
    check(s.calls, steps);
    expect(s.calls.filter((c) => c.what === 'tickClocks').length).toBeGreaterThanOrEqual(60);
  });
  it('spawn-in: tickClocks on every spawn-in step (input locked), then update again', () => {
    const s = stub();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: s.m, level: flatLevel([]) });
    r.p.bindEvents?.(r.sim.events);
    r.sim.events.emit('playerSpawn', { pos: { x: 0, y: 0, z: 0 }, yaw: 0, reason: 'respawn', duration: 0.5 } as never);
    const steps: number[] = [];
    let spawning = 0;
    for (let i = 0; i < 60; i++) {
      s.tick();
      if ((r.p as unknown as { spawning: boolean }).spawning) spawning++;
      r.step({ yaw: 0, down: ['forward'] });
      steps.push(i + 1);
    }
    expect(spawning).toBeGreaterThan(20);
    check(s.calls, steps);
  });
  it('a combat module without either hook is unaffected (and the real kit runs)', () => {
    const s = stub(false);
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: s.m, level: flatLevel([]) });
    s.once({ phaseStep: { x: 0, z: 1 } } as never);
    r.run(30, { yaw: 0, down: ['forward'] });
    expect(r.p.alive()).toBe(true);
    const p = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, yaw: 0 });
    expect(p.alive()).toBe(true);
  });
});

// v4.1 (review of 801bcdc): the motor owns every PHASE-step rule (PlayerDirective.phaseStep: horizontal swept travel,
// never height, safe ground at the end, never inside a body / hazard), the assassination snapTo is bounded, a still
// Phase never ends wedged inside a body, and a combat drive never starts parkour or outruns a sprint off a ledge.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, Level, Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { FREE, type MotorDirective, type MotorView, type PlayerCombatModule } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { ABILITY, MOVE } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
/** A stand-in combat module whose directive for the next step is whatever `next` holds (then FREE). */
function seam() {
  let next: Partial<MotorDirective> | null = null;
  let every: Partial<MotorDirective> | null = null;
  const m: PlayerCombatModule & { once(d: Partial<MotorDirective>): void; hold(d: Partial<MotorDirective> | null): void } = {
    once: (d) => void (next = d),
    hold: (d) => void (every = d),
    update: (): MotorDirective => {
      const d = { ...FREE, ...(every ?? {}), ...(next ?? {}) } as MotorDirective;
      next = null;
      return d;
    },
    interrupt: () => {},
    hud: HUD,
  };
  return m;
}
const res = (r: Rig) => (r.p.body as unknown as MotorView & { snapResult?: string }).snapResult;
const phase = (r: Rig, c: ReturnType<typeof seam>, dir = { x: 0, z: 1 }) => {
  const p0 = { ...r.p.pos };
  c.once({ phaseStep: dir } as never);
  r.step({ yaw: 0 });
  return { from: p0, to: { ...r.p.pos }, result: res(r) };
};

describe('v4.1: the PHASE step (phaseStep)', () => {
  it('open flat ground: 6 m along the direction, horizontal, applied', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(o.to.z - o.from.z).toBeGreaterThan(ABILITY.phase.distance - 0.2);
    expect(Math.abs(o.to.y - o.from.y)).toBeLessThan(0.05);
  });
  it('a 5 cm closed gate at z 2: ends before it (the whole body swept), never through', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9501, -5, -1, 2, 5, 4, 2.05, { tag: 'gate' })]) });
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(o.to.z).toBeLessThan(2 - 0.3);
    expect(o.to.z - o.from.z).toBeGreaterThanOrEqual(ABILITY.phase.minDistance);
  });
  it('a living body at the end: passed through, but the end is never inside it (shortened)', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9502, -5, -1, 5.5, 5, 4, 6)]) });
    const d = new TrainingDummy({ id: 3901, pos: { x: 0, y: 0, z: 4.8 } });
    r.sim.add(d as unknown as Actor);
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(Math.hypot(o.to.x - d.pos.x, o.to.z - d.pos.z)).toBeGreaterThanOrEqual(0.7 - 1e-6);
  });
  for (const kind of ['killVolume', 'deepWater'] as const)
    it(`a ${kind} ahead: never ends in it`, () => {
      const c = seam();
      const r = rig({ x: 0, y: 0, z: 0 }, {
        yaw: 0,
        combat: c,
        level: (l: Level) => {
          flatLevel([])(l);
          l.zones = [{ id: 9601, kind, box: box3(-5, -2, 3, 5, 3, 20) } as Zone];
        },
      });
      const hp = r.p.hud().hp;
      const o = phase(r, c);
      const b = r.p.bounds();
      expect(r.sim.physics.inZone(b, kind)).toBe(false);
      r.run(10, {});
      expect(r.p.hud().hp).toBe(hp);
      if (o.result === 'applied') expect(o.to.z).toBeLessThan(3);
    });
  it('a 5 m drop beyond a deck edge (v5.1: safeDrop gone): the full step, out over the drop at the deck height — then he falls', () => {
    const c = seam();
    const r = rig({ x: 0, y: 5, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9503, -5, -1, -5, 5, 5, 3)]) });
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(o.to.z).toBeGreaterThan(ABILITY.phase.distance - 0.2);
    expect(o.to.y).toBeGreaterThan(4.9);
    expect(r.p.body.grounded).toBe(false);
  });
  it('a wall 1 m ahead: shortened below minDistance → blocked, nothing moves', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9504, -5, -1, 1.2, 5, 6, 2)]) });
    const o = phase(r, c);
    expect(o.result).toBe('blocked');
    expect(Math.hypot(o.to.x - o.from.x, o.to.z - o.from.z)).toBeLessThan(0.05);
  });
  it('from the air the feet keep their height (it never grants height, and it is not a landing)', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
    r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] });
    r.run(8, { yaw: 0, down: ['jump'] });
    r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] }); // the double jump: spent
    expect(r.p.body.airJumpAvailable).toBe(false);
    const y0 = r.p.pos.y;
    const vy = r.p.vel.y;
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(o.to.y).toBeLessThanOrEqual(y0 + Math.max(0, vy) / 60 + 1e-6);
    expect(r.p.body.airJumpAvailable).toBe(false);
  });
  it('walking ground: a 20° ramp is followed (up), a 1 m step ends it like a wall', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9505, -5, -1, 3, 5, 1, 10)]) });
    const o = phase(r, c);
    expect(o.to.y).toBeLessThan(0.1);
    expect(o.to.z).toBeLessThan(3);
  });
});

describe('v4.1: the height budget with Phase steps (the reviewer\'s 7.5 m fixtures)', () => {
  const fixtures: [string, Solid[]][] = [
    ['single plain wall at z 4, top 7.5', [P(9701, -20, -1, 4, 20, 7.5, 6)]],
    ['3 m alley of 7.5 m walls', [P(9702, -3, -1, -10, -1.5, 7.5, 40), P(9703, 1.5, -1, -10, 3, 7.5, 40)]],
    ['inside corner of 7.5 m walls', [P(9704, -20, -1, 4, 20, 7.5, 6), P(9705, 2, -1, -10, 4, 7.5, 6)]],
  ];
  for (const [name, solids] of fixtures)
    it(`${name}: sprint-jump, phase in every direction (up the wall too), jump, Space again — 0 tops in 60 trials`, () => {
      let tops = 0;
      for (let t = 0; t < 60; t++) {
        const c = seam();
        const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel(solids) });
        const jumpAt = 2 + (t % 7);
        const phaseAt = jumpAt + 3 + (t % 5);
        const a = (t * 2 * Math.PI) / 12;
        const dir = { x: Math.sin(a), z: Math.cos(a) };
        for (let i = 0; i < 120; i++) {
          if (i === phaseAt) c.once({ phaseStep: dir } as never);
          const press = i === jumpAt || i === phaseAt + 2 || i === phaseAt + 12 || i === phaseAt + 20;
          r.step({ yaw: 0, down: ['forward', 'sprint', ...(press ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
          if ((r.p.motor.grounded && r.p.pos.y > 7.3) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 > 7.0)) tops++;
          if (tops) break;
        }
      }
      expect(tops).toBe(0);
    });
  it('deck + 7.5 m: from a 3 m deck, the 10.5 m wall top is never reached with Phase steps (60 trials)', () => {
    let tops = 0;
    for (let t = 0; t < 60; t++) {
      const c = seam();
      const r = rig({ x: 0, y: 3, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9706, -20, -1, -20, 20, 3, 4), P(9707, -20, -1, 4, 20, 10.5, 6)]) });
      const a = (t * 2 * Math.PI) / 12;
      for (let i = 0; i < 120 && !tops; i++) {
        if (i === 6 + (t % 5)) c.once({ phaseStep: { x: Math.sin(a), z: Math.cos(a) } } as never);
        const press = i === 3 || i === 12 + (t % 4) || i === 22;
        r.step({ yaw: 0, down: ['forward', 'sprint', ...(press ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
        if (r.p.motor.grounded && r.p.pos.y > 10.3) tops++;
      }
    }
    expect(tops).toBe(0);
  });
});

describe('v4.1: the assassination snapTo is bounded', () => {
  it('4 m UP and 1.1 m forward: blocked (nothing moves)', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
    c.once({ snapTo: { x: 0, y: 4, z: 1.1 } });
    r.step({});
    expect(res(r)).toBe('blocked');
    expect(r.p.pos.y).toBeLessThan(0.1);
  });
  it('5 m away on the ground plane: blocked; a 2.2 m behind-snap 1 m up a step: applied', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9801, -5, -1, 1.5, 5, 1, 5)]) });
    c.once({ snapTo: { x: 0, y: 0, z: -5 } });
    r.step({});
    expect(res(r)).toBe('blocked');
    c.once({ snapTo: { x: 0, y: 1, z: 2.2 } });
    r.step({});
    expect(res(r)).toBe('applied');
    expect(r.p.pos.y).toBeGreaterThan(0.95);
  });
});

describe('v4.1: a still Phase never ends wedged inside a body', () => {
  it('Phase ends at z 2.05 against a wall at 2.4 with a stationary dummy at z 1.80: back at the last clear pose within 3 steps, then never overlapping', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9901, -5, -1, 2.4, 5, 4, 3)]) });
    const d = new TrainingDummy({ id: 3902, pos: { x: 0, y: 0, z: 1.8 } });
    r.sim.add(d as unknown as Actor);
    c.hold({ phased: true } as never);
    for (let i = 0; i < 60; i++) r.step({ yaw: 0, down: ['forward'] });
    expect(r.p.pos.z).toBeGreaterThan(1.9); // walked through the dummy into the wall
    c.hold(null);
    let overlapAfter = 0;
    for (let i = 0; i < 40; i++) {
      r.step({ yaw: 0 });
      const near = Math.hypot(r.p.pos.x - d.pos.x, r.p.pos.z - d.pos.z) < 0.7 - 0.03;
      if (i >= 3 && near) overlapAfter++;
    }
    expect(overlapAfter).toBe(0);
  });
});

describe('v4.1: a combat drive never starts parkour or outruns a sprint off a ledge', () => {
  it('jump in place, then a 13 m/s forward drive (allowParkour true) at a plain wall 1.8 m away: no wall run', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9951, -5, -1, 1.8, 5, 6, 3)]) });
    r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] });
    c.hold({ setVelXZ: { x: 0, z: 13 }, allowParkour: true, anim: { anim: 'sprintAttack', time: 0, progress: 0.3 } } as never);
    for (let i = 0; i < 20; i++) {
      r.step({ yaw: 0, down: ['forward'] });
      expect(r.p.motor.mode, `driven tick ${i}`).not.toBe('wallRun');
    }
  });
  it('a 20 m/s sprint-attack drive off a ledge: never faster than sprint speed once unsupported', () => {
    const c = seam();
    const r = rig({ x: 0, y: 4, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9952, -5, -1, -5, 5, 4, 1)]) });
    c.hold({ setVelXZ: { x: 0, z: 20 }, anim: { anim: 'sprintAttack', time: 0, progress: 0.3 } } as never);
    let max = 0;
    for (let i = 0; i < 20; i++) {
      r.step({ yaw: 0 });
      if (!r.p.motor.grounded) max = Math.max(max, Math.hypot(r.p.vel.x, r.p.vel.z));
    }
    expect(max).toBeLessThanOrEqual(MOVE.sprintSpeed + 1e-6);
  });
});

describe('v4.1: the budget with a +1.0 m assassination snap', () => {
  it('jump + double jump + a +1.0 m snapTo at any moment of the airtime, then kicks / run-up: never tops a 7.5 m plain wall (60 trials; peak rise reported)', () => {
    let tops = 0;
    let peak = 0;
    for (let t = 0; t < 60; t++) {
      const c = seam();
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9761, -20, -1, 4, 20, 7.5, 6)]) });
      const snapAt = 4 + t;
      for (let i = 0; i < 140 && !tops; i++) {
        if (i === snapAt) c.once({ snapTo: { x: r.p.pos.x, y: r.p.pos.y + 1.0, z: Math.min(r.p.pos.z + 0.3, 3.6) } });
        const press = i === 2 || i === 2 + 8 + (t % 10) || i === snapAt + 2 || i === snapAt + 12;
        r.step({ yaw: 0, down: ['forward', 'sprint', ...(press ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
        peak = Math.max(peak, r.p.pos.y);
        if ((r.p.motor.grounded && r.p.pos.y > 7.3) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 > 7.0)) tops++;
      }
    }
    console.info(`+1.0 m snap budget: peak feet ${peak.toFixed(2)} m over 60 trials`);
    expect(tops).toBe(0);
  });
});

// Re-review of 40081c4: B1 (a completed mantle — and every other way of becoming grounded — starts a fresh wall
// history), S-a (a swimmer's height origin follows its float position), S-b (a swim jump does not arm the run up).
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { alleyWalls, flatLevel } from './kickkit';
import { LOCAL } from './motor';
import { rig, type Rig } from './testkit';

const DT = FIXED_DT;
const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const fresh = (r: Rig) => {
  const h = r.p.body.wallHistory;
  return !h.runUpUsed && h.kicks === 0 && h.kickLog === 0 && Math.abs(h.baseY - r.p.pos.y) < 1e-6;
};

describe('B1: a completed mantle starts a fresh wall history', () => {
  it('the reviewer\u2019s two terraces (5 m then 11 m): run up the first, then from its roof run up the second — wall run, hang, grounded at y ≈ 11.01', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(6001, -20, -1, 20, 20, 5, 35), P(6002, -20, -1, 35, 20, 11, 41)]) });
    let second = -1;
    const modes: string[] = [];
    for (let i = 0; i < 400; i++) {
      const down: Action[] = ['forward', 'sprint'];
      const pressed: Action[] = [];
      if (i === 80) pressed.push('jump');
      if (i >= 80 && i <= 112) down.push('jump');
      if (second < 0 && r.p.motor.grounded && r.p.pos.y > 4.9 && r.p.pos.z >= 30) {
        second = i;
        expect(fresh(r), 'grounded on the first roof: a fresh history').toBe(true);
      }
      if (second >= 0) {
        if (i === second) pressed.push('jump');
        if (i <= second + 32) down.push('jump');
      }
      r.step({ down, pressed, yaw: 0 });
      if (second >= 0 && modes[modes.length - 1] !== r.p.motor.mode) modes.push(r.p.motor.mode);
      if (r.p.motor.grounded && r.p.pos.y > 10.9) break;
    }
    expect(second).toBeGreaterThan(0);
    expect(modes, modes.join('>')).toContain('wallRun');
    expect(modes, modes.join('>')).not.toContain('wallSlide');
    expect(r.p.motor.grounded).toBe(true);
    expect(r.p.pos.y).toBeCloseTo(11.01, 1);
  });

  it('a four-kick ladder, then landing: the history is fresh and the next jump\u2019s first kick rises again', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(alleyWalls(3, 30)) });
    let used = false;
    for (let i = 0; i < 600; i++) {
      const m = r.p.motor;
      const on = m.mode === 'wallRun' || m.mode === 'wallSlide';
      if (r.p.body.kickCount >= LOCAL.maxKicks) used = true;
      const press = !used && (i === 2 || (i > 2 && !m.grounded && on && i % 3 === 0));
      r.step({ move: { x: 0.6, y: 0.5 }, down: press ? ['jump', 'forward', 'sprint'] : used ? [] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
      if (used && r.p.motor.grounded) break;
    }
    expect(used).toBe(true);
    expect(r.p.motor.grounded).toBe(true);
    r.step({});
    expect(fresh(r)).toBe(true);
    // jump into the wall again: the first kick off it rises
    let kickedVy = -Infinity;
    let jumped = false;
    for (let i = 0; i < 200 && kickedVy === -Infinity; i++) {
      const m = r.p.motor;
      const on = m.mode === 'wallRun' || m.mode === 'wallSlide';
      const press = (!jumped && m.grounded) || (on && m.modeTime > 0.05);
      if (press) jumped = true;
      const k0 = r.p.body.kickCount;
      r.step({ move: { x: 0.8, y: 0.3 }, down: press ? ['jump'] : jumped ? ['jump'] : [], pressed: press ? ['jump'] : [] });
      if (r.p.body.kickCount > k0) kickedVy = r.p.vel.y;
    }
    expect(r.p.body.kickCount).toBe(1);
    expect(kickedVy).toBeGreaterThan(5);
  });

  it('every grounded step is fresh: a run up and wall slide back down, a sprint slide off a roof, a respawn', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(6101, -20, -1, 12, 20, 30, 14), P(6102, 10, -1, -20, 20, 4, 8)]) });
    const check = (what: string) => {
      if (r.p.motor.grounded) expect(fresh(r), `${what}: y ${r.p.pos.y.toFixed(2)} mode ${r.p.motor.mode}`).toBe(true);
    };
    // (1) jump + run up the tall wall, slide down it, land: fresh on the ground
    let jumped = false;
    let ranUp = false;
    for (let i = 0; i < 300; i++) {
      const press = !jumped && r.p.pos.z > 8.5;
      if (press) jumped = true;
      r.step({ down: jumped ? ['forward', 'jump'] : ['forward'], pressed: press ? ['jump'] : [], yaw: 0 });
      if (r.p.body.wallHistory.runUpUsed) ranUp = true;
      check('run up → land');
      if (jumped && ranUp && r.p.motor.grounded) break;
    }
    expect(ranUp).toBe(true);
    // (2) on the 4 m roof (spawned there after a kick-ish airtime), sprint-slide off its edge
    r.p.teleport({ x: 15, y: 4.01, z: 0 }, r.sim.context(emptyInput(), DT), -Math.PI / 2);
    r.run(5, {});
    let slid = false;
    for (let i = 0; i < 200; i++) {
      const press = !slid && r.p.pos.x < 13.5;
      if (press) slid = true;
      r.step({ down: ['forward', 'sprint', ...(slid ? (['sneak'] as Action[]) : [])], pressed: press ? ['sneak'] : [], yaw: -Math.PI / 2 });
      check('slide off the roof');
      if (slid && r.p.pos.y < 0.05 && r.p.motor.grounded) break;
    }
    expect(r.p.pos.y).toBeLessThan(0.05);
    // (3) a respawn from mid-air after a run up: fresh at once
    r.p.teleport({ x: 0, y: 0, z: 6 }, r.sim.context(emptyInput(), DT), 0);
    r.run(3, {});
    jumped = false;
    for (let i = 0; i < 60 && !r.p.body.wallHistory.runUpUsed; i++) {
      const press = !jumped && r.p.pos.z > 8.5;
      if (press) jumped = true;
      r.step({ down: jumped ? ['forward', 'jump'] : ['forward'], pressed: press ? ['jump'] : [], yaw: 0 });
    }
    expect(r.p.body.wallHistory.runUpUsed).toBe(true);
    r.p.respawn({ x: 0, y: 0, z: 0 }, r.sim.context(emptyInput(), DT));
    expect(r.p.body.wallHistory.runUpUsed).toBe(false);
    expect(r.p.body.wallHistory.kicks).toBe(0);
    r.run(30, {});
    check('after the respawn');
  });
});

// ------------------------------------------------------------------------------------------------- water
/** An 8 m-deep channel along X (surface y 8, bed y 0) between two stone banks whose tops are 1 m above the water (y 9). */
const BANK = 6301;
const channel = (solids: Solid[] = []) => (l: Level) => {
  l.terrain = terrainFromFn(-40, -40, 1, 81, 81, () => 0);
  l.rivers = [{ points: [{ x: -40, y: 0 }, { x: 40, y: 0 }], widths: [12, 12], surfaceY: [8, 8], flow: 0 }];
  l.zones = [];
  l.solids = [P(BANK, -40, -1, 6, 40, 9, 30, { material: 'stone' as Solid['material'] }), P(BANK + 1, -40, -1, -30, 40, 9, -6, { material: 'stone' as Solid['material'] }), ...solids];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const swimOut = (r: Rig, steps: number, onGround = () => r.p.motor.grounded && r.p.pos.y > 8.9) => {
  let pressedAt = -1;
  for (let i = 0; i < steps; i++) {
    const m = r.p.motor;
    const press = m.mode === 'swim' && r.p.pos.z > 4.6 && pressedAt < 0;
    if (press) pressedAt = i;
    r.step({ down: press || (pressedAt >= 0 && i - pressedAt < 25) ? ['forward', 'jump'] : ['forward'], pressed: press ? ['jump'] : [], yaw: 0 });
    if (onGround()) return true;
  }
  return false;
};

describe('S-a: a swimmer\u2019s height origin follows its float position', () => {
  it('started on the bed of the 8 m channel, floated up and settled: the 1 m bank (top y 9) is grabbed / climbed out like from a surface entry', () => {
    const r = rig({ x: 0, y: 0.05, z: 0 }, { yaw: 0, level: channel() });
    r.until(() => r.p.motor.mode === 'swim' && r.p.pos.y > 7, {}, 400);
    r.run(40, {});
    expect(Math.abs(r.p.body.wallHistory.baseY - r.p.pos.y)).toBeLessThan(0.01);
    expect(swimOut(r, 400)).toBe(true);
  });
  it('control: a surface entry also climbs out', () => {
    const r = rig({ x: 0, y: 7.6, z: 0 }, { yaw: 0, level: channel() });
    r.run(40, {});
    expect(swimOut(r, 400)).toBe(true);
  });
});

describe('S-b: a swim jump does not arm the run up', () => {
  it('swim → jump at a plain wall rising 4 m above the water: no vertical run, no mantle onto it', () => {
    const r = rig({ x: 0, y: 7.6, z: 0 }, { yaw: 0, level: channel([P(6201, -20, -1, 5.5, 20, 12, 7)]) });
    r.run(40, {});
    let ranUp = false;
    let pressedAt = -1;
    for (let i = 0; i < 240; i++) {
      const press = r.p.motor.mode === 'swim' && r.p.pos.z > 4.4 && pressedAt < 0;
      if (press) pressedAt = i;
      r.step({ down: press || (pressedAt >= 0 && i - pressedAt < 25) ? ['forward', 'jump'] : ['forward'], pressed: press ? ['jump'] : [], yaw: 0 });
      if (r.p.view().anim === 'wallRunUp') ranUp = true;
      expect(r.p.motor.grounded && r.p.pos.y > 11.9, 'stood on the wall top').toBe(false);
    }
    expect(pressedAt).toBeGreaterThan(0);
    expect(ranUp).toBe(false);
  });
  it('unchanged: swim → jump onto a CLIMBABLE face climbs it', () => {
    const r = rig({ x: 0, y: 7.6, z: 0 }, { yaw: 0, level: channel([P(6202, -20, -1, 5.5, 20, 14, 7, { climbable: true, material: 'stone' as Solid['material'] })]) });
    r.run(40, {});
    let climbed = false;
    let pressedAt = -1;
    for (let i = 0; i < 240 && !climbed; i++) {
      const press = r.p.motor.mode === 'swim' && r.p.pos.z > 4.4 && pressedAt < 0;
      if (press) pressedAt = i;
      r.step({ down: press || (pressedAt >= 0 && i - pressedAt < 25) ? ['forward', 'jump'] : ['forward'], pressed: press ? ['jump'] : [], yaw: 0 });
      climbed = r.p.motor.mode === 'climb';
    }
    expect(climbed).toBe(true);
  });
});

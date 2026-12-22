// Control cues (HudView.affordances): the Player reports what the movement keys can do RIGHT NOW (the HUD decides what to
// teach). One check per cue: present when the situation holds, absent otherwise; none while dead or spawning in.
import { describe, expect, it } from 'vitest';
import type { ControlCue, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { deliverHit, makeHit } from '../shared/damage';
import { MOVE } from '../shared/tuning';
import { inp, rig, type InputSpec, type Rig } from './testkit';

const DT = FIXED_DT;
const lv = (solids: Solid[], extra: (l: Level) => void = () => {}) => (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
  extra(l);
};
const cues = (r: Rig): ControlCue[] => r.p.hud().affordances ?? [];
const has = (r: Rig, c: ControlCue) => cues(r).includes(c);
const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', ...extra });

describe('control cues', () => {
  it('move / look: shown until first used, then never again', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    r.step({});
    expect(has(r, 'move')).toBe(true);
    expect(has(r, 'look')).toBe(true);
    r.step({ down: ['forward'] });
    expect(has(r, 'move')).toBe(false);
    r.step({ yaw: 0.4 });
    expect(has(r, 'look')).toBe(false);
    r.run(5, {});
    expect(has(r, 'move') || has(r, 'look')).toBe(false);
  });
  it('jump: an obstacle within 2 m ahead (not on open ground)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([S(1901, -2, 0, 3.2, 2, 1, 4)]) });
    r.step({});
    expect(has(r, 'jump')).toBe(false); // 3.2 m away
    r.run(90, { move: { x: 0, y: 0.3 } });
    expect(r.p.pos.z).toBeGreaterThan(1.3);
    expect(has(r, 'jump')).toBe(true);
    const open = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    open.run(10, { down: ['forward'] });
    expect(has(open, 'jump')).toBe(false);
  });
  it('doubleJump: falling with it unspent and ≥ 2 m of air below; gone once used', () => {
    const r = rig({ x: 0, y: 6, z: 0 }, { level: lv([S(1902, -3, 0, -3, 3, 6, 1)]) });
    r.until(() => !r.p.motor.grounded && r.p.pos.y < 5.5, { down: ['forward'] }, 120);
    expect(has(r, 'doubleJump')).toBe(true);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.vel.y < 0, { down: ['forward'] }, 60);
    expect(has(r, 'doubleJump')).toBe(false);
  });
  it('sprint: after 1.5 s running at run speed without sprinting; not while sprinting', () => {
    const r = rig({ x: 0, y: 0, z: -40 }, { level: lv([]) });
    r.run(Math.round(1.2 / DT), { down: ['forward'] });
    expect(has(r, 'sprint')).toBe(false);
    r.run(Math.round(0.6 / DT), { down: ['forward'] });
    expect(has(r, 'sprint')).toBe(true);
    r.run(10, { down: ['forward', 'sprint'] });
    expect(has(r, 'sprint')).toBe(false);
  });
  it('slide: on the ground above slide speed; not at a walk', () => {
    const r = rig({ x: 0, y: 0, z: -40 }, { level: lv([]) });
    r.run(20, { down: ['forward'] });
    expect(r.p.body.speedXZ()).toBeGreaterThanOrEqual(MOVE.slideMinSpeed);
    expect(has(r, 'slide')).toBe(true);
    r.run(20, { move: { x: 0, y: 0.4 } });
    expect(has(r, 'slide')).toBe(false);
  });
  it('sneak: standing within 3 m of grass / a thicket, not yet sneaking; not in the open or while sneaking', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([], (l) => l.zones.push({ id: 1903, kind: 'grass', box: box3(2.5, -1, -2, 8, 1.2, 2) })) });
    r.step({});
    expect(has(r, 'sneak')).toBe(true);
    r.run(10, { down: ['sneak'] });
    expect(has(r, 'sneak')).toBe(false);
    const open = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    open.step({});
    expect(has(open, 'sneak')).toBe(false);
  });
  it("climb: on the ground facing a climbable face within 1.5 m ('jump onto it'); not a plain wall; airborne toward it", () => {
    const r = rig({ x: 0, y: 0, z: 8.5 }, { level: lv([S(1904, -3, 0, 10, 3, 5, 11, { climbable: true })]) });
    r.step({});
    expect(has(r, 'climb')).toBe(true);
    const plain = rig({ x: 0, y: 0, z: 8.5 }, { level: lv([S(1905, -3, 0, 10, 3, 5, 11)]) });
    plain.step({});
    expect(has(plain, 'climb')).toBe(false);
    const far = rig({ x: 0, y: 0, z: 5 }, { level: lv([S(1906, -3, 0, 10, 3, 5, 11, { climbable: true })]) });
    far.step({});
    expect(has(far, 'climb')).toBe(false);
  });
  it('wallRun: sprinting alongside a runnable plain wall within ≈ 1 m; not in the open', () => {
    const r = rig({ x: -0.9, y: 0, z: -20 }, { level: lv([S(1907, -3, 0, -30, -1.5, 6, 30)]) });
    r.run(30, { down: ['forward', 'sprint'] });
    expect(has(r, 'wallRun')).toBe(true);
    const open = rig({ x: 0, y: 0, z: -20 }, { level: lv([]) });
    open.run(30, { down: ['forward', 'sprint'] });
    expect(has(open, 'wallRun')).toBe(false);
  });
  it('wallJump while wall-running / climbing; ledge + mantle while hanging', () => {
    const r = rig({ x: 0, y: 0, z: 8.4 }, { level: lv([S(1908, -3, 0, 10, 3, 12, 11, { climbable: true })]) });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.motor.mode === 'climb', { down: ['forward', 'jump'] }, 60);
    r.step({});
    expect(has(r, 'wallJump')).toBe(true);
    const h = rig({ x: 0, y: 0, z: 9.3 }, { level: lv([S(1909, -3, 0, 10, 3, 3, 11)]) });
    h.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: ['jump'] });
    h.until(() => h.p.motor.mode === 'ledgeHang', { move: { x: 0, y: 0.3 }, down: ['jump'] }, 60);
    h.step({});
    expect(h.p.motor.mode).toBe('ledgeHang');
    expect(has(h, 'ledge') && has(h, 'mantle')).toBe(true);
  });
  it('waterRun: sprinting toward deep water within 4 m; swim: in deep water', () => {
    const river = (l: Level) => {
      l.terrain = terrainFromFn(-60, -60, 1, 121, 121, (_x, z) => (z > 5 ? -3 : 0));
      l.rivers = [{ points: [{ x: -60, y: 20 }, { x: 60, y: 20 }], widths: [30, 30], surfaceY: [0, 0], flow: 0 }];
    };
    const r = rig({ x: 0, y: 0, z: -20 }, { level: lv([], river) });
    r.until(() => r.p.pos.z > 1.5, { down: ['forward', 'sprint'] }, 200);
    expect(has(r, 'waterRun')).toBe(true);
    const s = rig({ x: 0, y: -1, z: 20 }, { level: lv([], river) });
    s.run(40, {});
    expect(s.p.motor.mode).toBe('swim');
    expect(has(s, 'swim')).toBe(true);
  });
  it('waterRun is a tip, not a promise: shown on every bank up to 4 m the run does start from; never from a high bridge; no flicker from stone to stone', () => {
    const over = (h: number) => (l: Level) => {
      l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => (z > 5 ? -h - 3 : 0));
      l.rivers = [{ points: [{ x: -60, y: 20 }, { x: 60, y: 20 }], widths: [30, 30], surfaceY: [-h, -h], flow: 0 }];
      l.bounds = { min: { x: -60, y: -60, z: -60 }, max: { x: 60, y: 60, z: 60 } };
    };
    let ran = 0;
    for (const h of [0.1, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 3.7, 3.95]) for (const z0 of [-20, -20.07, -20.15]) {
      const r = rig({ x: 0, y: 0, z: z0 }, { level: lv([], over(h)) });
      r.until(() => r.p.pos.z > 1.5, { down: ['forward', 'sprint'] }, 200);
      const tip = has(r, 'waterRun');
      r.until(() => r.p.view().anim === 'waterSkim' || r.p.motor.mode === 'swim', { down: ['forward', 'sprint'] }, 200);
      if (r.p.view().anim === 'waterSkim') { ran++; expect(tip, `${h} m up (from ${z0}): it ran, so it was shown`).toBe(true); }
    }
    expect(ran).toBeGreaterThan(15);
    for (const h of [5.5, 6, 13]) {
      const r = rig({ x: 0, y: 0, z: -20 }, { level: lv([], over(h)) });
      for (let k = 0; k < 200 && r.p.pos.z < 4.6; k++) { r.step({ down: ['forward', 'sprint'] }); expect(has(r, 'waterRun'), `${h} m up, z ${r.p.pos.z.toFixed(1)}`).toBe(false); }
      expect(r.p.pos.z).toBeGreaterThan(4);
    }
    // stones in a river, tops this far over it, 3 m each; what the tip does on every tick he sprints over them
    const over2 = (tops: number[]) => {
      const river = (l: Level) => {
        l.terrain = terrainFromFn(-60, -60, 1, 121, 121, () => -10);
        l.rivers = [{ points: [{ x: 0, y: -60 }, { x: 0, y: 60 }], widths: [40, 40], surfaceY: [0, 0], flow: 0 }];
        l.bounds = { min: { x: -60, y: -60, z: -60 }, max: { x: 60, y: 60, z: 60 } };
      };
      const stones = [tops[0], ...tops].map((y, i) => S(1950 + i, -2, -10, i === 0 ? -30 : -15 + (i - 1) * 3, 2, y, -15 + i * 3));
      const r = rig({ x: 0, y: tops[0], z: -29 }, { level: lv(stones, river) });
      r.until(() => r.p.pos.z > -14.5, { down: ['forward', 'sprint'] }, 200);
      const seen: { stone: number; on: boolean }[] = [];
      for (let k = 0; k < 400 && r.p.pos.z < -15 + tops.length * 3 - 0.5; k++) { r.step({ down: ['forward', 'sprint'] }); const i = Math.floor((r.p.pos.z + 15) / 3), f = r.p.pos.z + 15 - i * 3; if (r.p.motor.grounded && f > 0.6 && f < 2.4) seen.push({ stone: i, on: has(r, 'waterRun') }); }
      return tops.map((_, i) => [...new Set(seen.filter((q) => q.stone === i).map((q) => q.on))]);
    };
    expect(over2([3.47, 3.56, 3.44, 3.56, 3.47])).toEqual([[true], [true], [true], [true], [true]]);
    expect(over2([3.9, 4.25, 4.6, 4.25, 3.9])).toEqual([[true], [true], [true], [true], [true]]);
    expect(over2([4.3, 4.6, 4.9, 5.2, 4.9, 4.6, 4.3, 3.95])).toEqual([[false], [false], [false], [false], [false], [false], [false], [true]]);
    expect(over2([3.9, 4.2, 4.5, 4.8, 5.1, 4.8, 4.5])).toEqual([[true], [true], [true], [true], [false], [false], [false]]);
  });
  it('none while dead or spawning in', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    r.step({});
    expect(cues(r).length).toBeGreaterThan(0); // (move / look)
    r.sim.events.emit('playerSpawn', { pos: { ...r.p.pos }, yaw: 0, reason: 'start', duration: 0.5 });
    r.step({});
    expect(cues(r)).toEqual([]);
    r.run(40);
    deliverHit(r.sim.context(inp({}), DT), r.p, makeHit({ id: 9, pos: { x: 0, y: 0, z: 1 } }, r.p, { kind: 'enemySlash', damage: 99, knockback: 2 }));
    r.step({});
    expect(cues(r)).toEqual([]);
  });
  it('cost: affordances() per step (measured, printed)', () => {
    const r = rig({ x: -0.9, y: 0, z: -20 }, { level: lv([S(1910, -3, 0, -30, -1.5, 6, 30)], (l) => l.zones.push({ id: 1911, kind: 'grass', box: box3(2, -1, -30, 8, 1.2, 30) })) });
    const ctx = r.sim.context(inp({ down: ['forward', 'sprint'] }), DT);
    r.run(30, { down: ['forward', 'sprint'] });
    const N = 20000;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) r.p.body.affordances(ctx.input, ctx);
    const us = ((performance.now() - t0) / N) * 1000;
    console.info(`control cues: ${us.toFixed(2)} µs per step (sprinting beside a wall, grass nearby)`);
    expect(Number.isFinite(us)).toBe(true); // (printed only: no wall-clock assertion in always-on tests)
  });
});

export type { InputSpec };

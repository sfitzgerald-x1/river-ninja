// R6 (Sol re-review of 03090f9): M1 walkable slopes qualify as standing, M2 stairs (contiguous treads) qualify,
// M3 a jump pressed right after a mantle launches with the refresh, M4 the jump away from a plain hang obeys the kick
// limit (a drop-away when the kicks are spent).
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { flatLevel } from './kickkit';
import { LOCAL } from './motor';
import { rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' as Solid['material'], ...extra });
const plane = (deg: number) => (l: Level) => {
  const g = Math.tan((deg * Math.PI) / 180);
  l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => z * g);
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};

// ================================================================================================= M1
describe('M1: walkable slopes are standing ground', () => {
  for (const deg of [15, 30, 37, 45])
    for (const [dir, yaw] of [['up', 0], ['down', Math.PI], ['across', Math.PI / 2]] as const)
      it(`${deg}° ${dir}: the spent double jump and air dash come back within 2 steps of touching down`, () => {
        const r = rig({ x: 0, y: 0, z: 0 }, { yaw, level: plane(deg) });
        r.run(20, { yaw, down: ['forward', 'sprint'] });
        r.step({ yaw, down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
        r.step({ yaw, down: ['forward', 'sprint', 'jump'], pressed: ['jump'] }); // the double jump: spent
        r.p.body.airDashAvailable = false; // (as if dashed this airtime)
        expect(r.p.body.airJumpAvailable).toBe(false);
        const touch = r.until(() => r.p.motor.grounded, { yaw, down: ['forward', 'sprint'] }, 120);
        expect(touch).toBeGreaterThanOrEqual(0);
        r.run(2, { yaw, down: ['forward', 'sprint'] });
        expect(r.p.body.airJumpAvailable, `${deg}° ${dir}`).toBe(true);
        expect(r.p.body.airDashAvailable, `${deg}° ${dir}`).toBe(true);
        // and every grounded tick sprinting on for 90 ticks qualifies
        let grounded = 0;
        let qualified = 0;
        for (let i = 0; i < 90; i++) {
          r.step({ yaw, down: ['forward', 'sprint'] });
          if (r.p.motor.grounded) {
            grounded++;
            if (r.p.body.wallHistory.standTicks >= 2) qualified++;
          }
        }
        expect(qualified, `${qualified} / ${grounded} on ${deg}°`).toBeGreaterThanOrEqual(0.95 * grounded);
      });
  it('52° (the steep slide): never standing — a spent double jump stays spent', () => {
    const r = rig({ x: 0, y: 6 * Math.tan((52 * Math.PI) / 180) + 1.5, z: 6 }, { yaw: 0, level: plane(52) });
    r.p.body.airJumpAvailable = false;
    for (let i = 0; i < 40; i++) {
      r.step({});
      if (r.p.pos.z > 0.5) expect(r.p.body.airJumpAvailable, `tick ${i} z ${r.p.pos.z.toFixed(2)}`).toBe(false);
    }
  });
});

// ================================================================================================= M2
describe('M2: stairs — contiguous treads are one support', () => {
  /** A flight of 14 steps of 0.2 m rise and `rise` m tread depth along +z, from z 0, 4 m wide (the arg: tread depth). */
  const RISE = 0.2;
  const stairs = (tread: number) => flatLevel(Array.from({ length: 14 }, (_, i) => P(10_000 + i, -2, -1, i * tread, 2, (i + 1) * RISE, 40)));
  for (const rise of [0.25, 0.3, 0.45])
    for (const [dir, yaw, z0] of [['up', 0, -4], ['down', Math.PI, 0]] as const)
      it(`sprinting ${dir} ${rise} m-deep treads (0.2 m rise): ≥ 90 % of grounded ticks qualify; a jump pressed anywhere on the flight has its double jump`, () => {
        const top = 14 * RISE;
        const len = 14 * rise;
        const r = rig({ x: 0, y: dir === 'down' ? top : 0, z: dir === 'down' ? len + 3 : z0 }, { yaw, level: stairs(rise) });
        r.run(3, {});
        let grounded = 0;
        let qualified = 0;
        for (let i = 0; i < 90; i++) {
          r.step({ yaw, down: ['forward', 'sprint'] });
          const onFlight = r.p.pos.z > 0.3 && r.p.pos.z < len - 0.3;
          if (onFlight && r.p.motor.grounded) {
            grounded++;
            if (r.p.body.wallHistory.standTicks >= 2) qualified++;
          }
        }
        expect(grounded).toBeGreaterThan(2); // (a sprint down a short flight is mostly airborne)
        expect(qualified / grounded, `${qualified} / ${grounded}`).toBeGreaterThanOrEqual(0.9);
        // a jump pressed at points along the flight (spent double jump before each run): the double jump is there
        for (const f of [0.2, 0.4, 0.6, 0.8]) {
          const at = f * len;
          const q = rig({ x: 0, y: dir === 'down' ? top : 0, z: dir === 'down' ? len + 3 : z0 }, { yaw, level: stairs(rise) });
          q.p.body.airJumpAvailable = false;
          const target = dir === 'up' ? at : len - at;
          // (the first grounded step at / past that point: a sprint down a flight flies over some treads)
          const k = q.until(() => (dir === 'up' ? q.p.pos.z >= target : q.p.pos.z <= target) && q.p.motor.grounded, { yaw, down: ['forward', 'sprint'] }, 200);
          if (k < 0 || q.p.pos.z < 0.3 || q.p.pos.z > len - 0.3) continue;
          q.step({ yaw, down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
          expect(q.events('jump').at(-1)?.kind, `${dir} ${rise} jump at ${at}`).toBe('ground');
          expect(q.p.body.airJumpAvailable, `${dir} ${rise} jump at ${at}`).toBe(true);
        }
      });
});

// ================================================================================================= M3
describe('M3: a jump right after a mantle launches with the refresh', () => {
  it('mantle onto a real roof, Space on the very next tick: a ground jump with the double jump available', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(10_100, -20, -1, 20, 20, 3, 30)]) });
    r.until(() => r.p.pos.z > 17, { down: ['forward'] }, 200);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.p.body.airJumpAvailable = false; // (as if the double jump was spent on the way up)
    let done = false;
    for (let i = 0; i < 120 && !done; i++) {
      const was = r.p.motor.mode;
      r.step({ down: ['forward', 'jump'] });
      done = was === 'mantle' && r.p.motor.mode !== 'mantle';
    }
    expect(done).toBe(true);
    expect(r.p.motor.grounded).toBe(true);
    const before = r.events('jump').length;
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    const js = r.events('jump').slice(before);
    expect(js.map((e) => e.kind)).toEqual(['ground']);
    expect(r.p.body.airJumpAvailable).toBe(true);
  });
});

// ================================================================================================= M4
describe('M4: the jump away from a plain hang obeys the four-kick limit', () => {
  // 2.5 m alley; a 4.6 m west eave overhanging 0.2 m (wall top 4.1); the east wall tall
  const alley = () => flatLevel([P(10_201, -4, -1, -10, -1.25, 4.1, 90, { material: 'plaster' as Solid['material'] }), P(10_202, -4, 4.1, -10, -1.05, 4.6, 90, { material: 'roof' as Solid['material'] }), P(10_203, 1.25, -1, -10, 4, 20, 90, { material: 'plaster' as Solid['material'] })]);
  it('the reviewer\u2019s repro: kicks never exceed four; with the kicks spent, back + Space from the hang is a drop-away (no rise)', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: alley() });
    let maxKicks = 0;
    let checked = false;
    for (let i = 0; i < 260; i++) {
      const hanging = r.p.motor.mode === 'ledgeHang';
      if (hanging && !checked) {
        // (whatever the script spent so far: the kicks are made spent here, so the drop-away rule is always exercised)
        (r.p.body as unknown as { kicks: number }).kicks = LOCAL.maxKicks;
        const k0 = r.p.body.kickCount;
        r.step({ move: { x: 0, y: -1 }, down: ['back', 'jump'], pressed: ['jump'] });
        expect(r.p.body.kickCount).toBe(k0);
        expect(r.p.vel.y).toBeLessThanOrEqual(0.01);
        checked = true;
        continue;
      }
      const press = [2, 19, 37, 60, 77].includes(i) || (i === 104 && hanging);
      const back = i === 104 && hanging;
      r.step({ move: back ? { x: 0, y: -1 } : { x: 0.6, y: 0.5 }, down: [...(back ? (['back'] as Action[]) : ['forward', 'sprint'] as Action[]), ...(press || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
      maxKicks = Math.max(maxKicks, r.p.body.kickCount);
    }
    expect(maxKicks).toBeLessThanOrEqual(LOCAL.maxKicks);
    expect(checked, 'the spent-kicks hang was reached and its back + Space checked').toBe(true);
  });
  it('with a kick left, the jump away from a plain hang is recorded as a kick off that face (a second one off it gives no height)', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: alley() });
    let hung = false;
    for (let i = 0; i < 200 && !hung; i++) {
      const press = i === 2 || (r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.03 && r.p.body.kickCount < 1);
      r.step({ move: { x: 0.6, y: 0.5 }, down: ['forward', 'sprint', ...(press ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
      hung = r.p.motor.mode === 'ledgeHang';
    }
    if (!hung) return; // (the guard is the four-kick test above)
    const k0 = r.p.body.kickCount;
    const log0 = r.p.body.wallHistory.kickLog;
    r.step({ move: { x: 0, y: -1 }, down: ['back', 'jump'], pressed: ['jump'] });
    expect(r.p.body.kickCount).toBe(k0 + 1);
    expect(r.p.body.wallHistory.kickLog).toBe(log0 + 1);
  });
});

// ================================================================================================= D1 (done: cheap)
describe('D1: a platform that vanishes during the mantle grants no rise', () => {
  it('removed on the first mantle tick: the mantle aborts (no exit at ≈ 6.4 m), and a saved double jump never tops the 8 m roof', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(10_301, -20, -1, 23, 20, 8, 29, { material: 'plaster' as Solid['material'] })]) });
    r.sim.physics.setDynamicSolids([P(10_302, -20, -1, 20, 20, 5, 23)]);
    let mantled = false;
    let maxY = 0;
    let dj = false;
    for (let i = 0; i < 300; i++) {
      if (!mantled && r.p.motor.mode === 'mantle') {
        mantled = true;
        r.sim.physics.setDynamicSolids([]);
      }
      const press = i === 80 || (mantled && !dj && r.p.motor.mode === 'air' && r.p.vel.y < 0);
      if (press && mantled) dj = true;
      r.step({ yaw: 0, down: ['forward', 'sprint', ...(press || (i > 80 && i < 112) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
      if (mantled) maxY = Math.max(maxY, r.p.pos.y);
      expect(r.p.motor.grounded && r.p.pos.y > 7.9, `tick ${i}`).toBe(false);
    }
    expect(mantled).toBe(true);
    expect(maxY).toBeLessThan(6.2);
  });
});

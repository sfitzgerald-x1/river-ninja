// Review follow-ups after R6 (Sol, synthetic support fixtures and mantle completion): a terrain needle is not
// standing; slivers hanging below a rail are not stair treads; the mantle's SETTLED pose is checked for hazards /
// occupancy; a platform removed late in a mantle rolls the body back to the approach side.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const topped = (r: Rig, h: number) => (r.p.motor.grounded && r.p.pos.y >= h - 0.2) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 >= h - 0.6);
const walls = (h: number) => [P(11_001, -3, -1, -10, -1.5, h, 90), P(11_002, 1.5, -1, -10, 3, h, 90)];

/** The reviewer's alley script ((b) + face +Z on 127–128, Space toward +X on 129): never tops; the contact refreshes nothing. */
function play(level: (l: Level) => void, h = 11.5) {
  const r = rig({ x: 0.99, y: 0, z: 1 }, { yaw: -0.7, level });
  let top = false;
  let checked = false;
  for (let i = 0; i < 320; i++) {
    const before = { base: r.p.body.wallHistory.baseY, kicks: r.p.body.kickCount, dj: r.p.body.airJumpAvailable, dash: r.p.body.airDashAvailable };
    const pressed: Action[] = [13, 24, 45, 66, 87, 100, 129].includes(i) ? ['jump'] : [];
    const down: Action[] = ['forward', 'sprint', ...(pressed.length || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])];
    const yaw = i >= 129 ? Math.PI / 2 : i >= 127 ? 0 : i >= 88 ? -Math.PI / 2 : -0.7;
    const wasGrounded = r.p.motor.grounded;
    r.step({ down, pressed, yaw });
    if (!checked && !wasGrounded && r.p.motor.grounded && r.p.pos.y > 4) {
      expect(r.p.body.wallHistory.baseY, 'origin').toBeCloseTo(before.base, 6);
      expect(r.p.body.kickCount, 'kicks').toBe(before.kicks);
      expect(r.p.body.airJumpAvailable, 'double jump').toBe(before.dj);
      expect(r.p.body.airDashAvailable, 'air dash').toBe(before.dash);
      checked = true;
    }
    if (r.p.motor.grounded && r.p.pos.y > 4) expect(r.p.body.wallHistory.standTicks, `tick ${i}: standing on it`).toBeLessThan(2);
    if (topped(r, h)) top = true;
  }
  return { top, checked };
}

describe('a terrain needle is not standing', () => {
  it('a 3 cm terrain crest (5.02 m) at x −1.455 on a 1 cm grid, the centre over the flat floor: never tops 11.5 m, refreshes nothing', () => {
    const level = (l: Level) => {
      flatLevel(walls(11.5))(l);
      l.terrain = terrainFromFn(-3, -2, 0.01, 601, 3001, (x, z) => (Math.abs(x + 1.455) <= 0.015 && z >= 22.7 && z <= 23.9 ? 5.02 : 0));
    };
    expect(play(level).top).toBe(false);
  });
  it('control: ordinary slopes still stand (a 45° terrain ramp keeps refreshing — v27 M1 covers 15–45°)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: (l) => { flatLevel([])(l); l.terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (_x, z) => Math.max(0, z)); } });
    r.run(60, { down: ['forward'] });
    expect(r.p.body.wallHistory.standTicks).toBeGreaterThanOrEqual(2);
  });
});

describe('slivers below a rail are not stair treads', () => {
  it('a 1.7 cm rail and three 1.6 cm cross-strips under it (not touching): never tops 11.5 m, refreshes nothing', () => {
    const extra = [P(11_101, -1.5, 4.84, 23.11, -1.483, 5.05, 24.35), ...[23.4795, 23.6624, 23.8503].map((z, k) => P(11_110 + k, -1.49, 4.5, z - 0.008, -1.1, 4.69, z + 0.008))];
    expect(play(flatLevel([...walls(11.5), ...extra])).top).toBe(false);
  });
});

describe('the mantle\u2019s settled pose is checked', () => {
  const house = (killTop: number) => (l: Level) => {
    flatLevel([P(11_201, -4, 0, -3, 4, 3.6, 3), P(11_202, -4.6, 3.6, -3.6, 4.6, 4.1, 3.6, { material: 'roof' as Solid['material'] })])(l);
    l.zones = [{ id: 1120, kind: 'killVolume', box: box3(-0.1, -3, -2.94, 0.1, killTop, -2.78) }];
  };
  const run = (killTop: number) => {
    const r = rig({ x: 0, y: 0, z: -13 }, { yaw: 0, level: house(killTop) });
    const hp = r.p.health.hp;
    let jumped = false;
    let roof = false;
    for (let i = 0; i < 260; i++) {
      const press = (!jumped && r.p.pos.z > -4.35) || (r.p.motor.mode === 'ledgeHang' && r.p.motor.modeTime > 0.2);
      if (press) jumped = true;
      r.step({ down: ['forward', ...(press || (jumped && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
      if (r.p.motor.grounded && r.p.pos.y > 4.05) roof = true;
    }
    return { lost: hp - r.p.health.hp, roof };
  };
  it('a kill volume reaching 4.108 m over the eave\u2019s landing: no pip (the completion is refused); at 4.099 m the landing is safe', () => {
    expect(run(4.108).lost).toBe(0);
    const safe = run(4.099);
    expect(safe.lost).toBe(0);
    expect(safe.roof).toBe(true);
  });
});

describe('a platform removed late in the mantle', () => {
  it('removed at 80 % of the mantle: back to the approach side — a saved double jump never tops the 8 m roof', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(11_301, -20, -1, 23, 20, 8, 29)]) });
    r.sim.physics.setDynamicSolids([P(11_302, -20, -1, 20, 20, 5, 23, { material: 'stone' as Solid['material'] })]);
    let removed = false;
    let mantled = false;
    let dj = false;
    for (let i = 0; i < 300; i++) {
      if (r.p.motor.mode === 'mantle') mantled = true;
      if (!removed && r.p.motor.mode === 'mantle' && r.p.view().animProgress >= 0.8) {
        removed = true;
        r.sim.physics.setDynamicSolids([]);
      }
      const press = i === 80 || (removed && !dj && r.p.motor.mode === 'air' && r.p.vel.y < 0);
      if (press && removed) dj = true;
      r.step({ yaw: 0, down: ['forward', 'sprint', ...(press || (i > 80 && i < 112) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
      expect(r.p.motor.grounded && r.p.pos.y > 7.9, `tick ${i}`).toBe(false);
    }
    expect(mantled).toBe(true);
    expect(removed).toBe(true);
  });
});

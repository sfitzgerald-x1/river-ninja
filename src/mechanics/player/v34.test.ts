// R8c (Sol review of R8): a fine heightfield is judged CELL by cell (five samples of a 5 cm block could all hit ridge
// tops with floor between them), and the mantle rollback's last resort never places the player at a rejected pose.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const topped = (r: Rig, h: number) => (r.p.motor.grounded && r.p.pos.y >= h - 0.2) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 >= h - 0.6);
const walls = (h: number) => [P(11_001, -3, -1, -10, -1.5, h, 90), P(11_002, 1.5, -1, -10, 3, h, 90)];
/** The reviewer's alley script ((b) + face +Z on 127–128, Space toward +X on 129): never tops; never standing up there. */
function play(level: (l: Level) => void, h: number) {
  const r = rig({ x: 0.99, y: 0, z: 1 }, { yaw: -0.7, level });
  let top = false;
  for (let i = 0; i < 320; i++) {
    const pressed: Action[] = [13, 24, 45, 66, 87, 100, 129].includes(i) ? ['jump'] : [];
    const down: Action[] = ['forward', 'sprint', ...(pressed.length || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])];
    const yaw = i >= 129 ? Math.PI / 2 : i >= 127 ? 0 : i >= 88 ? -Math.PI / 2 : -0.7;
    r.step({ down, pressed, yaw });
    if (r.p.motor.grounded && r.p.pos.y > 4) expect(r.p.body.wallHistory.standTicks, `tick ${i}: standing up there (y ${r.p.pos.y.toFixed(3)})`).toBeLessThan(2);
    if (topped(r, h)) top = true;
  }
  return top;
}

describe('R8c: fine terrain is judged cell by cell', () => {
  for (const cell of [0.005, 0.0025])
    it(`the 1.7 cm toe rail + 4.72 m terrain NODES every 2.5 cm across x [−1.499, −1.349] (floor between), z [23.06, 24.43], on a ${cell * 1000} mm grid: never standing up there, never tops 11.5 m`, () => {
      const every = Math.round(0.025 / cell);
      const ox = -2.499;
      const level = (l: Level) => {
        flatLevel([...walls(11.5), P(11_801, -1.5, 4.84, 23.11, -1.483, 5.05, 24.35)])(l);
        const cols = Math.round(1.4 / cell) + 1;
        const rows = Math.round(1.6 / cell) + 1;
        l.terrain = terrainFromFn(ox, 22.9, cell, cols, rows, (x, z) => {
          if (z < 23.06 || z > 24.43 || x < -1.499 - 1e-6 || x > -1.349 + 1e-6) return 0;
          const i = Math.round((x - ox) / cell);
          return i % every === 0 ? 4.72 : 0;
        });
      };
      expect(play(level, 11.5)).toBe(false);
    });
  it('standing still on five 3.5 mm diagonal ridges (5 mm grid, x − z ∈ {−0.1, −0.05, 0, 0.05, 0.1}, 5.02 m): never standing', () => {
    const level = (l: Level) => {
      flatLevel([])(l);
      l.terrain = terrainFromFn(-0.9, -0.9, 0.005, 361, 361, (x, z) => ([-0.1, -0.05, 0, 0.05, 0.1].some((c) => Math.abs(x - z - c) <= 0.0035) ? 5.02 : 0));
    };
    const r = rig({ x: 0, y: 5.03, z: 0 }, { yaw: 0, settle: 0, level });
    const m = r.p.body as unknown as { standable(p: { x: number; y: number; z: number }): boolean };
    for (let i = 0; i < 30; i++) {
      r.step({});
      if (r.p.pos.y > 4.9) expect(m.standable(r.p.pos), `tick ${i}`).toBe(false);
    }
  });
});

describe('R8c: the rollback never places the player at a rejected pose', () => {
  /** The terrace: a dynamic 5 m platform before an 8 m roof; on the completion tick the platform goes and the ground
   *  around is covered (no low return candidate is free); the designer spawn is on a 12 m deck (beyond the height cap). */
  function run(spawnHazard: boolean) {
    const r = rig({ x: 0, y: 0, z: 0 }, {
      yaw: 0,
      level: (l) => {
        flatLevel([P(11_901, -20, -1, 23, 20, 8, 29), P(11_902, 28, -1, -2, 32, 12, 2)])(l);
        l.spawns.player = { x: 30, y: 12.01, z: 0 };
        l.checkpoints = [];
        if (spawnHazard) l.zones = [{ id: 993, kind: 'killVolume', box: box3(29, 11.9, -1, 31, 14, 1) } as never];
      },
    });
    r.sim.physics.setDynamicSolids([P(11_903, -20, -1, 20, 20, 5, 23, { material: 'stone' as Solid['material'] })]);
    const m = r.p.body as unknown as { modeTime: number; mantleDur: number; mantlePath: { x: number; y: number; z: number }[] };
    let done = false;
    let maxAfter = -Infinity;
    let maxJump = 0;
    let nearSpawn = false;
    let prev = { ...r.p.pos };
    const hp0 = r.p.hud().hp;
    for (let i = 0; i < 240; i++) {
      if (!done && r.p.motor.mode === 'mantle' && m.modeTime + 1 / 60 >= m.mantleDur - 1e-9) {
        done = true;
        // the platform goes; everything low around the approach is covered
        r.sim.physics.setDynamicSolids([P(11_904, -40, -1, -40, 40, 4.9, 22.75)]);
      }
      r.step({ yaw: 0, down: ['forward', 'sprint', ...(i === 80 || (i > 80 && i < 112) ? (['jump'] as Action[]) : [])], pressed: i === 80 ? ['jump'] : [] });
      if (done) {
        maxAfter = Math.max(maxAfter, r.p.pos.y);
        maxJump = Math.max(maxJump, Math.hypot(r.p.pos.x - prev.x, r.p.pos.y - prev.y, r.p.pos.z - prev.z));
        if (Math.hypot(r.p.pos.x - 30, r.p.pos.z) < 3) nearSpawn = true;
      }
      prev = { ...r.p.pos };
    }
    expect(done).toBe(true);
    return { maxAfter, maxJump, nearSpawn, hpLost: hp0 - r.p.hud().hp };
  }
  it('no valid candidate within the cap: the mantle ends as a fall from the current pose — never placed on the 12 m spawn deck', () => {
    const o = run(false);
    expect(o.nearSpawn).toBe(false);
    expect(o.maxJump, 'no relocation: every step moves < 0.5 m').toBeLessThan(0.5);
  });
  it('… with a kill volume at the spawn: no pip, never there', () => {
    const o = run(true);
    expect(o.hpLost).toBe(0);
    expect(o.nearSpawn).toBe(false);
    expect(o.maxJump).toBeLessThan(0.5);
  });
});

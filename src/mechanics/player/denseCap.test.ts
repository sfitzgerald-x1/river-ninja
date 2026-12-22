// DENSE GROWTH × SLIDE-TOP (#470): the growth's limit never holds him on a flagged top, and a Phase step shortened by the
// growth never ends on one.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid, Zone } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { denseDepth } from '../shared/growth';
import { onCapAt } from '../shared/kinematics';
import { createPlayer, type Player } from './index';
import { phaseKit } from './jumpkit';
import { inp } from './testkit';

function world(dense: boolean, phase: boolean, solids: Solid[]): { sim: Sim; p: Player } {
  const L: Level = makeTestLevel();
  L.solids.length = 0;
  L.spawns.enemies = [];
  const loose = L as unknown as Record<string, unknown>;
  for (const k of ['rivers', 'forts', 'checkpoints']) if (Array.isArray(loose[k])) loose[k] = [];
  L.terrain = terrainFromFn(-30, -40, 2, 31, 101, () => 0);
  L.zones = dense ? [{ id: 1, kind: 'thicket' as const, box: box3(-20, -1, 0, 20, 6, 82), dense: true } as Zone] : [];
  L.solids.push(...solids);
  const sim = new Sim(L), p = createPlayer({ spawn: { x: -14, y: 0, z: 30 }, yaw: 0, combat: phase ? phaseKit() : createCombatKit().combat });
  sim.add(p);
  return { sim, p };
}
/** In the air at (x, y, z), at rest, with no air moves left. */
function putOn(p: Player, x: number, y: number, z: number): void {
  const m = p.body as unknown as { pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number }; yaw: number; grounded: boolean; airJumpAvailable: boolean; airDashAvailable: boolean; setMode(mode: string): void };
  Object.assign(m.pos, { x, y, z });
  Object.assign(m.vel, { x: 0, y: 0, z: 0 });
  m.yaw = 0;
  m.grounded = m.airJumpAvailable = m.airDashAvailable = false;
  m.setMode('air');
}
const CAPS = [
  { name: 'a 3 m wall, 0.6 m thick', box: box3(-6, 0, 29.7, 6, 3, 30.3) },
  { name: 'a 3 m pier, 1.8 m square', box: box3(-0.9, 0, 29.1, 0.9, 3, 30.9) },
  { name: 'a 3 m block, 4 m square', box: box3(-2, 0, 28, 2, 3, 32) },
];
const KEYS: [string, Action[]][] = [['no keys', []], ['sprint held', ['forward', 'sprint']], ['crouched', ['forward', 'sneak']]];

describe('dense growth over flagged tops', () => {
  for (const c of CAPS) it(`${c.name}: he comes off it inside the growth as he does outside, never grounded on it`, () => {
    for (const [keys, down] of KEYS) {
      const rows: string[] = [];
      for (const [fx, fz] of [[0.5, 0.5], [0.15, 0.5], [0.5, 0.2], [0.8, 0.8]]) {
        const off = (dense: boolean) => {
          const w = world(dense, false, [{ id: 9, box: c.box, material: 'stone', slideTop: true } as Solid]);
          for (let k = 0; k < 60; k++) w.sim.step(inp({}), FIXED_DT);
          const { min, max } = c.box;
          putOn(w.p, min.x + (max.x - min.x) * fx, 3.3, min.z + (max.z - min.z) * fz);
          let touched = 0;
          for (let k = 0; k < 240; k++) {
            w.sim.step(inp({ down }), FIXED_DT);
            const q = w.p.pos;
            if (k < 3) expect(denseDepth(w.sim, q) > 2.5).toBe(dense);
            const over = q.x > min.x && q.x < max.x && q.z > min.z && q.z < max.z && q.y > 2.9;
            if (over && q.y < 3.05) touched++;
            if (over) expect(w.p.motor.grounded, `${keys}: grounded on it at tick ${k}`).toBe(false);
            expect(w.sim.physics.isFree(w.p.bounds())).toBe(true);
            if (w.p.motor.grounded && q.y < 0.05) return { t: k * FIXED_DT, touched };
          }
          return { t: Infinity, touched };
        };
        const a = off(true), b = off(false);
        rows.push(`${a.t.toFixed(2)} / ${b.t.toFixed(2)}`);
        if (!down.length) expect(a.touched, 'he did come down on it').toBeGreaterThan(0); // (with a key held he can run clear of the thin wall first)
        expect(b.t).toBeLessThan(2.5);
        expect(a.t).toBeLessThan(2.5);
      }
      console.log(`DENSECAP ${c.name}, ${keys}: s to the floor, inside / outside, from four places: ${rows.join(', ')}`);
    }
  });
  it('a Phase step that would end over a flagged chip in the growth ends clear of it; the same chip unflagged moves nothing', () => {
    const go = (chip: 'flagged' | 'plain' | null) => {
      const w = world(true, true, chip ? [{ id: 9, box: box3(-0.4, 0, 32.9, 0.4, 0.025, 33.7), material: 'stone', ...(chip === 'flagged' ? { slideTop: true } : {}) } as Solid] : []);
      w.p.respawn({ x: 0, y: 0, z: 30 }, w.sim.context(emptyInput(), FIXED_DT));
      (w.p.body as unknown as { yaw: number }).yaw = 0;
      for (let k = 0; k < 4; k++) w.sim.step(inp({}), FIXED_DT);
      w.sim.step(inp({ down: ['forward', 'ability3' as Action], pressed: ['ability3' as Action] }), FIXED_DT);
      return { z: w.p.pos.z, on: onCapAt(w.sim.physics, w.p.pos.x, w.p.pos.y, w.p.pos.z, 0.35, 1.7) };
    };
    const clear = go(null), plain = go('plain'), cap = go('flagged');
    console.log(`DENSECAP a Phase step from z 30: clear ground ${clear.z.toFixed(2)}, plain chip ${plain.z.toFixed(2)}, flagged chip ${cap.z.toFixed(2)} (on it: ${cap.on})`);
    expect(clear.z).toBeGreaterThan(33);
    expect(plain.z).toBeCloseTo(clear.z, 1);
    expect(cap.on).toBe(false);
    expect(Math.abs(cap.z - clear.z)).toBeGreaterThan(0.2);
  });
});

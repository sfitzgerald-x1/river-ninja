// M-CRASH (level review of the ascent): Motor.tryVault read an EMPTY mantlePath — tryMantle runs the move's first step at
// once, and a vault onto a rail end with no support under the landing aborts on that step (clearing the route), after
// which the speed-vault timing indexed path[0] and threw, killing the game loop. The fixture is the exact geometry around
// the A1 east crate deck of buildAscent(1) (origin/rn/world @ f89488e: 25 solids, the 2 m terrain grid, 2 zones).
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import fx from './fixtures/ascentA1.json';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const level = (l: Level) => {
  flatLevel(fx.solids as never)(l);
  l.terrain = { ...fx.terrain } as never;
  l.zones = fx.zones as never;
  l.bounds = { min: { x: -16, y: -50, z: -162 }, max: { x: 40, y: 100, z: -134 } };
};

describe('M-CRASH: an empty mantle route never crashes the motor', () => {
  it('the reviewer’s replay on the A1 east crate deck: 240 steps of W + sprint, Space at 19 / 46 / 67 / 100 (held 18), yaw + 1.59312 from 98 — no throw, every pose finite', () => {
    const yaw0 = 0.91386;
    const r = rig({ x: -6.92175, y: 10.22, z: -151.20208 }, { yaw: yaw0, settle: 0, level });
    for (let i = 0; i < 6; i++) r.step({ yaw: yaw0 });
    const presses = [19, 46, 67, 100];
    for (let i = 0; i < 240; i++) {
      const yaw = i >= 98 ? yaw0 + 1.59312 : yaw0;
      const held = presses.some((s) => i >= s && i < s + 18);
      expect(() => r.step({ yaw, down: ['forward', 'sprint', ...(held ? (['jump'] as Action[]) : [])], pressed: presses.includes(i) ? ['jump'] : [] }), `step ${i}`).not.toThrow();
      expect(Number.isFinite(r.p.pos.x + r.p.pos.y + r.p.pos.z), `step ${i}`).toBe(true);
      if (r.p.motor.mode === 'mantle') expect((r.p.body as unknown as { mantlePath: unknown[] }).mantlePath.length).toBeGreaterThanOrEqual(2);
    }
  });
  it('the same with the Shift key (dodge held → sprint) and with run speed: no throw', () => {
    for (const keys of [['forward', 'dodge'], ['forward']] as Action[][]) {
      const yaw0 = 0.91386;
      const r = rig({ x: -6.92175, y: 10.22, z: -151.20208 }, { yaw: yaw0, settle: 0, level });
      for (let i = 0; i < 6; i++) r.step({ yaw: yaw0 });
      for (let i = 0; i < 240; i++) {
        const yaw = i >= 98 ? yaw0 + 1.59312 : yaw0;
        const held = [19, 46, 67, 100].some((s) => i >= s && i < s + 18);
        expect(() => r.step({ yaw, down: [...keys, ...(held ? (['jump'] as Action[]) : [])], pressed: [19, 46, 67, 100].includes(i) ? ['jump'] : [] }), `step ${i}`).not.toThrow();
      }
    }
  });
});

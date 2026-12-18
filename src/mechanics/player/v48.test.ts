// M-OVERLAP (the level reviewer's containment bug): a body that STARTS inside a solid must end BESIDE it — never on top.
// The lift was core's: moveAndCollide's axis sweep "resolved" a solid the body was already inside against the face
// ahead of the move (2 m behind the body for a 6.4 m-wide gate leaf), then the terrain bank it landed in lifted it onto
// its surface. The fix is core's (the captain lands it): depenetrate along the shortest horizontal way first, and never
// treat an already-overlapped solid as a hit. These tests arm themselves once core has it.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { MOVE } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { BODY_R } from './motor';
import { inp, rig } from './testkit';

const CORE_FIXED = typeof (PhysicsWorld.prototype as unknown as { depenetrate?: unknown }).depenetrate === 'function';
const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'wood', ...extra });
/** Each fixture: its solids, the overlapped solid's top, and the start (centre 0.15 m before the face at z 0: the body
 *  overlaps it by 0.2 m). A terrain bank rises beside the gate (as at the ascent's temple stairs). */
const FIXTURES: Record<string, { solids: Solid[]; top: number; start: { x: number; z: number } }> = {
  'thin panel 0.6 m': { solids: [S(1, -3.2, 0, 0, 3.2, 8, 0.6)], top: 8, start: { x: 0, z: -0.15 } },
  'thick wall 2 m': { solids: [S(2, -3.2, 0, 0, 3.2, 8, 2)], top: 8, start: { x: 0, z: -0.15 } },
  'gate (leaf, posts, lintel)': {
    solids: [S(3, -3.2, 0.1, 0, 3.2, 7.3, 0.6), S(4, -4.2, 0, 0, -3.2, 7.3, 0.6), S(5, 3.2, 0, 0, 4.2, 7.3, 0.6), S(6, -4.2, 7.3, 0, 4.2, 8.3, 0.6)],
    top: 8.3,
    start: { x: 1.7, z: -0.15 },
  },
  'post 0.5 m': { solids: [S(7, -0.25, 0, 0, 0.25, 8, 0.5)], top: 8, start: { x: 0, z: -0.15 } },
  'round solid r 0.5': { solids: [S(8, -0.5, 0, 0, 0.5, 8, 1, { shape: 'cylinder' })], top: 8, start: { x: 0, z: -0.15 } },
};
const bank = (base: (l: Level) => void) => (l: Level) => {
  base(l);
  l.terrain = terrainFromFn(-60, -60, 1, 121, 121, (x) => (x < -4.5 ? Math.min(12, (-4.5 - x) * 3) : 0));
};
const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
const seam = (first: Partial<MotorDirective>): PlayerCombatModule & { n: number } => {
  const m = {
    n: 0,
    update: (): MotorDirective => ({ ...FREE, ...(m.n++ === 0 ? first : {}) }) as MotorDirective,
    interrupt: () => {},
    hud: HUD,
  };
  return m;
};
const INPUTS: [string, Action[], Action[]][] = [
  ['standing', [], []],
  ['walking forward', ['forward'], []],
  ['walking back', ['back'], []],
  ['walking left', ['left'], []],
  ['walking right', ['right'], []],
  ['jumping', ['jump'], ['jump']],
  ['a dodge', ['forward', 'dodge'], ['dodge']],
];

describe.skipIf(!CORE_FIXED)('M-OVERLAP: a body starting 0.2 m inside a solid ends beside it, never on top', () => {
  for (const [name, f] of Object.entries(FIXTURES))
    for (const [what, down, pressed] of [...INPUTS, ['an air dash', ['jump'], ['jump']] as [string, Action[], Action[]], ['a Phase step', [], []] as [string, Action[], Action[]]])
      it(`${name}: ${what} on the first tick`, () => {
        const combat = what === 'a Phase step' ? seam({ phaseStep: { x: 0, z: 1 } } as never) : undefined;
        const r = rig({ x: f.start.x, y: 0, z: f.start.z }, { yaw: 0, settle: 0, combat, level: bank(flatLevel(f.solids)) } as never);
        const y0 = r.p.pos.y;
        r.step({ yaw: 0, down, pressed });
        if (what === 'an air dash') r.step({ yaw: 0, down: ['forward', 'dodge'], pressed: ['dodge'] });
        r.run(2, { yaw: 0, down });
        // beside it: within 1 m in plan, feet within stepHeight of the start
        expect(Math.hypot(r.p.pos.x - f.start.x, r.p.pos.z - f.start.z), `plan ${JSON.stringify(r.p.pos)}`).toBeLessThanOrEqual(1);
        if (!['jumping', 'an air dash'].includes(what)) expect(Math.abs(r.p.pos.y - y0), `feet ${r.p.pos.y}`).toBeLessThanOrEqual(MOVE.stepHeight);
        // and never on (or near) its top over the next second — and on the NEAR side (core #204: a body is pushed out
        // only toward the side its centre is on): a box's near face is z 0, so the body stays at z ≤ −BODY_R; a round
        // solid's centre is at z 0.5, so the body's centre stays at z ≤ 0
        const nearMax = f.solids[0].shape === 'cylinder' ? 0 : -BODY_R + 0.01;
        for (let i = 0; i < 60; i++) {
          r.step({ yaw: 0, down });
          expect(r.p.pos.y, `t${i} ${JSON.stringify(r.p.pos)}`).toBeLessThan(f.top - 1);
          expect(r.p.pos.z, `near side t${i} ${JSON.stringify(r.p.pos)}`).toBeLessThanOrEqual(nearMax);
        }
      });
  it('a RESUME pose 0.2 m inside a panel: respawn() then the first ticks put him beside it; 0.3 m below the terrain: onto its surface', () => {
    const f = FIXTURES['thin panel 0.6 m'];
    const r = rig({ x: 0, y: 0, z: -3 }, { yaw: 0, settle: 0, level: bank(flatLevel(f.solids)) } as never);
    const ctx = () => r.sim.context(inp({}), 1 / 60);
    r.p.respawn({ x: 0, y: 0, z: -0.15 }, ctx());
    r.run(3, { yaw: 0 });
    expect(Math.hypot(r.p.pos.x, r.p.pos.z + 0.15)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.p.pos.y)).toBeLessThanOrEqual(MOVE.stepHeight);
    // on the bank's flat top (terrain y = 12): a pose 0.3 m under it
    r.p.respawn({ x: -20, y: 11.7, z: -10 }, ctx());
    r.run(3, { yaw: 0 });
    expect(r.p.pos.y).toBeGreaterThan(11.95);
    expect(r.p.pos.y).toBeLessThan(12 + 0.05);
  });
  it('the ascent repro, as a fixture: a gate between a temple stair and a terrain bank — never above the lintel', () => {
    const f = FIXTURES['gate (leaf, posts, lintel)'];
    const r = rig({ x: f.start.x, y: 0, z: f.start.z }, { yaw: 0, settle: 0, level: bank(flatLevel(f.solids)) } as never);
    for (let i = 0; i < 120; i++) {
      r.step({ yaw: Math.PI / 2, down: i < 60 ? ['forward'] : ['forward', 'jump'], pressed: i === 60 ? ['jump'] : [] });
      expect(r.p.pos.y).toBeLessThan(f.top);
    }
  });
});

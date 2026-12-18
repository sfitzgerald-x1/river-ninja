// Movement v2.1 follow-up: no ledge grab from a ground-started along-run on a CLIMBABLE wall (lead ruling, item 5), and
// steep-terrain behaviour (core slope fix d591e43: sustained climbing of terrain steeper than MAX_WALK_SLOPE_DEG is
// blocked — the 55° / 70° cases depend on it and run only where core blocks a 60° slope).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { MotorMode } from '../shared/player';
import { onTop, rig, type InputSpec, type Rig, coreBlocksClimb } from './testkit';

const flat = (solids: Solid[]) => (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};

// ================================================================================================= item 5
describe('item 5: a grounded player is never lifted onto a CLIMBABLE wall without Space', () => {
  const wall = (h: number, climbable: boolean): Solid => ({ id: 1200, box: box3(-40, 0, 10, 40, h, 11), material: 'stone', climbable });
  /** Sprint at the wall (face z 10) `deg` off its normal; optional Space once the along-run has started. */
  function glance(h: number, climbable: boolean, deg: number, space: boolean) {
    const yaw = (deg * Math.PI) / 180;
    const r = rig({ x: -10, y: 0, z: 2 }, { yaw, level: flat([wall(h, climbable)]) });
    const seen: MotorMode[] = [];
    let onTopOnce = false;
    let pressed = false;
    for (let i = 0; i < 240; i++) {
      const press = space && !pressed && r.p.motor.mode === 'wallRun';
      if (press) pressed = true;
      r.step(press ? { down: ['forward', 'sprint', 'jump'], pressed: ['jump'], yaw } : pressed ? { down: ['forward', 'sprint', 'jump'], yaw } : { down: ['forward', 'sprint'], yaw });
      if (seen.at(-1) !== r.p.motor.mode) seen.push(r.p.motor.mode);
      if (onTop(r, h, (s) => s.id === 1200)) onTopOnce = true;
    }
    return { r, seen, onTopOnce };
  }
  for (const h of [1.6, 1.8, 2.0, 2.3, 2.6])
    for (const deg of [35, 45, 60]) {
      it(`climbable ${h} m wall, grounded sprint ${deg}° off the normal: runs along and comes back down — never ledgeHang / mantle`, () => {
        const { seen, onTopOnce } = glance(h, true, deg, false);
        expect(seen).toContain('wallRun');
        expect(seen).not.toContain('ledgeHang');
        expect(seen).not.toContain('mantle');
        expect(onTopOnce).toBe(false);
      });
      it(`plain ${h} m wall, grounded sprint ${deg}° off the normal: along-run → ledge hang → mantle → on top (unchanged)`, () => {
        const { onTopOnce, seen } = glance(h, false, deg, false);
        expect(onTopOnce, seen.join('>')).toBe(true);
      });
      it(`climbable ${h} m wall, ${deg}° with Space pressed during the run: a KICK away (v3.1, plan §10.4) — no ledge grab from it`, () => {
        const { r, seen } = glance(h, true, deg, true);
        expect(r.events('jump').some((e) => e.kind === 'wall'), seen.join('>')).toBe(true);
        expect(seen).not.toContain('ledgeHang');
      });
    }
  for (const climbable of [true, false])
    it(`vault height unchanged (${climbable ? 'climbable' : 'plain'} 1.0 m wall, head-on sprint): vaults over`, () => {
      const r = rig({ x: 0, y: 0, z: 2 }, { level: flat([{ id: 1201, box: box3(-40, 0, 10, 40, 1, 10.5), material: 'stone', climbable }]) });
      let vaulted = false;
      for (let i = 0; i < 120; i++) {
        r.step({ down: ['forward', 'sprint'] });
        if (r.p.motor.mode === 'mantle') vaulted = true;
      }
      expect(vaulted).toBe(true);
      expect(r.p.pos.z).toBeGreaterThan(11);
    });
});

// ================================================================================================= steep terrain
/** Terrain flat to z 10, then rising at `deg` (capped at 12 m). */
const slope = (deg: number) => (l: Level) => {
  const g = Math.tan((deg * Math.PI) / 180);
  l.terrain = terrainFromFn(-30, -10, 0.25, 241, 161, (_x, z) => (z < 10 ? 0 : Math.min(12, (z - 10) * g)));
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const INPUTS: [string, (i: number) => InputSpec][] = [
  ['walk', () => ({ move: { x: 0, y: 0.4 } })],
  ['sprint', () => ({ down: ['forward', 'sprint'] })],
  ['slide', (i) => (i === 45 ? { down: ['forward', 'sprint', 'sneak'], pressed: ['sneak'] } : { down: ['forward', 'sprint'] })],
];
function driveAt(deg: number, input: (i: number) => InputSpec, steps = 240, z0 = 0) {
  const r: Rig = rig({ x: 0, y: 0, z: z0 }, { level: slope(deg) });
  let peak = 0;
  let flips = 0;
  let invalid = 0;
  let maxZ = -Infinity;
  let prevGrounded = true;
  for (let i = 0; i < steps; i++) {
    r.step(input(i));
    peak = Math.max(peak, r.p.pos.y);
    maxZ = Math.max(maxZ, r.p.pos.z);
    if (r.p.motor.grounded !== prevGrounded && r.p.pos.z > 9) flips++;
    prevGrounded = r.p.motor.grounded;
    if (!r.sim.physics.isFree(r.p.bounds())) invalid++;
  }
  return { r, peak, flips, invalid, maxZ };
}
/** Does core block sustained climbing of a 60° slope (the d591e43 fix)? */
const CORE_BLOCKS_STEEP = coreBlocksClimb(slope(60), { x: 0, y: 0, z: 7 }, 0); // core only: the motor's own steep rules must not open the gate

describe('steep terrain: 35° and 45° slopes stay walkable', () => {
  for (const deg of [35, 45])
    for (const [name, input] of INPUTS.slice(0, 2))
      it(`${name} up a ${deg}° slope: climbs it, every pose free`, () => {
        const { peak, invalid } = driveAt(deg, input, 300, 7); // start 3 m from the foot of the slope
        expect(invalid).toBe(0);
        expect(peak).toBeGreaterThan(2);
      });
});

describe.skipIf(!CORE_BLOCKS_STEEP)('steep terrain (needs core slope fix d591e43 — skipped while core does not block a 60° slope)', () => {
  for (const deg of [55, 70])
    for (const [name, input] of INPUTS)
      it(`${name} into a ${deg}° slope: blocked cleanly — no gain above 0.5 m, no ground / air flapping, every pose free`, () => {
        const { peak, flips, invalid, maxZ } = driveAt(deg, input, 240, 7); // start 3 m from the foot
        expect(maxZ, 'reached the ramp (a "blocked" test must first prove the body got there)').toBeGreaterThanOrEqual(9.5);
        expect(invalid).toBe(0);
        expect(peak, `peak ${peak.toFixed(2)} m`).toBeLessThanOrEqual(0.5);
        expect(flips, `grounded flips ${flips}`).toBeLessThanOrEqual(2);
      });
});

describe('item 5 (review B1): paired walls — the ledge actually found decides, not the wall being run', () => {
  // a long wall to run along, ending where an adjacent lower ledge (2.5 m) starts — run along the first, reach the second
  for (const [src, dst, allowed] of [
    ['plain', 'climbable', false],
    ['climbable', 'climbable', false],
    ['plain', 'plain', true],
    ['climbable', 'plain', true],
  ] as const)
    it(`ground-started run on a ${src} wall into an adjacent ${dst} ledge, no Space: ${allowed ? 'may hang + mantle onto it' : 'never lifted onto it'}`, () => {
      const solids: Solid[] = [
        { id: 1210, box: box3(-45, 0, 10, 0.5, 8, 11), material: 'stone', climbable: src === 'climbable' },
        { id: 1211, box: box3(0.5, 0, 10, 40, 2.5, 11), material: 'stone', climbable: dst === 'climbable' },
      ];
      const yaw = Math.PI / 4;
      const r = rig({ x: -10, y: 0, z: 2 }, { yaw, level: flat(solids) });
      let ranOn = false;
      let onLedge = false;
      const seen: MotorMode[] = [];
      for (let i = 0; i < 300; i++) {
        r.step({ down: ['forward', 'sprint'], yaw });
        if (seen.at(-1) !== r.p.motor.mode) seen.push(r.p.motor.mode);
        // the run is on the FIRST wall (it spans x ≤ 0.5; the adjacent ledge starts there)
        if (r.p.motor.mode === 'wallRun' && r.p.pos.x + BODY_SIZE.player.radius <= 0.5) ranOn = true;
        if (onTop(r, 2.5, (s) => s.id === 1211)) onLedge = true;
      }
      expect(ranOn, 'reached and ran the first wall').toBe(true);
      expect(onLedge, seen.join('>')).toBe(allowed);
    });
});

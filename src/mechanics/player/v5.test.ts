// Movement v2.1 polish: last-tick jumps at climbable faces (1), the exact-30° boundary in every orientation (2), a
// grounded wader on a steep bank is not charged by the water-column hazard test (3).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { MotorMode } from '../shared/player';
import { rig, type InputSpec, type Rig, onSteepTerrain } from './testkit';

const DT = FIXED_DT;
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

describe('1: a jump pressed on the last tick before impact climbs (no wall run consumes the airtime)', () => {
  const FACE_Z = 10; // a wide climbable wall, face at z 10 (normal −Z)
  const WALL: Solid = { id: 1100, box: box3(-20, 0, FACE_Z, 20, 10, FACE_Z + 2), material: 'stone', climbable: true };
  const cases: [string, InputSpec, number][] = [];
  for (const [gait, input] of [
    ['run', { down: ['forward'] }],
    ['sprint', { down: ['forward', 'sprint'] }],
  ] as [string, InputSpec][])
    for (const c of [0.06, 0.08, 0.1, 0.12, 0.14, 0.17, 0.2]) cases.push([gait, input, c]);
  for (const [gait, input, clearance] of cases)
    it(`${gait}, Space at ${clearance} m clearance: air → climb, never a wall run`, () => {
      const r = rig({ x: 0, y: 0, z: -10 }, { level: flat([WALL]) });
      // run up to speed, then step exactly until the clearance to the face is ≤ `clearance` on the jump tick
      let pressed = false;
      const seen: MotorMode[] = [];
      let prev: MotorMode = 'ground';
      let entry: MotorMode | null = null;
      for (let i = 0; i < 400; i++) {
        const gap = FACE_Z - (r.p.pos.z + 0.35);
        const speed = r.p.body.speedXZ();
        // jump on the tick whose travel (speed · dt) covers the remaining gap, at a gap within ±0.01 of `clearance`
        const now = !pressed && gap <= clearance + 1e-9 && gap > 0;
        const spec: InputSpec = now ? { ...input, down: [...(input.down ?? []), 'jump'], pressed: ['jump'] } : pressed ? { ...input, down: [...(input.down ?? []), 'jump'] } : input;
        if (!pressed && gap - speed * DT > clearance) {
          r.step(input);
          continue;
        }
        if (now) pressed = true;
        prev = r.p.motor.mode;
        r.step(spec);
        if (pressed) seen.push(r.p.motor.mode);
        if (r.p.motor.mode === 'climb') {
          entry = prev;
          break;
        }
        if (pressed && seen.length > 60) break;
      }
      expect(pressed).toBe(true);
      expect(seen).not.toContain('wallRun');
      expect(seen).toContain('climb');
      expect(entry).toBe('air');
    });
});

describe('2: the exact-30° boundary is head-on in every orientation', () => {
  const BLOCK: Solid = { id: 1101, box: box3(-4, 0, -4, 4, 10, 4), material: 'stone', climbable: true }; // 4 faces
  // face normal yaw (direction of the normal) → approach heading = normal + π, ± the off-normal angle
  const FACES: [string, number][] = [
    ['south (−Z)', Math.PI],
    ['north (+Z)', 0],
    ['west (−X)', -Math.PI / 2],
    ['east (+X)', Math.PI / 2],
  ];
  for (const [face, nYaw] of FACES)
    for (const side of [-1, 1])
      for (const deg of [29.99, 30, 30.01])
        it(`${face} face, ${side > 0 ? '+' : '−'}${deg}° off the normal: ${deg <= 30 ? 'grounded sprint stops (no wall run)' : 'grounded sprint may wall-run along'}`, () => {
          const heading = nYaw + Math.PI + side * deg * (Math.PI / 180);
          const nx = Math.sin(nYaw);
          const nz = Math.cos(nYaw);
          // start 9 m out along the approach line through the face centre
          const fc = { x: nx * 4, z: nz * 4 };
          const start = { x: fc.x - Math.sin(heading) * 9, y: 0, z: fc.z - Math.cos(heading) * 9 };
          const r = rig(start, { yaw: heading, level: flat([BLOCK]) });
          let ran = false;
          for (let i = 0; i < 120; i++) {
            r.step({ down: ['forward', 'sprint'], yaw: heading });
            if (r.p.motor.mode === 'wallRun') ran = true;
            expect(r.p.motor.mode).not.toBe('climb');
          }
          if (deg <= 30) expect(ran).toBe(false);
          else expect(ran).toBe(true);
        });
});

describe('3: a grounded wader on a steep bank keeps the plain body-box hazard test', () => {
  // the world's river-mouth shape, moved inside the test level's bounds (z + 280 → z + 40): a river along X at z 50
  // (surface 0) with a very steep south bank at z 40…40.6 — the footprint's high samples carry the body while the
  // centre bed sample is ~1.5 m deep; a height-aware hazard zone (ceiling 1.05 m under the surface)
  const steep = (l: Level) => {
    const h = (z: number) => (z < 40 ? 0.4 : z < 40.6 ? 0.4 - (z - 40) * 3.2 : -1.6);
    l.terrain = terrainFromFn(-40, 0, 0.25, 321, 321, (_x, z) => h(z));
    l.rivers = [{ points: [{ x: -50, y: 50 }, { x: 50, y: 50 }], widths: [20, 20], surfaceY: [0, 0], flow: 0 }];
    l.zones = [{ id: 1102, kind: 'deepWater', box: box3(-30, -5, 40, 30, -1.05, 60) }];
    l.solids = [];
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
  it('walking (7, 35) → (0, 45) into the river (the world repro (7, 265) → (0, 275), shifted): the 73° bank is not ground (v2.2 S1) — the wader slides in; damage only while swimming / sunk, never while grounded', () => {
    const r = rig({ x: 7, y: 0.4, z: 35 }, { level: steep });
    const yaw = Math.atan2(0 - 7, 45 - 35);
    const atDamage: { mode: MotorMode; grounded: boolean }[] = [];
    // the hazard test runs after the motor step, before the return resets the pose: capture the state it judged
    // (v5.0: a water return emits nothing — the motor's reset is where it happens)
    const body = r.p.body as unknown as { reset: (...a: unknown[]) => void };
    const reset0 = body.reset.bind(body);
    body.reset = (...a: unknown[]) => {
      atDamage.push({ mode: r.p.motor.mode, grounded: r.p.motor.grounded });
      reset0(...a);
    };
    let groundedOnSteep = 0;
    for (let i = 0; i < 600 && atDamage.length === 0; i++) {
      r.step({ move: { x: 0, y: 0.35 }, yaw });
      if (r.p.motor.grounded && !r.p.body.groundSolid && onSteepTerrain(r)) groundedOnSteep++;
    }
    expect(groundedOnSteep, 'never grounded on the unwalkable bank').toBe(0);
    expect(atDamage.length, 'sliding into the zoned deep river is the normal hazard result').toBeGreaterThan(0);
    expect(r.events('playerDamaged')).toHaveLength(0);
    for (const d of atDamage) expect(d.mode === 'swim' || !d.grounded, JSON.stringify(d)).toBe(true);
  });
  it('standing GROUNDED with wet feet on a shelf edge over a deep centre sample (centre normal walkable) is never charged', () => {
    // a shallow shelf (bed −0.1) ending in a one-cell drop to the deep bed: the centre stands over the deep flat bed while
    // a back corner of the footprint rests on the shelf — grounded, feet 0.1 m under the surface, centre bed 1.6 m deep
    const shelf = (l: Level) => {
      steep(l);
      // fine grid (5 cm) so the drop is one thin cell and the centre normal 0.3 m beyond it is flat
      l.terrain = terrainFromFn(-10, 30, 0.05, 401, 601, (_x, z) => (z <= 40 ? -0.1 : -1.6));
    };
    const r: Rig = rig({ x: 0, y: -0.1, z: 40.3 }, { level: shelf });
    r.run(5);
    expect(r.p.pos.z, JSON.stringify(r.p.pos)).toBeCloseTo(40.3, 2);
    expect(r.p.motor.grounded).toBe(true);
    const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z)!;
    expect(w).toBeTruthy();
    expect(r.p.pos.y).toBeLessThan(w.surfaceY - 0.02);
    expect(r.sim.physics.groundHeight(r.p.pos.x, r.p.pos.z, r.p.pos.y).y).toBeLessThan(r.p.pos.y - 0.3); // deep centre sample
    r.run(120);
    expect(r.p.motor.grounded).toBe(true);
    expect(r.events('playerDamaged')).toHaveLength(0);
  });
});

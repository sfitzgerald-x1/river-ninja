import { describe, expect, it } from 'vitest';
import type { Level, Solid } from './contract';
import { box3 } from './math';
import { PhysicsWorld, solidOverlaps, type Body } from './physics';
import { terrainFromFn } from './terrain';
import { makeTestLevel } from './testLevel';

const level = (solids: Solid[]): Level => ({
  ...makeTestLevel(),
  terrain: terrainFromFn(-20, -20, 1, 41, 41, () => 0),
  solids,
  zones: [],
  rivers: [],
  bounds: box3(-20, -10, -20, 20, 50, 20),
});
const makeBody = (p: { x: number; y: number; z: number }, radius: number, height: number): Body => ({ pos: { ...p }, vel: { x: 0, y: 0, z: 0 }, radius, height });

const trunk: Solid = { id: 1, box: box3(-0.5, 0, -0.5, 0.5, 8, 0.5), material: 'wood', climbable: true, shape: 'cylinder' };

describe('cylinder solids (round trunks)', () => {
  it('overlap ignores the box corners but catches the round stem', () => {
    // a small box in the corner of the trunk's AABB (outside the inscribed circle r=0.5)
    expect(solidOverlaps(trunk, { min: { x: 0.4, y: 1, z: 0.4 }, max: { x: 0.49, y: 2, z: 0.49 } })).toBe(false);
    expect(solidOverlaps({ ...trunk, shape: 'box' }, { min: { x: 0.4, y: 1, z: 0.4 }, max: { x: 0.49, y: 2, z: 0.49 } })).toBe(true);
    expect(solidOverlaps(trunk, { min: { x: 0.3, y: 1, z: -0.05 }, max: { x: 0.6, y: 2, z: 0.05 } })).toBe(true);
  });

  it('a body walking diagonally at the trunk stops at the bark (not the box corner) and slides around it', () => {
    const w = new PhysicsWorld(level([trunk]));
    const b = makeBody({ x: -3, y: 0, z: -3 }, 0.3, 1.7);
    let minDist = Infinity;
    for (let i = 0; i < 240; i++) {
      b.vel.x = 4 / Math.SQRT2 + 0.05;
      b.vel.z = 4 / Math.SQRT2;
      b.vel.y = 0;
      w.moveAndCollide(b, 1 / 60);
      minDist = Math.min(minDist, Math.hypot(b.pos.x, b.pos.z));
    }
    // box-corner collision would have stopped the body ≥ (0.5 + 0.3)·√2 ≈ 1.13 m from the axis
    expect(minDist).toBeLessThan(1.0);
    // never penetrates the round stem (radius 0.5 + body half-width 0.3, with box-footprint slack)
    expect(minDist).toBeGreaterThan(0.5);
    // and it got past the trunk (slid around instead of sticking)
    expect(b.pos.x + b.pos.z).toBeGreaterThan(2);
  });

  it('raycasts hit the round stem, with a radial normal', () => {
    const w = new PhysicsWorld(level([trunk]));
    const h = w.raycast({ x: -3, y: 1, z: 0 }, { x: 3, y: 1, z: 0 });
    expect(h?.solid?.id).toBe(1);
    expect(h!.point.x).toBeCloseTo(-0.5, 3);
    expect(h!.normal.x).toBeCloseTo(-1, 3);
    // a ray through the AABB corner region misses the cylinder
    expect(w.raycast({ x: -1, y: 1, z: 1.9 }, { x: 1.9, y: 1, z: -1 })?.solid ?? null).toBe(null); // crosses the AABB corner, misses the stem
    expect(w.raycast({ x: 0.2, y: 1, z: -3 }, { x: 0.2, y: 1, z: 3 })?.solid?.id).toBe(1);
  });
});

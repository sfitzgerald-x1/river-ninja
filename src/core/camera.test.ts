import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera, cameraPasses } from './camera';
import type { Level, Solid } from './contract';
import { box3 } from './math';
import { PhysicsWorld } from './physics';
import { terrainFromFn } from './terrain';

// The player stands at the origin and looks along +Z: the lens hangs 6.5 m behind him, over -Z.
const FEET = { x: 0, y: 0, z: 0 };
const at = (z: number, half: number, extra: Partial<Solid> = {}): Solid => ({ id: 1, box: box3(-1.5 - half, 0, z - half, -1.5 + half + 3, 8, z + half), material: 'wood', ...extra });
const trunk = (z: number, half = 0.4, extra: Partial<Solid> = {}): Solid => ({ id: 1, box: box3(-half, 0, z - half, half, 8, z + half), material: 'wood', tag: 'trunk', shape: 'cylinder', ...extra });

function lens(...solids: Solid[]): number { return reach(solids, cameraPasses); }
function reach(solids: Solid[], passes?: (s: Solid) => boolean): number {
  const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: solids.map((s, i) => ({ ...s, id: i + 1 })), zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
  const cam = new ThirdPersonCamera();
  cam.snap(FEET, 0);
  cam.follow(FEET, 1 / 60, physics, { shoulderOffset: 0, passes });
  return Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
}

describe('the camera in a dense wood', () => {
  it('looks past slim trunks, however many stand in the line, and even with the lens inside one', () => {
    expect(lens()).toBeCloseTo(6.5, 6);
    expect(lens(trunk(-0.8))).toBeCloseTo(6.5, 6);
    expect(lens(trunk(-0.8), trunk(-3), trunk(-6.3))).toBeCloseTo(6.5, 6);
  });

  it('stops at a trunk like at anything else unless the game says its renderer melts them (the greybox pages)', () => {
    expect(reach([trunk(-3)])).toBeLessThan(2.6);
    expect(reach([trunk(-3)], cameraPasses)).toBeCloseTo(6.5, 6);
  });

  it('still stops at a wall, also at one behind a trunk', () => {
    const wall = at(-4, 0.25, { material: 'stone' });
    const alone = lens(wall);
    expect(alone).toBeLessThan(4.2);
    expect(lens(trunk(-1.5), wall)).toBeCloseTo(alone, 6);
  });

  it("still stops at a great tree's bole, at bamboo and at wood that is no trunk", () => {
    expect(lens(trunk(-3, 1.2))).toBeLessThan(3);
    expect(lens(trunk(-3, 0.4, { material: 'bamboo' }))).toBeLessThan(4);
    expect(lens(trunk(-3, 0.4, { tag: 'post' }))).toBeLessThan(4);
  });

  it('stops at a slim trunk the renderer cannot melt, and only at that one', () => {
    const grave = trunk(-3);
    const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: [grave, trunk(-1.5, 0.4, { id: 2 })], zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
    const cam = new ThirdPersonCamera();
    cam.snap(FEET, 0);
    cam.follow(FEET, 1 / 60, physics, { shoulderOffset: 0, passes: (s) => cameraPasses(s) && s !== grave });
    const d = Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
    expect(d).toBeLessThan(2.6);
    expect(d).toBeGreaterThan(2);
  });

  it('only the camera passes them: sight lines and other rays still hit a trunk', () => {
    const t = trunk(-3);
    expect(cameraPasses(t)).toBe(true);
    const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: [t], zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
    const a = { x: 0, y: 1.5, z: 0 };
    const b = { x: 0, y: 1.5, z: -6 };
    expect(physics.raycast(a, b)?.solid?.tag).toBe('trunk');
    expect(physics.lineOfSight(a, b)).toBe(false);
    expect(physics.raycast(a, b, cameraPasses)).toBeNull();
  });
});

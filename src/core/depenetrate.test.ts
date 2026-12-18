// M-OVERLAP (Movement's proposal for core): a body that STARTS inside a box solid is pushed out along the shortest
// horizontal way that is free — never onto the solid's top, never metres back to the face "ahead" of its move.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from './contract';
import { box3 } from './math';
import { PhysicsWorld, type Body } from './physics';
import { terrainFromFn } from './terrain';
import { makeTestLevel } from './testLevel';

const level = (solids: Solid[]): Level => ({
  ...makeTestLevel(),
  // a terrain bank beside the gate (as at the ascent's temple stair): x < −4.5 rises 3 m per metre to 12 m
  terrain: terrainFromFn(-50, -50, 1, 101, 101, (x) => (x < -4.5 ? Math.min(12, (-4.5 - x) * 3) : 0)),
  solids,
  zones: [],
  rivers: [],
  bounds: box3(-50, -50, -50, 50, 100, 50),
});
const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'wood', ...extra });
const body = (x: number, z: number, vx: number, vz: number): Body => ({ pos: { x, y: 0.001, z }, vel: { x: vx, y: 0, z: vz }, radius: 0.35, height: 1.7 });

describe('moveAndCollide: a body that starts inside a solid', () => {
  for (const [name, solids] of [
    ['a 6.4 m-wide, 0.6 m-thin gate leaf', [S(1, -3.2, 0, 0, 3.2, 8, 0.6)]],
    ['a 2 m-thick wall', [S(2, -3.2, 0, 0, 3.2, 8, 2)]],
    ['a 0.5 m post', [S(3, -0.25, 0, 0, 0.25, 8, 0.5)]],
  ] as [string, Solid[]][])
    for (const [vx, vz] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [0, 0]])
      it(`${name}, moving (${vx}, ${vz}): out the short way, beside it, on the ground`, () => {
        const w = new PhysicsWorld(level(solids));
        const b = body(0, -0.15, vx, vz); // (the body overlaps the face at z 0 by 0.2 m)
        w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
        expect(Math.hypot(b.pos.x, b.pos.z + 0.15)).toBeLessThan(0.3);
        expect(b.pos.y).toBeLessThan(0.4);
        expect(w.isFree({ min: { x: b.pos.x - 0.35, y: b.pos.y, z: b.pos.z - 0.35 }, max: { x: b.pos.x + 0.35, y: b.pos.y + 1.7, z: b.pos.z + 0.35 } })).toBe(true);
      });
  it('no free way out horizontally (a body in a sealed slot): it stays where it is — never lifted onto the top', () => {
    const w = new PhysicsWorld(level([S(4, -3, 0, -1, 3, 8, 1), S(5, -4, 0, -3, -2, 8, 3), S(6, 2, 0, -3, 4, 8, 3), S(7, -4, 0, -3, 4, 8, -1.2), S(8, -4, 0, 1.2, 4, 8, 3)]));
    const b = body(0, 0, 0.3, 0);
    w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    expect(b.pos.y).toBeLessThan(0.4);
    expect(Math.hypot(b.pos.x, b.pos.z)).toBeLessThan(0.1);
  });
  it('a body that does NOT overlap anything moves exactly as before (no depenetration work)', () => {
    const w = new PhysicsWorld(level([S(1, -3.2, 0, 0, 3.2, 8, 0.6)]));
    const b = body(0, -1, 3, 1);
    w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    expect(b.pos.x).toBeCloseTo(0.05, 9);
    expect(b.pos.z).toBeCloseTo(-1 + 1 / 60, 9);
  });

  it('0.6 m leaf between jambs, ground falling 1:2 toward it, body 0.2 m into its near face: never pushed out the far side', () => {
    const lv: Level = { ...makeTestLevel(), terrain: terrainFromFn(-50, -50, 0.25, 401, 401, (_x, z) => (z < 0 ? -z * 0.5 : 0)),
      solids: [S(1, -3.2, -5, 0, 3.2, 8, 0.6, { material: 'stone', tag: 'seal' } as Partial<Solid>), S(2, -6, -5, -1, -3.2, 8, 1.6, { material: 'stone' }), S(3, 3.2, -5, -1, 6, 8, 1.6, { material: 'stone' })],
      zones: [], rivers: [], bounds: box3(-50, -50, -50, 50, 100, 50) };
    const w = new PhysicsWorld(lv);
    for (const vz of [0, 3, -3]) {
      const b: Body = { pos: { x: 0, y: 0.234, z: -0.15 }, vel: { x: 0, y: 0, z: vz }, radius: 0.35, height: 1.7 };
      for (let k = 0; k < 60; k++) { b.vel.z = vz; b.vel.y = -1; w.moveAndCollide(b, 1 / 60, { wasGrounded: true }); }
      expect(b.pos.z).toBeLessThan(0.3);
      expect(b.pos.y).toBeLessThan(w.terrainHeight(b.pos.x, b.pos.z) + 0.5);
    }
  });

  it('a body left inside a solid (no free exit) cannot walk deeper in or out its far side', () => {
    // boxed in: jambs on both sides and a block behind, so depenetrate finds no free exit and leaves it inside
    const w = new PhysicsWorld(level([S(1, -1, 0, 0, 1, 3, 5), S(2, -3, 0, -2, -1, 3, 7), S(3, 1, 0, -2, 3, 3, 7), S(4, -1, 0, -2, 1, 3, 0)]));
    const b = body(0, 1.0, 0, 6);
    for (let k = 0; k < 120; k++) { b.vel.z = 6; w.moveAndCollide(b, 1 / 60, { wasGrounded: true }); }
    expect(b.pos.z).toBeLessThan(2.5);
  });
});

// Contract #470: core physics never steps up or snaps down onto a slide-off cap (`Solid.slideTop`); it stays an
// ordinary obstacle, and a geometric surface query still returns it (callers looking for footing reject it).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from './contract';
import { box3 } from './math';
import { PhysicsWorld } from './physics';
import { terrainFromFn } from './terrain';

const level = (solids: Solid[]): Level =>
  ({ name: 't', terrain: terrainFromFn(-20, -20, 1, 41, 41, () => 0), solids, zones: [], rivers: [], decor: [], forts: [], checkpoints: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, enemies: [] }, bounds: { min: { x: -20, y: -10, z: -20 }, max: { x: 20, y: 20, z: 20 } } }) as unknown as Level;
const body = (x: number, y: number, z: number, vx = 0) => ({ pos: { x, y, z }, vel: { x: vx, y: 0, z: 0 }, radius: 0.35, height: 1.7 });

describe('core physics and a slide-off cap', () => {
  for (const slideTop of [false, true]) {
    it(`step-up onto a 0.3 m block ${slideTop ? 'FLAGGED: refused (a wall)' : 'plain: taken'}`, () => {
      const ph = new PhysicsWorld(level([{ id: 1, box: box3(1, 0, -2, 3, 0.3, 2), material: 'stone', ...(slideTop ? { slideTop } : {}) } as Solid]));
      const b = body(0, 0, 0, 6);
      for (let k = 0; k < 30; k++) ph.moveAndCollide(b, 1 / 60, { wasGrounded: true, stepHeight: 0.4, snapDown: 0.3 });
      if (slideTop) { expect(b.pos.y).toBeLessThan(0.01); expect(b.pos.x).toBeLessThan(1); }
      else expect(b.pos.y).toBeGreaterThan(0.29);
    });
    it(`snap-down onto a cap 0.2 m below ${slideTop ? 'FLAGGED: refused (and not through it to the floor)' : 'plain: taken'}`, () => {
      const ph = new PhysicsWorld(level([{ id: 1, box: box3(-1, 0, -1, 1, 1, 1), material: 'stone', ...(slideTop ? { slideTop } : {}) } as Solid]));
      const b = body(0, 1.2, 0);
      const c = ph.moveAndCollide(b, 1 / 60, { wasGrounded: true, stepHeight: 0.4, snapDown: 0.3 });
      expect(c.grounded).toBe(!slideTop);
      expect(b.pos.y).toBeGreaterThan(slideTop ? 1.15 : 0.99);
      // (the geometric query still returns the cap and its solid)
      const g = ph.groundHeight(0, 0, 5);
      expect(g.y).toBeCloseTo(1, 5);
      expect(g.solid?.id).toBe(1);
    });
  }
});

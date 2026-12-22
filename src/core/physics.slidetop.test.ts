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
const body = (x: number, y: number, z: number, vx = 0, vy = 0) => ({ pos: { x, y, z }, vel: { x: vx, y: vy, z: 0 }, radius: 0.35, height: 1.7 });
const flag = (on: boolean) => (on ? { slideTop: true } : {});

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

    // ---- the vertical contact is COLLISION, never footing (#470 round 2): `capStop` says what stopped the descent
    const capBox = { id: 1, box: box3(-0.6, 0, -0.6, 0.6, 1, 0.6), material: 'stone' };
    for (const shape of ['box', 'cylinder'] as const) {
      it(`a ${shape} cap: a body dropped onto it (vy −12, step and snap off) ${slideTop ? 'stops on it, NOT grounded, capStop = the cap' : 'is grounded on it'}`, () => {
        const ph = new PhysicsWorld(level([{ ...capBox, shape, ...flag(slideTop) } as Solid]));
        const b = body(0, 1.1, 0, 0, -12);
        const c = ph.moveAndCollide(b, 1 / 60, { stepHeight: 0, snapDown: 0 });
        expect(b.pos.y).toBeCloseTo(1.001, 4); // (the collision stands either way)
        expect(b.vel.y).toBe(0);
        expect(c.grounded).toBe(!slideTop);
        expect(c.groundSolid?.id ?? null).toBe(slideTop ? null : 1);
        expect(c.capStop?.id ?? null).toBe(slideTop ? 1 : null);
      });
      for (const wasGrounded of [false, true]) it(`a ${shape} cap: an idle body resting at 1.001 (wasGrounded ${wasGrounded}) ${slideTop ? 'is NOT grounded; capStop = the cap' : 'is grounded'}`, () => {
        const ph = new PhysicsWorld(level([{ ...capBox, shape, ...flag(slideTop) } as Solid]));
        const b = body(0, 1.001, 0);
        const c = ph.moveAndCollide(b, 1 / 60, { wasGrounded, stepHeight: 0.4, snapDown: 0.3 });
        expect(b.pos.y).toBeCloseTo(1.001, 4);
        expect(c.grounded).toBe(!slideTop);
        expect(c.groundSolid?.id ?? null).toBe(slideTop ? null : 1);
        expect(c.capStop?.id ?? null).toBe(slideTop ? 1 : null);
      });
    }
    it(`stale support: walking off an ordinary floor onto a ${slideTop ? 'FLAGGED cap in one move: not grounded at the end' : 'plain top: grounded'}`, () => {
      const ph = new PhysicsWorld(level([
        { id: 2, box: box3(-3, 0, -1, 0, 1, 1), material: 'stone' } as Solid,
        { id: 1, box: box3(0, 0, -0.6, 1.2, 1, 0.6), material: 'stone', ...flag(slideTop) } as Solid,
      ]));
      const b = body(-0.5, 1.001, 0, 66);
      const c = ph.moveAndCollide(b, 1 / 60, { wasGrounded: true, stepHeight: 0.4, snapDown: 0.3 });
      expect(b.pos.x).toBeGreaterThan(0.4); // (the footprint is over the cap only)
      expect(c.grounded).toBe(!slideTop);
      expect(c.groundSolid?.id ?? null).toBe(slideTop ? null : 1);
      expect(c.capStop?.id ?? null).toBe(slideTop ? 1 : null);
    });
    it(`a mixed step: an ordinary 0.3 m lip beside a cap at 0.3005 — ${slideTop ? 'the step onto the lip is refused (the cap would hold the footprint)' : 'stepped up'}`, () => {
      const ph = new PhysicsWorld(level([
        { id: 2, box: box3(0.5, 0, -2, 3, 0.3, 0.1), material: 'stone' } as Solid,
        { id: 1, box: box3(0.5, 0, 0.1, 3, 0.3005, 0.9), material: 'stone', ...flag(slideTop) } as Solid,
      ]));
      const b = body(0, 0, 0.1, 6);
      let onCap = 0, wasG = true;
      for (let k = 0; k < 30; k++) {
        const c = ph.moveAndCollide(b, 1 / 60, { wasGrounded: wasG, stepHeight: 0.4, snapDown: 0.3 });
        wasG = c.grounded;
        if (c.groundSolid?.id === 1 && slideTop) onCap++;
      }
      if (slideTop) { expect(onCap).toBe(0); expect(b.pos.y).toBeLessThan(0.01); expect(b.pos.x).toBeLessThan(0.2); }
      else expect(b.pos.y).toBeGreaterThan(0.29);
    });
  }
});

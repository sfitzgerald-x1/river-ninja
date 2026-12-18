import { describe, expect, it } from 'vitest';
import type { Level } from './contract';
import { PhysicsWorld, type Body } from './physics';
import { makeTestLevel } from './testLevel';

const flat = (): Level => ({
  ...makeTestLevel(),
  solids: [
    { id: 1, rect: { x: 0, y: 100, w: 1000, h: 50 }, material: 'earth' },
    { id: 2, rect: { x: 500, y: 0, w: 20, h: 100 }, material: 'rock' },
    { id: 3, rect: { x: 200, y: 60, w: 100, h: 10 }, material: 'wood', oneWay: true },
  ],
  zones: [],
});

describe('PhysicsWorld', () => {
  it('lands on ground', () => {
    const w = new PhysicsWorld(flat());
    const b: Body = { pos: { x: 50, y: 50 }, vel: { x: 0, y: 900 }, w: 20, h: 40 };
    let c;
    for (let i = 0; i < 30; i++) c = w.moveAndCollide(b, 1 / 60);
    expect(b.pos.y).toBeCloseTo(100, 1);
    expect(c!.ground?.id).toBe(1);
  });

  it('stops at walls, even at high speed', () => {
    const w = new PhysicsWorld(flat());
    const b: Body = { pos: { x: 400, y: 99.9 }, vel: { x: 3000, y: 0 }, w: 20, h: 40 };
    const c = w.moveAndCollide(b, 1 / 20);
    expect(b.pos.x).toBeLessThan(500 - 9.9);
    expect(c.wallRight?.id).toBe(2);
  });

  it('one-way platforms catch from above and pass from below', () => {
    const w = new PhysicsWorld(flat());
    const up: Body = { pos: { x: 250, y: 99 }, vel: { x: 0, y: -600 }, w: 20, h: 40 };
    for (let i = 0; i < 6; i++) w.moveAndCollide(up, 1 / 60);
    expect(up.pos.y).toBeLessThan(60);
    const down: Body = { pos: { x: 250, y: 40 }, vel: { x: 0, y: 600 }, w: 20, h: 40 };
    for (let i = 0; i < 10; i++) w.moveAndCollide(down, 1 / 60);
    expect(down.pos.y).toBeCloseTo(60, 1);
  });

  it('raycasts', () => {
    const w = new PhysicsWorld(flat());
    const hit = w.raycast({ x: 400, y: 50 }, { x: 700, y: 50 });
    expect(hit?.solid.id).toBe(2);
    expect(hit?.point.x).toBeCloseTo(500, 3);
    expect(hit?.normal.x).toBe(-1);
    expect(w.lineOfSight({ x: 0, y: 50 }, { x: 400, y: 50 })).toBe(true);
  });
});

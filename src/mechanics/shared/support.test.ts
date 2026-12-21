// shared/support.ts — restSupport (rule 1) and WorldStamp (rule 2) on a real PhysicsWorld (the per-tick identities live
// with each class: enemies/holdReview.test.ts, enemies/corpseHold.test.ts).
import { describe, expect, it } from 'vitest';
import type { SimContext, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { flatLevel } from '../enemies/testkit';
import { restSupport, WorldStamp } from './support';

const R = 0.35;
const H = 1.7;
const body = (p: Vec3) => box3(p.x - R, p.y, p.z - R, p.x + R, p.y + H, p.z + R);
function ctxWith(solids: Solid[], height?: (x: number, z: number) => number): { ctx: SimContext; sim: Sim } {
  const sim = new Sim(flatLevel(solids, [], height));
  return { sim, ctx: { time: 0, dt: 1 / 60, physics: sim.physics, level: sim.level } as unknown as SimContext };
}
const slab = (): Solid => ({ id: 1, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' }) as Solid;

describe('restSupport (rule 1)', () => {
  it('flat ground and a slab\'s middle: supported; feet off their grounding by more than 0.02 m: not', () => {
    const { ctx } = ctxWith([slab()]);
    expect(restSupport(ctx, { x: 10, y: 0, z: 0 }, R, body({ x: 10, y: 0, z: 0 }))).toBe(true);
    expect(restSupport(ctx, { x: 0, y: 4, z: 0 }, R, body({ x: 0, y: 4, z: 0 }))).toBe(true);
    expect(restSupport(ctx, { x: 10, y: 0.03, z: 0 }, R, body({ x: 10, y: 0.03, z: 0 }))).toBe(false);
  });
  it('every footprint sample must be carried: held to the lip minus 0.9 R, never past it', () => {
    const { ctx } = ctxWith([slab()]);
    const at = (x: number) => restSupport(ctx, { x, y: 4, z: 0 }, R, body({ x, y: 4, z: 0 }));
    expect(at(3 - 0.9 * R)).toBe(true);
    expect(at(3 - 0.9 * R + 0.01)).toBe(false);
    expect(at(3)).toBe(false);
    expect(at(3.1)).toBe(false);
  });
  it('slopes of 10, 18, 25° are supported (the slope bound is core\'s MAX_WALK_SLOPE_DEG)', () => {
    for (const deg of [10, 18, 25]) {
      const k = Math.tan((deg * Math.PI) / 180);
      const h = (x: number, z: number) => k * x;
      const { ctx } = ctxWith([], h);
      // its grounding stands it on the uphill corner (the highest of the centre and four corners at 0.9 R)
      const y = Math.max(h(0, 0), h(0.9 * R, 0));
      expect(restSupport(ctx, { x: 0, y, z: 0 }, R, body({ x: 0, y, z: 0 })), `${deg}°`).toBe(true);
    }
  });
  it('a dynamic solid under a sample, or touching the body, is never support', () => {
    const { ctx, sim } = ctxWith([]);
    sim.physics.setDynamicSolids([{ id: 2, box: box3(-3, 0, -3, 3, 4, 3), material: 'wood' } as Solid]);
    expect(restSupport(ctx, { x: 0, y: 4, z: 0 }, R, body({ x: 0, y: 4, z: 0 })), 'on it').toBe(false);
    expect(restSupport(ctx, { x: 3.38, y: 0, z: 0 }, R, body({ x: 3.38, y: 0, z: 0 })), 'touching it').toBe(false);
    expect(restSupport(ctx, { x: 4, y: 0, z: 0 }, R, body({ x: 4, y: 0, z: 0 })), 'clear of it').toBe(true);
  });
});

describe('WorldStamp (rule 2)', () => {
  it('unmarked is changed; marked is unchanged until a dynamic set or a level solid added', () => {
    const { ctx, sim } = ctxWith([]);
    const w = new WorldStamp();
    expect(w.changed(ctx)).toBe(true);
    w.mark(ctx);
    expect(w.changed(ctx)).toBe(false);
    sim.physics.setDynamicSolids([]);
    expect(w.changed(ctx), 'a dynamic set').toBe(true);
    w.mark(ctx);
    sim.level.solids.push({ id: 3, box: box3(20, 0, 20, 21, 1, 21), material: 'stone' } as Solid);
    expect(w.changed(ctx), 'a level solid added').toBe(true);
  });
});

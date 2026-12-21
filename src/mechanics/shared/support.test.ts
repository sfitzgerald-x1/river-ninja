// shared/support.ts — restSupport (rule 1) and WorldStamp (rule 2) on a real PhysicsWorld (the per-tick identities live
// with each class: enemies/holdReview.test.ts, enemies/corpseHold.test.ts).
import { describe, expect, it } from 'vitest';
import type { SimContext, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { flatLevel } from '../enemies/testkit';
import { restSupport, SupportCache, supportKind, WorldStamp } from './support';

const R = 0.35;
const H = 1.7;
const body = (p: Vec3) => box3(p.x - R, p.y, p.z - R, p.x + R, p.y + H, p.z + R);
function ctxWith(solids: Solid[], height?: (x: number, z: number) => number): { ctx: SimContext; sim: Sim } {
  const sim = new Sim(flatLevel(solids, [], height));
  return { sim, ctx: { time: 0, dt: 1 / 60, physics: sim.physics, level: sim.level } as unknown as SimContext };
}
const slab = (): Solid => ({ id: 1, box: box3(-3, 0, -3, 3, 4, 3), material: 'stone' }) as Solid;

const kindAt = (ctx: SimContext, x: number, y: number, z = 0) => supportKind(ctx, { x, y, z }, R, body({ x, y, z }));
const top = (id: number, x0: number, x1: number, h: number, z0 = -3, z1 = 3): Solid => ({ id, box: box3(x0, 0, z0, x1, h, z1), material: 'stone' }) as Solid;

describe('supportKind (rule 1): exact from the geometry — the footprint square covered by static tops, or terrain alone', () => {
  it('flat ground: terrain; a slab\'s middle: solids; feet 3 cm off their ground: none', () => {
    const { ctx } = ctxWith([slab()]);
    expect(kindAt(ctx, 10, 0)).toBe('terrain');
    expect(kindAt(ctx, 0, 4)).toBe('solids');
    expect(kindAt(ctx, 10, 0.03)).toBe('none');
  });
  it('flush to the edge (square edge = slab edge): covered; 1 mm over: not; 1 cm over (the reviewer\'s 0.34 m): not', () => {
    const { ctx } = ctxWith([slab()]);
    expect(kindAt(ctx, 3 - R, 4)).toBe('solids');
    expect(kindAt(ctx, 3 - R + 0.0011, 4)).toBe('none');
    expect(kindAt(ctx, 3 - 0.34, 4)).toBe('none');
    expect(kindAt(ctx, 3, 4)).toBe('none');
  });
  it('a 10 cm gap between two slabs under the square (between any sample columns): not supported', () => {
    const { ctx } = ctxWith([top(11, -3, 0.1, 4), top(12, 0.2, 3, 4)]);
    expect(kindAt(ctx, 0, 4)).toBe('none'); // the gap x 0.10…0.20 between sample columns
  });
  it('a flush seam between two slabs: covered', () => {
    const { ctx } = ctxWith([top(13, -3, 0, 4), top(14, 0, 3, 4, -3, 0), top(15, 0, 3, 4, 0, 3)]);
    expect(kindAt(ctx, 0, 4)).toBe('solids');
  });
  it('a 0.20 m step under the square: not supported (the lower top is outside the 2 cm band)', () => {
    const { ctx } = ctxWith([top(16, -3, 0, 4), top(17, 0, 3, 3.8)]);
    expect(kindAt(ctx, 0, 4)).toBe('none');
  });
  it('a 49° terrain slope: terrain (no slope arithmetic: grounded is the whole test)', () => {
    const k = Math.tan((49 * Math.PI) / 180);
    const h = (x: number) => k * x;
    const { ctx } = ctxWith([], (x) => h(x));
    const y = Math.max(h(0), h(0.9 * R));
    expect(kindAt(ctx, 0, y)).toBe('terrain');
  });
  it('part slab, part flush terrain: mixed (not supported)', () => {
    // a slab whose top is flush with the y 0 terrain, under half the square
    const flat: Solid = { id: 19, box: box3(-3, -1, -3, 0, 0, 3), material: 'stone' } as Solid;
    const c2 = ctxWith([flat]);
    expect(kindAt(c2.ctx, 0, 0)).toBe('mixed');
    expect(restSupport(c2.ctx, { x: 0, y: 0, z: 0 }, R, body({ x: 0, y: 0, z: 0 }))).toBe(false);
  });
  it('a movable deck beside a fixed floor: 2.5 cm off the square refuses it; 6 cm does not', () => {
    for (const [gap, want] of [[0.025, 'none'], [0.06, 'solids']] as const) {
      const { ctx, sim } = ctxWith([top(20, -3, R, 1)]);
      sim.physics.setDynamicSolids([{ id: 21, box: box3(R + gap, 0, -3, 3, 1, 3), material: 'wood' } as Solid]);
      expect(kindAt(ctx, 0, 1), `deck ${gap * 100} cm beside`).toBe(want);
    }
  });
  it('a dynamic top under the square, or touching the body: none', () => {
    const { ctx, sim } = ctxWith([]);
    sim.physics.setDynamicSolids([{ id: 22, box: box3(-3, 0, -3, 3, 4, 3), material: 'wood' } as Solid]);
    expect(kindAt(ctx, 0, 4), 'on it').toBe('none');
    expect(kindAt(ctx, 3 + R + 0.03, 0), 'touching it').toBe('none');
    expect(kindAt(ctx, 4, 0), 'clear of it').toBe('terrain');
  });
  it('SupportCache: a refused, stationary body does not query again until it moves or the world changes', () => {
    const { ctx, sim } = ctxWith([slab()]);
    const c = new SupportCache();
    const p = { x: 3, y: 4, z: 0 };
    for (let i = 0; i < 50; i++) expect(c.ok(ctx, p, R, body(p))).toBe(false);
    expect(c.checks).toBe(1);
    sim.physics.setDynamicSolids([]);
    c.ok(ctx, p, R, body(p));
    expect(c.checks).toBe(2);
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

// WATER A CLASS DOES NOT WALK INTO (steer.ts Walker.tooDeep; the Lead's ruling for the heavy, by way of the Boss coder): it is a wall to him, but
// not on a bridge over it, and not to one who has been knocked into it. A bed 1.5 m under water in its middle, its banks easy to walk.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Steering, type Walker } from './steer';
import { at, flatLevel, solid } from './testkit';

const WADES = 0.9, SPEED = 3.2, DT = 1 / 60;
const depthAt = (phys: PhysicsWorld, p: Vec3) => { const w = phys.waterAt(p.x, p.z); return w ? w.surfaceY - p.y : 0; };
const DRY: Walker = { radius: 0.5, height: 2.05, jumps: false };
const KNIGHT: Walker = { ...DRY, tooDeep: (phys, x, y, z) => depthAt(phys, { x, y, z }) > WADES };
/** The bed runs along x from -long to +long, 12 m wide. */
const river = (long: number, solids: Solid[] = []): Level => {
  const off = (x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x) - long), z);
  return {
    ...flatLevel(solids, [], (x, z) => -1.6 * Math.min(1, Math.max(0, (6 - off(x, z)) / 4))),
    rivers: [{ points: [{ x: -long, y: 0 }, { x: long, y: 0 }], widths: [12, 12], surfaceY: [-0.1, -0.1], flow: 0 }],
  };
};
const walk = (level: Level, from: Vec3, to: Vec3, walker: Walker, secs: number) => {
  const phys = new PhysicsWorld(level), st = new Steering(1, walker);
  const body = { pos: { ...from }, vel: at(0, 0, 0), radius: walker.radius, height: walker.height, grounded: true };
  let deepest = 0;
  for (let t = 0; t < secs; t += DT) {
    st.clearOutputs();
    st.tick(DT);
    if (st.seek(phys, body, to, SPEED, 0.6, DT) === 'arrived') return { t, end: body.pos, deepest };
    Object.assign(body.vel, { x: st.wish.x, y: Math.max(-20, body.vel.y - 25 * DT), z: st.wish.z });
    const c = phys.moveAndCollide(body as never, DT);
    body.grounded = c.grounded;
    st.observeWalls(c.walls);
    deepest = Math.max(deepest, depthAt(phys, body.pos));
  }
  return { t: Infinity, end: body.pos, deepest };
};

describe('water that is too deep for a walker', () => {
  it('he stays out of it, wherever he comes to the bank; without the rule he walks through', () => {
    // GUARDS steer.ts probe(): `this.tooDeep(phys, x, gy, z)`
    for (let k = 0; k < 12; k++) {
      const from = at(k * 1.5 - 9, 0, -9), to = at(6 - k, 0, 9);
      expect(walk(river(50), from, to, DRY, 15).deepest, `${k}: without it`).toBeGreaterThan(1.3);
      // (a step's worth past the edge: he brakes, he does not stop dead)
      expect(walk(river(50), from, to, KNIGHT, 15).deepest, `${k}: with it`).toBeLessThanOrEqual(WADES + 0.1);
    }
  });
  it('over a bridge he goes: he stands over the water, not in it', () => {
    // GUARDS steer.ts: the height in `tooDeep`
    const r = walk(river(50, [solid(box3(-1.5, -0.3, -7.5, 1.5, 0.1, 7.5), 'wood')]), at(0, 0, -10), at(0, 0, 10), KNIGHT, 15);
    expect(r.t).toBeLessThan(10);
  });
  it('knocked into the middle he comes out again, whichever bank he wants', () => {
    // GUARDS steer.ts: `!this.inDeep`
    for (const z of [-10, 10]) for (const x of [-3, 0, 4]) expect(walk(river(50), at(x, -1.5, 0.3), at(0, 0, z), KNIGHT, 12).t, `to ${x}, ${z}`).toBeLessThan(12);
  });
  it('MEASURED: a pond between him and his goal, round it or not', () => {
    const r = walk(river(3), at(0, 0, -10), at(0.5, 0, 10), KNIGHT, 40);
    console.log(`STEER WATER pond: ${r.t < Infinity ? `round it in ${r.t.toFixed(1)} s` : `he stays on the bank at (${r.end.x.toFixed(1)}, ${r.end.z.toFixed(1)})`}, deepest ${r.deepest.toFixed(2)} m`);
    expect(r.deepest).toBeLessThanOrEqual(WADES + 0.1);
  });
});

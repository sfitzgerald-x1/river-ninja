// A WALKER WIDER THAN A NINJA WHO NEVER JUMPS (steer.ts Walker): the blue knight among low gravestones (the Trails coder's find: 16 of 351 ways).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Steering, type Walker } from './steer';
import { at, flatLevel, solid } from './testkit';

const KNIGHT: Walker = { radius: 0.5, height: 2, jumps: false };
const SPEED = 3.2, DT = 1 / 60;
/** A body of his size that goes where the steering says and never jumps, whatever it asks. The seconds to the goal, or where he stands. */
const walk = (solids: Solid[], from: Vec3, to: Vec3, walker?: Walker, secs = (distXZ(from, to) / SPEED) * 2 + 3) => {
  const phys = new PhysicsWorld(flatLevel(solids)), st = new Steering(1, walker);
  const body = { pos: { ...from }, vel: at(0, 0, 0), radius: KNIGHT.radius, height: KNIGHT.height, grounded: true };
  let top = 0;
  for (let t = 0; t < secs; t += DT) {
    st.clearOutputs();
    st.tick(DT);
    if (st.seek(phys, body, to, SPEED, 0.6, DT) === 'arrived') return { t, end: body.pos, top };
    Object.assign(body.vel, { x: st.wish.x, y: Math.max(-20, body.vel.y - 25 * DT), z: st.wish.z });
    const c = phys.moveAndCollide(body as never, DT);
    body.grounded = c.grounded;
    st.observeWalls(c.walls);
    top = Math.max(top, body.pos.y);
  }
  return { t: Infinity, end: body.pos, top };
};
const stone = (x: number, z: number, high = 0.7, w = 0.5, d = 0.15): Solid => solid(box3(x - w, 0, z - d, x + w, high, z + d));

describe('the steering of a wide walker who never jumps', () => {
  it('one low stone across his way: he goes round it from everywhere; felt with the ninja\'s body he does not', () => {
    // GUARDS steer.ts probe(): `if (obstacle && !this.jumps)` and `this.feelR`
    const bad: string[] = [];
    let before = 0, n = 0, slowest = 0;
    for (const high of [0.6, 0.7, 0.8]) for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI, from = at(Math.sin(a) * 4, 0, Math.cos(a) * 4), to = at(-from.x + (k % 3) * 0.2, 0, -from.z);
      n++;
      const r = walk([stone(0, 0, high)], from, to, KNIGHT);
      if (r.t === Infinity) bad.push(`${high} m, from ${k * 15} degrees: he stands at (${r.end.x.toFixed(2)}, ${r.end.z.toFixed(2)})`);
      else slowest = Math.max(slowest, r.t);
      if (walk([stone(0, 0, high)], from, to).t === Infinity) before++;
    }
    console.log(`STEER BODY one stone: ${n} ways, ${bad.length} fail with his own body (slowest ${slowest.toFixed(1)} s), ${before} with the ninja's`);
    expect(before, "with the ninja's body some fail: the row asks something").toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });
  it('rows of stones 2 m apart, turned both ways, as in a graveyard: he gets through', () => {
    const graves: Solid[] = [];
    for (let i = -3; i <= 3; i++) for (let j = -2; j <= 2; j++) graves.push(i % 2 ? stone(i * 2, j * 2, 0.6 + ((i + 3) % 3) * 0.1) : stone(i * 2, j * 2 + 0.7, 0.7, 0.15, 0.5));
    const bad: string[] = [];
    let before = 0;
    for (let k = 0; k < 40; k++) {
      const from = at(-7 + (k % 10) * 1.55, 0, -7), to = at(7 - ((k * 7) % 10) * 1.5, 0, 7);
      const r = walk(graves, from, to, KNIGHT);
      if (r.t === Infinity) bad.push(`way ${k}: he stands at (${r.end.x.toFixed(2)}, ${r.end.z.toFixed(2)})`);
      if (walk(graves, from, to).t === Infinity) before++;
    }
    console.log(`STEER BODY graveyard: 40 ways, ${bad.length} fail with his own body, ${before} with the ninja's`);
    expect(bad).toEqual([]);
  });
  it('a gap narrower than he is does not count as free: he takes the wide one beside it', () => {
    // GUARDS steer.ts: `walker.radius` in feelR. The gap is 0.8 m, he is 1.0 m wide.
    const walls = [solid(box3(-3, 0, 0, -0.4, 3, 0.4)), solid(box3(0.4, 0, 0, 3, 3, 0.4))];
    expect(walk(walls, at(0, 0, -3), at(0, 0, 3), KNIGHT, 15).t).toBeLessThan(15);
  });
  it('he walks straight under a beam he fits under, and round one he does not', () => {
    // GUARDS steer.ts: `walker.height - MOVE.stepHeight - 0.02` (the Boss coder's find: with the whole height on top of the step it asked for 2.42 m)
    const under = (y: number) => {
      let off = 0;
      const phys = new PhysicsWorld(flatLevel([solid(box3(-2, y, -0.2, 2, y + 0.3, 0.2))])), st = new Steering(1, KNIGHT), pos = at(0, 0, -3);
      for (let i = 0; i < 150; i++) {
        st.clearOutputs();
        if (st.seek(phys, { pos, vel: at(0, 0, 3.2), grounded: true }, at(0, 0, 3), SPEED, 0.3, DT) !== 'moving') break;
        pos.x += st.wish.x * DT;
        pos.z += st.wish.z * DT;
        off = Math.max(off, Math.abs(pos.x));
      }
      return off;
    };
    expect(under(KNIGHT.height + 0.05), 'he fits under it').toBeLessThan(0.05);
    expect(under(KNIGHT.height - 0.15), 'he does not').toBeGreaterThan(0.5);
  });
  it('a step he can walk up is no wall to him', () => {
    const r = walk([solid(box3(-3, 0, -1, 3, 0.3, 1))], at(0, 0, -3), at(0, 0, 3), KNIGHT);
    expect(r.t).toBeLessThan((6 / SPEED) * 1.3);
    expect(r.top, 'over it, not round it').toBeGreaterThan(0.25);
  });
});

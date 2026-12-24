// A WALKER WIDER THAN A NINJA WHO NEVER JUMPS (steer.ts Walker): the blue knight among low gravestones (the Trails coder's find: 16 of 351 ways).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { MOVE } from '../shared/tuning';
import { Steering, type Walker } from './steer';
import { at, flatLevel, solid } from './testkit';

const KNIGHT: Walker = { radius: 0.5, height: 2, jumps: false };
const SPEED = 3.2, DT = 1 / 60;
/** A body of his size that goes where the steering says and never jumps, whatever it asks. The seconds to the goal, or where he stands; `asked`:
 *  the steps on which the steering wanted a jump; `still`: the longest he stayed within 0.5 m of one place (s). */
const walk = (solids: Solid[], from: Vec3, to: Vec3, walker?: Walker, secs = (distXZ(from, to) / SPEED) * 2 + 3) => {
  const phys = new PhysicsWorld(flatLevel(solids)), st = new Steering(1, walker);
  const body = { pos: { ...from }, vel: at(0, 0, 0), radius: KNIGHT.radius, height: KNIGHT.height, grounded: true };
  let top = 0, asked = 0, still = 0, since = 0, spot = { ...from };
  for (let t = 0; t < secs; t += DT) {
    st.clearOutputs();
    st.tick(DT);
    if (st.seek(phys, body, to, SPEED, 0.6, DT) === 'arrived') return { t, end: body.pos, top, asked, still };
    if (st.jump) asked++;
    Object.assign(body.vel, { x: st.wish.x, y: Math.max(-20, body.vel.y - 25 * DT), z: st.wish.z });
    const c = phys.moveAndCollide(body, DT, { wasGrounded: body.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown }); // (as ninja.ts and heavy.ts do)
    body.grounded = c.grounded;
    st.observeWalls(c.walls);
    top = Math.max(top, body.pos.y);
    if (distXZ(spot, body.pos) > 0.5) {
      spot = { ...body.pos };
      since = t;
    } else still = Math.max(still, t - since);
  }
  return { t: Infinity, end: body.pos, top, asked, still };
};
const stone = (x: number, z: number, high = 0.7, w = 0.5, d = 0.15): Solid => solid(box3(x - w, 0, z - d, x + w, high, z + d));
/** The same stone turned by `deg`: solids lie along the axes, so three boxes, one behind the other along its length. */
const turned = (x: number, z: number, high: number, deg: number): Solid[] => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return [-1, 0, 1].map((k) => stone(x + (k / 3) * c, z - (k / 3) * s, high, c / 6 + 0.15 * s, s / 6 + 0.15 * c));
};

describe('the steering of a wide walker who never jumps', () => {
  it('one low stone across his way: he goes round it from everywhere and never wants to jump; steered as a ninja he wants to every time', () => {
    // GUARDS steer.ts probe(): `if (obstacle && !this.jumps)`
    const bad: string[] = [];
    let asked = 0, n = 0, slowest = 0;
    for (const high of [0.6, 0.7, 0.8]) for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI, from = at(Math.sin(a) * 4, 0, Math.cos(a) * 4), to = at(-from.x + (k % 3) * 0.2, 0, -from.z);
      n++;
      const r = walk([stone(0, 0, high)], from, to, KNIGHT);
      if (r.t === Infinity) bad.push(`${high} m, from ${k * 15} degrees: he stands at (${r.end.x.toFixed(2)}, ${r.end.z.toFixed(2)})`);
      else slowest = Math.max(slowest, r.t);
      if (r.asked > 0) bad.push(`${high} m, from ${k * 15} degrees: he wants to jump`);
      if (walk([stone(0, 0, high)], from, to).asked > 0) asked++;
    }
    console.log(`STEER BODY one stone: ${n} ways, ${bad.length} fail with his own body (slowest ${slowest.toFixed(1)} s), the ninja's wants to jump on ${asked}`);
    // (the control was "some ways fail with the ninja's body": none does, the body slides past the stone's end. What tells them apart is the jump.)
    expect(asked, 'the control: steered as a ninja he wants to jump the stone').toBe(n);
    expect(bad).toEqual([]);
  });
  it('rows of stones 2 m apart, turned both ways, as in a graveyard: he gets through', () => {
    // GUARDS steer.ts seek(): `this.jumps ? this.trunkGap(...) : this.lowGap(...)`, and lowGap()'s second round `[far]`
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
  for (const deg of [15, 30, 45])
    it(`stones turned by ${deg} degrees, gaps of 1.30 m and 1.50 m, rows in line and staggered: he gets through and never stands`, () => {
      // GUARDS steer.ts seek(): `this.pressedLow(goalDir, body.pos.y)` (he brushes a stone's corner while the way ahead feels free), and lowGap()
      const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), bad: string[] = [];
      let n = 0, longest = 0, slowest = 0;
      for (const gap of [1.3, 1.5]) for (const shift of [0, 0.5]) {
        // (the gap is the clear way between neighbours, along x and along z: his body is a box along the axes too)
        const px = c + 0.3 * s + gap, pz = s + 0.3 * c + gap, graves: Solid[] = [];
        for (let j = -2; j <= 2; j++) for (let i = -3; i <= 3; i++) graves.push(...turned((i + (j % 2 ? shift : 0)) * px, j * pz, 0.6 + ((i + 3) % 3) * 0.1, deg));
        for (let k = 0; k < 12; k++) {
          const r = walk(graves, at(-5.5 + k, 0, -7.5), at(5.5 - ((k * 5) % 12), 0, 7.5), KNIGHT);
          n++;
          longest = Math.max(longest, r.still);
          if (r.t === Infinity || r.still > 5) bad.push(`gap ${gap}, shift ${shift}, way ${k}: ${r.t === Infinity ? 'not there' : 'there'}, at (${r.end.x.toFixed(2)}, ${r.end.z.toFixed(2)}), stood ${r.still.toFixed(1)} s`);
          else slowest = Math.max(slowest, r.t);
        }
      }
      console.log(`STEER BODY turned ${deg}: ${n} ways, ${bad.length} fail, longest in one place ${longest.toFixed(1)} s, slowest ${slowest.toFixed(1)} s`);
      expect(bad).toEqual([]);
    });
  it('a niche in a TALL wall, 0.8 m deep: he goes round it, as ever (the short look for low stones would lead him in)', () => {
    // GUARDS steer.ts probe(): `this.lowAt(...)`: what is taller than a jump is left to the wall-follow
    const niche = [solid(box3(-2, 0, 0, 2, 3, 0.4)), solid(box3(-2, 0, -0.8, -1.6, 3, 0)), solid(box3(1.6, 0, -0.8, 2, 3, 0))];
    for (const x of [0, 0.4, -0.8]) expect(walk(niche, at(x, 0, -5), at(0, 0, 4), KNIGHT).t, `from x ${x}`).toBeLessThan(Infinity);
  });
  it('a gap narrower than he is does not count as free: he takes the wide one beside it', () => {
    // GUARDS steer.ts: `walker.radius` in feelR. The gap is 0.8 m, he is 1.0 m wide.
    const walls = [solid(box3(-3, 0, 0, -0.4, 3, 0.4)), solid(box3(0.4, 0, 0, 3, 3, 0.4))];
    expect(walk(walls, at(0, 0, -3), at(0, 0, 3), KNIGHT, 15).t).toBeLessThan(15);
    // (a narrower feeler gets there too, bumping the wall first: so ask the steering itself, 1 m in front of the gap)
    const st = new Steering(1, KNIGHT);
    st.seek(new PhysicsWorld(flatLevel(walls)), { pos: at(0, 0, -1), vel: at(0, 0, SPEED), grounded: true }, at(0, 0, 3), SPEED, 0.6, DT);
    expect(Math.abs(st.wish.x), 'he turns aside before the gap').toBeGreaterThan(0.5);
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
    // GUARDS steer.ts probe(): `const step = rise > MOVE.stepHeight` (what is lower is walked, not gone round)
    const r = walk([solid(box3(-3, 0, -1, 3, 0.3, 1))], at(0, 0, -3), at(0, 0, 3), KNIGHT);
    expect(r.t).toBeLessThan((6 / SPEED) * 1.3);
    expect(r.top, 'over it, not round it').toBeGreaterThan(0.25);
  });
});

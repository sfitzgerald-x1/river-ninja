import { describe, expect, it } from 'vitest';
import { emptyInput } from '../core/input';
import { moveDirWorld } from '../core/contract';
import { angleDiff, yawOf, type Vec2, type Vec3 } from '../core/math';
import { ATTACK_SWING, AttackSwing } from './attackSwing';

const ME: Vec3 = { x: 0, y: 0, z: 0 };
const NONE: Vec2 = { x: 0, y: 0 }, W: Vec2 = { x: 0, y: 1 }, D: Vec2 = { x: 1, y: 0 };
/** An enemy 2 m away at `deg` from +Z. */
const at = (deg: number): Vec3 => ({ x: 2 * Math.sin((deg * Math.PI) / 180), y: 0, z: 2 * Math.cos((deg * Math.PI) / 180) });
/** The view (yaw 0 at first) frame by frame through a swing at an enemy who stands at `where(frame)`. */
function film(where: (i: number) => Vec3 | null, look: (i: number) => number = () => 0, frames = 60): number[] {
  const s = new AttackSwing(), out: number[] = [];
  let yaw = 0;
  s.start(7, 0, NONE, 0);
  for (let i = 0; i < frames; i++) {
    yaw = s.frame(1 / 60, yaw, ME, () => where(i), look(i)) ?? yaw;
    out.push(yaw);
  }
  return out;
}
const off = (yaw: number, p: Vec3): number => Math.abs(angleDiff(yaw, yawOf(p)));

describe('the camera swings toward the enemy he attacks', () => {
  it('brings him comfortably into view within 0.6 s, the short way round, and stops there', () => {
    for (const deg of [60, 120, 170, -60, -120, -170]) {
      const q = film(() => at(deg));
      expect(off(q[36], at(deg)), `${deg} deg`).toBeCloseTo(ATTACK_SWING.view, 2);
      expect(q[59]).toBeCloseTo(q[36], 6);
      expect(Math.sign(q[36])).toBe(Math.sign(deg));
    }
  });
  it('gently: it eases in, never turns more than 9 degrees in a frame, never overshoots', () => {
    for (const deg of [60, 120, 179]) {
      const q = [0, ...film(() => at(deg))], steps = q.slice(1).map((y, i) => y - q[i]);
      expect(steps[0]).toBeLessThan(0.05);
      for (const s of steps) {
        expect(s).toBeGreaterThanOrEqual(-1e-9);
        expect(s).toBeLessThan((9 * Math.PI) / 180);
      }
    }
  });
  it('keeps to an enemy who moves meanwhile', () => {
    const where = (i: number): Vec3 => at(100 + i);
    const q = film(where), last = q.findIndex((y, i) => i > 0 && y === q[i - 1]) - 1; // (the frame the swing ended on)
    expect(last).toBeGreaterThan(10);
    expect(off(q[last], where(last))).toBeLessThan(ATTACK_SWING.view + 0.05);
    expect(off(q[last], at(100)), 'he went with him').toBeLessThan(ATTACK_SWING.view - 0.1);
  });
  it('is his at once: the first look input ends it, for good', () => {
    const q = film(() => at(150), (i) => (i >= 5 ? 1 : 0));
    expect(q[4]).toBeGreaterThan(0);
    for (const y of q.slice(5)) expect(y).toBe(q[4]);
  });
  it('ends when the enemy dies', () => {
    const q = film((i) => (i >= 5 ? null : at(150)));
    expect(q[4]).toBeGreaterThan(0);
    for (const y of q.slice(5)) expect(y).toBe(q[4]);
  });
  it('does nothing for an enemy already in view, and holds the ordinary follow back only for its rest', () => {
    expect(film(() => at(20)).every((y) => y === 0)).toBe(true);
    const s = new AttackSwing();
    expect(s.active).toBe(false);
    s.start(7, 0, NONE, 0);
    let yaw = 0, held = 0;
    for (let i = 0; i < 200; i++) {
      yaw = s.frame(1 / 60, yaw, ME, () => at(90), 0) ?? yaw;
      if (s.active) held++;
    }
    expect(held / 60).toBeGreaterThan(ATTACK_SWING.rest);
    expect(held / 60).toBeLessThan(ATTACK_SWING.rest + ATTACK_SWING.max + 0.05);
  });

  it('swings once a chain, again for another enemy, and again after a second without a stroke', () => {
    const s = new AttackSwing();
    const turns = (id: number, time: number): boolean => {
      s.start(id, time, NONE, 0);
      let yaw = 0, turned = false;
      for (let i = 0; i < 60; i++) {
        const y = s.frame(1 / 60, yaw, ME, () => at(120), 0);
        if (y !== null) turned = true;
        yaw = y ?? yaw;
      }
      return turned;
    };
    expect(turns(7, 0)).toBe(true);
    s.stroke(0.8);
    s.stroke(1.6);
    expect(turns(7, 2.4), 'the same chain').toBe(false);
    expect(turns(8, 3), 'another enemy').toBe(true);
    expect(turns(8, 3.5)).toBe(false);
    expect(turns(8, 4.6), 'a new chain').toBe(true);
  });
  it('not while he climbs, runs on a wall or hangs over an edge; one under way ends there', () => {
    const s = new AttackSwing();
    s.start(7, 0, NONE, 0);
    expect(s.frame(1 / 60, 0, ME, () => at(120), 0, () => false)).toBeNull();
    expect(s.frame(1 / 60, 0, ME, () => at(120), 0, () => true)).toBeNull();
    s.start(8, 5, NONE, 0);
    expect(s.frame(1 / 60, 0, ME, () => at(120), 0, () => true)).not.toBeNull();
    expect(s.frame(1 / 60, 0.1, ME, () => at(120), 0, () => false)).toBeNull();
    expect(s.active).toBe(false);
  });

  /** Where the keys send him (rad, world) in the view `yaw`. */
  const heading = (move: Vec2, yaw: number): number => {
    const d = moveDirWorld({ ...emptyInput(), move, cameraYaw: yaw });
    return yawOf({ x: d.x, y: 0, z: d.z });
  };
  /** He holds `keys(frame)` through a swing at an enemy 150 degrees round: his heading and the view, frame by frame. */
  const run = (keys: (i: number) => Vec2, look: (i: number) => number = () => 0, frames = 180): { h: number; yaw: number }[] => {
    const s = new AttackSwing(), out: { h: number; yaw: number }[] = [];
    let yaw = 0;
    s.start(7, 0, keys(0), 0);
    for (let i = 0; i < frames; i++) {
      yaw = s.frame(1 / 60, yaw, ME, () => at(150), look(i)) ?? yaw;
      out.push({ h: heading(s.steer(keys(i), yaw, 1 / 60), yaw), yaw });
    }
    return out;
  };
  it('W, A, S or D held through a 120 degree swing: he runs on the way he was running, until its rest is over, then eases round', () => {
    for (const k of [{ x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0.7071, y: 0.7071 }]) {
      const was = heading(k, 0), q = run(() => k), held = Math.floor((ATTACK_SWING.rest + 0.4) * 60); // (this swing takes 0.44 s)
      expect(Math.abs(q[60].yaw)).toBeGreaterThan(2);
      for (let i = 0; i < held; i++) expect(Math.abs(angleDiff(q[i].h, was)), `frame ${i}`).toBeLessThan(1e-6);
      for (let i = 1; i < q.length; i++) expect(Math.abs(angleDiff(q[i].h, q[i - 1].h))).toBeLessThan(0.2);
      expect(Math.abs(angleDiff(q[179].h, heading(k, q[179].yaw)))).toBeLessThan(1e-6);
    }
  });
  it('another key, or his own look, is read in the new view at once', () => {
    const key = run((i) => (i < 50 ? W : D));
    expect(Math.abs(angleDiff(key[49].h, 0))).toBeLessThan(1e-6);
    expect(Math.abs(angleDiff(key[50].h, heading(D, key[50].yaw)))).toBeLessThan(1e-6);
    const back = run((i) => (i === 50 ? D : W));
    expect(Math.abs(angleDiff(back[51].h, heading(W, back[51].yaw)))).toBeLessThan(1e-6);
    const look = run(() => W, (i) => (i >= 50 ? 1 : 0));
    expect(Math.abs(angleDiff(look[50].h, look[50].yaw))).toBeLessThan(1e-6);
  });
  it('on to a second enemy with W still down: one direction all the way', () => {
    const s = new AttackSwing();
    let yaw = 0;
    s.start(7, 0, W, 0);
    for (let i = 0; i < 80; i++) {
      if (i === 40) s.start(8, 40 / 60, W, yaw);
      yaw = s.frame(1 / 60, yaw, ME, (id) => at(id === 7 ? 150 : -60), 0) ?? yaw;
      expect(Math.abs(angleDiff(heading(s.steer(W, yaw, 1 / 60), yaw), 0)), `frame ${i}`).toBeLessThan(1e-6);
    }
    expect(off(yaw, at(-60))).toBeCloseTo(ATTACK_SWING.view, 2);
  });

  it('a look already waiting when the attack begins is his: the view never turns', () => {
    const begin = (look: number): { turned: (number | null)[]; keys: Vec2 } => {
      const s = new AttackSwing(), turned: (number | null)[] = [];
      let yaw = 0;
      s.frame(1 / 60, yaw, ME, () => at(120), 100);
      s.start(7, 0, W, 0); // (the look value may have changed by now, but no frame has seen it yet)
      for (let i = 0; i < 60; i++) {
        const y = s.frame(1 / 60, yaw, ME, () => at(120), look);
        turned.push(y);
        yaw = y ?? yaw;
      }
      return { turned, keys: s.steer(W, 1, 1 / 60) };
    };
    const his = begin(105);
    expect(his.turned.every((y) => y === null)).toBe(true);
    expect(his.keys, 'his keys too').toBe(W);
    expect(begin(100).turned[0], 'no look: it turns').not.toBeNull();
  });
  it('ends when the enemy goes out of sight, and does not resume when he comes back', () => {
    const q = film((i) => (i >= 5 && i < 15 ? null : at(150)));
    expect(q[4]).toBeGreaterThan(0);
    for (const y of q.slice(5)) expect(y).toBe(q[4]);
  });
  it('stopped in mid swing (a death, a pause): no frame turns the view afterwards, and the keys are his', () => {
    const s = new AttackSwing();
    let yaw = 0;
    s.start(7, 0, W, 0);
    for (let i = 0; i < 10; i++) yaw = s.frame(1 / 60, yaw, ME, () => at(150), 0) ?? yaw;
    expect(yaw).toBeGreaterThan(0);
    expect(s.holding).toBe(true);
    s.stop();
    expect(s.active).toBe(false);
    for (let i = 0; i < 60; i++) {
      expect(s.frame(1 / 60, yaw, ME, () => at(150), 0)).toBeNull();
      expect(s.steer(W, yaw, 1 / 60)).toBe(W);
    }
  });
  it('W at the attack, D before the first frame or the first steer: D is read in the new view at once', () => {
    for (const stepFirst of [false, true]) {
      const s = new AttackSwing();
      let yaw = 0;
      s.start(7, 0, W, 0);
      if (stepFirst) expect(s.steer(D, yaw, 1 / 60)).toBe(D);
      for (let i = 0; i < 60; i++) {
        yaw = s.frame(1 / 60, yaw, ME, () => at(150), 0) ?? yaw;
        expect(Math.abs(angleDiff(heading(s.steer(D, yaw, 1 / 60), yaw), heading(D, yaw))), `frame ${i}`).toBeLessThan(1e-6);
      }
      expect(yaw).toBeGreaterThan(2);
    }
  });
  it('keeps no direction without a key at the attack, nor for an enemy already in view', () => {
    const s = new AttackSwing();
    s.start(7, 0, NONE, 0);
    expect(s.holding).toBe(false);
    s.start(8, 0, W, 0);
    expect(s.holding).toBe(true);
    expect(s.frame(1 / 60, 0, ME, () => at(20), 0)).toBeNull();
    expect(s.holding).toBe(false);
    // (one kept from the swing before stays: his run does not jump to the new view because the next enemy is in it)
    s.start(9, 5, W, 0);
    let yaw = 0;
    for (let i = 0; i < 40; i++) yaw = s.frame(1 / 60, yaw, ME, () => at(150), 0) ?? yaw;
    s.start(10, 5.7, W, yaw);
    expect(s.frame(1 / 60, yaw, ME, () => at(150), 0)).toBeNull();
    expect(Math.abs(angleDiff(heading(s.steer(W, yaw, 1 / 60), yaw), 0))).toBeLessThan(1e-6);
  });
  it('a stroke reads the keys as they are and the direction is kept for after it; a dodge or an ability drops it for good', () => {
    const s = new AttackSwing();
    let yaw = 0;
    s.start(7, 0, W, 0);
    for (let i = 0; i < 60; i++) {
      yaw = s.frame(1 / 60, yaw, ME, () => at(150), 0) ?? yaw;
      if (i < 30) expect(s.steer(W, yaw, 1 / 60, 'busy')).toBe(W);
      else expect(Math.abs(angleDiff(heading(s.steer(W, yaw, 1 / 60), yaw), 0)), `frame ${i}`).toBeLessThan(1e-6);
    }
    expect(s.holding).toBe(true);
    expect(s.steer(W, yaw, 1 / 60, 'end')).toBe(W);
    expect(s.holding).toBe(false);
    for (let i = 0; i < 10; i++) expect(s.steer(W, yaw, 1 / 60)).toBe(W);
  });
  it('in a stroke too, another key ends the kept direction, and its release runs out', () => {
    const s = new AttackSwing();
    let yaw = 0;
    s.start(7, 0, W, 0);
    expect(s.steer(D, yaw, 1 / 60, 'busy')).toBe(D);
    expect(s.holding).toBe(false);
    s.start(8, 0, W, 0);
    for (let i = 0; i < 180; i++) {
      yaw = s.frame(1 / 60, yaw, ME, () => at(150), 0) ?? yaw;
      expect(s.steer(W, yaw, 1 / 60, 'busy')).toBe(W);
      if (i === 60) expect(s.holding).toBe(true);
    }
    expect(s.holding).toBe(false);
  });
  it('asks whether he is free to turn only while a swing is under way', () => {
    const s = new AttackSwing();
    let yaw = 0, asked = 0;
    const free = (): boolean => ++asked > 0;
    const frames = (n: number): void => {
      for (let i = 0; i < n; i++) yaw = s.frame(1 / 60, yaw, ME, () => at(120), 0, free) ?? yaw;
    };
    frames(30);
    expect(asked).toBe(0);
    s.start(7, 0, NONE, 0);
    frames(60);
    const during = asked;
    expect(during).toBeGreaterThan(0);
    frames(60);
    expect(asked, 'its rest and after').toBe(during);
  });
});

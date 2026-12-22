import { describe, expect, it } from 'vitest';
import { angleDiff, yawOf, type Vec3 } from '../core/math';
import { ATTACK_SWING, AttackSwing } from './attackSwing';

const ME: Vec3 = { x: 0, y: 0, z: 0 };
/** An enemy 2 m away at `deg` from +Z. */
const at = (deg: number): Vec3 => ({ x: 2 * Math.sin((deg * Math.PI) / 180), y: 0, z: 2 * Math.cos((deg * Math.PI) / 180) });
/** The view (yaw 0 at first) frame by frame through a swing at an enemy who stands at `where(frame)`. */
function film(where: (i: number) => Vec3 | null, look: (i: number) => number = () => 0, frames = 60): number[] {
  const s = new AttackSwing(), out: number[] = [];
  let yaw = 0;
  s.start(7, 0, 0);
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
    s.start(7, 0, 0);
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
      s.start(id, 0, time);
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
    s.start(7, 0, 0);
    expect(s.frame(1 / 60, 0, ME, () => at(120), 0, false)).toBeNull();
    expect(s.frame(1 / 60, 0, ME, () => at(120), 0, true)).toBeNull();
    s.start(8, 0, 5);
    expect(s.frame(1 / 60, 0, ME, () => at(120), 0, true)).not.toBeNull();
    expect(s.frame(1 / 60, 0.1, ME, () => at(120), 0, false)).toBeNull();
    expect(s.active).toBe(false);
  });
});

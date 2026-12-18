// M-8DIR (user: "8 directional movements for when two directions are pressed at once … the current format feels
// clunky"): keyboard diagonals are exact 45° at the cardinal speed, the body turns onto them quickly, releasing two
// keys a few ticks apart never snaps the facing to the cardinal (release grace), a press acts at once, analog input is
// untouched. Numbers pinned from the measurement kit dir8.ts (before → after in the commit message).
import { describe, expect, it } from 'vitest';
import { alternate, analogTrace, angDiff, fresh, keys, oneHeld, releaseGap, turnTo, yawFor, yawOfVel, type Gait } from './dir8';
import { LOCAL } from './motor';

const GAITS: Gait[] = ['walk', 'run', 'sprint'];

describe('M-8DIR: keyboard 8-way', () => {
  for (const g of GAITS)
    it(`${g}: W + D runs at exactly 45° at the same speed as W alone`, () => {
      const a = fresh();
      a.run(90, keys('W', g));
      const b = fresh();
      b.run(90, keys('WD', g));
      expect(b.p.body.speedXZ()).toBeCloseTo(a.p.body.speedXZ(), 6);
      expect(angDiff(yawOfVel(b), yawFor('WD'))).toBeLessThan(1e-6);
      expect(angDiff(b.p.yaw, yawFor('WD'))).toBeLessThan(0.5);
    });
  it('in the air: the diagonal keeps the air speed of a single key', () => {
    const a = fresh();
    a.run(30, keys('W', 'run'));
    a.step({ ...keys('W', 'run'), pressed: ['jump'], down: ['forward', 'jump'] });
    a.run(20, keys('W', 'run'));
    const b = fresh();
    b.run(30, keys('WD', 'run'));
    b.step({ pressed: ['jump'], down: ['forward', 'right', 'jump'] });
    b.run(20, keys('WD', 'run'));
    expect(b.p.body.speedXZ()).toBeCloseTo(a.p.body.speedXZ(), 3);
  });
  for (const g of GAITS)
    it(`${g}: onto the diagonal (facing and velocity within 5°) in ≤ 4 ticks from rest and from W; W + D → W + A in ≤ 8; speed within 5 % through the turn`, () => {
      for (const [from, to, max] of [[null, 'WD', 4], ['W', 'WD', 4], ['WD', 'WA', 8]] as const) {
        const t = turnTo(from, to, g);
        expect(t.ticks, `${g} ${from ?? 'rest'} → ${to}`).toBeGreaterThan(0);
        expect(t.ticks, `${g} ${from ?? 'rest'} → ${to}`).toBeLessThanOrEqual(max);
        if (from) {
          expect(t.min, `${g} ${from} → ${to} speed min`).toBeGreaterThanOrEqual(0.95);
          expect(t.max, `${g} ${from} → ${to} speed max`).toBeLessThanOrEqual(1.05);
        }
      }
    });
  for (const g of ['run', 'sprint'] as Gait[])
    for (const first of ['W', 'D'] as const)
      it(`${g}: releasing W and D 1–5 ticks apart (${first} first) stops along the diagonal — no facing or velocity snap; the stop is unchanged`, () => {
        for (const gap of [1, 2, 3, 5]) {
          const r = releaseGap(first, gap, g);
          expect(r.face, `${gap} ticks: facing`).toBeLessThan(5);
          expect(r.vel, `${gap} ticks: velocity`).toBeLessThan(5);
        }
        // (the stop itself: the same brake as before — distance within the gap's extra travel)
        expect(releaseGap(first, 1, g).ticks).toBe(g === 'run' ? 9 : 12);
      });
  for (const g of ['run', 'sprint'] as Gait[])
    it(`${g}: one key held past the grace turns onto that cardinal (no stuck diagonal)`, () => {
      const graceTicks = Math.floor(LOCAL.keyReleaseGrace * 60 + 1e-9);
      expect(oneHeld(graceTicks, g).face, 'inside the grace: still the diagonal').toBeGreaterThan(44);
      expect(oneHeld(12, g).face, 'past it: the cardinal').toBeLessThan(1);
      expect(oneHeld(12, g).vel).toBeLessThan(1);
    });
  it('a PRESS acts at once: W then W + D starts turning on the same tick', () => {
    const r = fresh();
    r.run(60, keys('W', 'run'));
    const y0 = r.p.yaw;
    r.step(keys('WD', 'run'));
    expect(angDiff(r.p.yaw, y0)).toBeGreaterThan(5);
  });
  for (const g of ['run', 'sprint'] as Gait[]) it(`${g}: W + D ↔ W every 20 ticks for 2 s — no wobble`, () => expect(alternate(g)).toBe(0));
  it('a dodge pressed during the release grace goes along the diagonal', () => {
    const r = fresh();
    r.run(60, keys('WD', 'run'));
    r.step(keys('D', 'run')); // W released: grace
    r.step({ down: ['right', 'dodge'], pressed: ['dodge'] });
    const ev = r.events('dodge').at(-1)!;
    expect(angDiff(Math.atan2(ev.dir.x, ev.dir.z), yawFor('WD'))).toBeLessThan(5);
  });
  it('analog input is untouched: a stick sweep traces the same positions as before (pinned)', () => {
    const t = analogTrace();
    expect(t.length).toBe(3477);
    expect([...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)).toBe(1898625293);
  });
});

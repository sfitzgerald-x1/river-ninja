// M-8DIR (user: "8 directional movements for when two directions are pressed at once … the current format feels
// clunky"): keyboard diagonals are exact 45° at the cardinal speed, the body turns onto them quickly, releasing two
// keys a few ticks apart never snaps the facing to the cardinal (release grace), a press acts at once, analog input is
// untouched. Numbers pinned from the measurement kit dir8.ts (before → after in the commit message).
import { describe, expect, it } from 'vitest';
import { alternate, analogTrace, angDiff, fresh, keys, oneHeld, releaseGap, turnTo, yawFor, yawOfVel, type Gait } from './dir8';
import { airDashAfterCamera, analogExactTrace, backstepAfterRelease, climbableApproaches, dodgeAfterRelease, drift, hangTap, hash, keyboardTrace, sideFixtures, vineLeap } from './dir8b';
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
      it(`${g}: releasing W and D 1–5 ticks apart (${first} first): the FACING stays on the diagonal (no snap); the body brakes as on main`, () => {
        for (const gap of [1, 2, 3, 5]) {
          const r = releaseGap(first, gap, g);
          expect(r.face, `${gap} ticks: facing`).toBeLessThan(5);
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
  it('a dodge pressed during the release grace goes along the keys held NOW (the cardinal), as on main', () => {
    expect(angDiff(dodgeAfterRelease(), yawFor('D'))).toBeLessThan(0.01);
  });
  it('a FRESH key press cancels the grace (W + D → W → D: the facing leaves the diagonal at once)', () => {
    const r = fresh();
    r.run(60, keys('WD', 'sprint'));
    r.step(keys('W', 'sprint'));
    r.run(3, keys('D', 'sprint'));
    expect(angDiff(r.p.yaw, yawFor('WD'))).toBeGreaterThan(5);
  });
  it('reset() forgets the keyboard history (a respawn after W + D)', () => {
    const r = fresh();
    r.run(30, keys('WD', 'run'));
    r.p.body.reset({ x: 5, y: 0, z: 5 }, r.sim.physics, 0);
    const m = r.p.body as unknown as { kbPrev: unknown; kbFaceYaw: unknown };
    expect(m.kbPrev).toBe(null);
    expect(m.kbFaceYaw).toBe(null);
  });
  it('MotorView.moveIntent: the unit direction of the keys held now (zero when none)', () => {
    const r = fresh();
    r.run(5, keys('WD', 'run'));
    const d = yawFor('WD');
    expect(r.p.body.moveIntent.x).toBeCloseTo(Math.sin(d), 6);
    expect(r.p.body.moveIntent.z).toBeCloseTo(Math.cos(d), 6);
    r.step(keys('D', 'run')); // (grace: the FACING holds; the intent is the key held now)
    expect(angDiff(Math.atan2(r.p.body.moveIntent.x, r.p.body.moveIntent.z), yawFor('D'))).toBeLessThan(1e-6);
    r.step({});
    expect(r.p.body.moveIntent).toEqual({ x: 0, z: 0 });
  });
  it('analog input is untouched: a stick sweep traces the same positions as before (pinned)', () => {
    const t = analogTrace();
    expect(t.length).toBe(3477);
    expect([...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)).toBe(1898625293);
  });
});

// M-8DIR 2 (review of db0daba): the grace is FACING-ONLY — every trace below was measured on main's motor (before
// M-8DIR, origin/main 5940a39) with dir8b.ts and must match exactly; db0daba failed every one of them.
describe('M-8DIR 2: propulsion and parkour decisions are exactly main\'s', () => {
  it('sprint W + D, release D holding W: the sideways drift equals main\'s (−0.1723 m; db0daba −0.909 m)', () => {
    expect(drift()).toBeCloseTo(-0.1723153810408764, 6);
  });
  it('a kill volume 0.40 m and a deck edge 0.20 m beyond the body\'s side: no pip, no drop (as on main)', () => {
    const o = sideFixtures();
    expect(o.killPip).toBe(false);
    expect(o.dropped).toBe(false);
  });
  it('on a vine: W + D for five ticks, release D, W + Space → the same as main (leaps up, stays attached)', () => expect(vineLeap()).toBe('climb>mantle z 3.65'));
  it('hanging on the 4.1 m house: tap W + D on hang tick 4, then hold only D → keeps hanging (as on main)', () => expect(hangTap()).toBe('ledgeHang'));
  it('168 W + D approaches to a climbable wall with a late D release: the first attached mode of every one equals main\'s', () => {
    expect(hash(climbableApproaches().join(','))).toBe(1898145829);
  });
  it('a mixed keyboard script (turns, staggered releases, jumps): the position trace equals main\'s', () => expect(hash(keyboardTrace())).toBe(2475681765));
  it('analog sticks at exact axis / diagonal values: the position trace equals main\'s', () => expect(hash(analogExactTrace())).toBe(682323392));
});

// M-8DIR 3 (confirmation review of 259c4dd): the held facing is a LATCHED WORLD-SPACE heading, never applied in the air,
// and ends when the body has stopped; every no-stick fallback uses exactly the heading the view publishes.
describe('M-8DIR 3: the held facing', () => {
  it('Finding 2: run W + D off an 8 m deck, W alone 4 ticks, release, turn the camera to +135° for 17 ticks (airborne), air dash with no input → the dash goes where main\'s goes (−35.4°)', () => {
    const a = airDashAfterCamera();
    expect(a.pos.endsWith('air'), a.pos).toBe(true);
    expect(Math.abs(a.dash - -35.370134139950025)).toBeLessThan(0.1);
  });
  for (const gap of [1, 2, 3, 4, 8])
    it(`Finding 1 (by design): after W + D, W alone ${gap} tick(s), release${gap > 4 ? ' (past the grace)' : ''} — a no-stick backstep travels along view yaw + 180° (± 1°)`, () => {
      const b = backstepAfterRelease(gap);
      expect(angDiff(b.travel, b.view + Math.PI)).toBeLessThan(1);
    });
});


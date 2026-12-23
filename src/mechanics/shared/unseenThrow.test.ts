import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { dist3, distXZ, type Vec3 } from '../../core/math';
import type { MechanicsHitInfo } from './damage';
import { UNSEEN_THROW } from './tuning';
import { hitCameFrom, isFarThrow, UnseenThrow } from './unseenThrow';

const CAP = UNSEEN_THROW.cap;
const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

describe('UnseenThrow: what throws from beyond sight may take', () => {
  it('allows the final damage it is given, up to what is left; then nothing', () => {
    const u = new UnseenThrow();
    expect(CAP).toBe(24);
    expect(u.allows(8)).toBe(8);
    expect(u.allows(100)).toBe(CAP);
    u.took(20);
    expect(u.allows(8)).toBe(CAP - 20);
    expect(u.allows(3)).toBe(3);
    u.took(CAP - 20);
    expect(u.allows(8)).toBe(0);
  });

  it('asking changes nothing: only health really lost counts', () => {
    const u = new UnseenThrow();
    for (let i = 0; i < 10; i++) expect(u.allows(100)).toBe(CAP);
    u.took(5); // allowed 24, but only 5 were lost
    expect(u.allows(100)).toBe(CAP - 5);
  });

  it('fractions that add up to the cap leave nothing', () => {
    const u = new UnseenThrow();
    for (let i = 0; i < 240; i++) u.took(CAP / 240);
    expect(u.allows(8)).toBe(0);
  });

  it('seeing the player starts it afresh, for that enemy alone', () => {
    const [a, b] = [new UnseenThrow(), new UnseenThrow()];
    a.took(CAP);
    expect(b.allows(100)).toBe(CAP);
    b.took(CAP);
    a.saw();
    expect(a.allows(100)).toBe(CAP);
    expect(b.allows(8)).toBe(0);
  });
});

describe('isFarThrow', () => {
  const me = at(3, 0, 0);
  it('strictly past the range', () => {
    expect(isFarThrow(at(3, 0, 26), me, 26, dist3)).toBe(false);
    expect(isFarThrow(at(3, 0, 26.01), me, 26, dist3)).toBe(true);
    expect(isFarThrow(at(3, 0, 25), me, 24, dist3)).toBe(true); // the range is the caller's
  });

  it('by the measure it is given', () => {
    const above = at(3, 15, 24); // 24 m away in plan, 28.3 m in all
    expect(isFarThrow(above, me, 26, dist3)).toBe(true);
    expect(isFarThrow(above, me, 26, distXZ)).toBe(false);
  });

  it('no recorded release: never far, whatever the measure would say', () => {
    expect(isFarThrow(undefined, me, 26, () => Infinity)).toBe(false);
  });
});

describe('hitCameFrom: where a hit came from', () => {
  const hit = (extra: Partial<MechanicsHitInfo> & { thrownFrom?: Vec3 } = {}): HitInfo => ({ attackerId: 1, kind: 'shuriken', damage: 8, knockback: at(0, 0, 0), pos: at(0, 1, 0), heavy: false, ...extra });
  it('the ground under the place it was thrown from, asked from that height', () => {
    const asked: number[][] = [];
    const from = at(3, 5.2, -7);
    expect(hitCameFrom(hit({ thrownFrom: from }), (x, z, y) => (asked.push([x, z, y]), 4))).toEqual(at(3, 4, -7));
    expect(asked).toEqual([[3, -7, 5.2]]);
    expect(from).toEqual(at(3, 5.2, -7));
  });
  it('a hit that does not say tells nothing: a blade, a burst, ground he left burning', () => {
    for (const kind of ['swipe', 'fire', 'shuriken'] as const) expect(hitCameFrom(hit({ kind }), () => 0)).toBeNull();
  });
});

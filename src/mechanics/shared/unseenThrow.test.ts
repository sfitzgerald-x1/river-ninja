import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { dist3, distXZ, type Vec3 } from '../../core/math';
import type { MechanicsHitInfo } from './damage';
import { UNSEEN_THROW } from './tuning';
import { hitCameFrom, isFarThrow, UnseenThrow } from './unseenThrow';

const CAP = UNSEEN_THROW.cap;
const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const hit = (extra: Partial<MechanicsHitInfo> & { thrownFrom?: Vec3 } = {}): HitInfo => ({ attackerId: 1, kind: 'shuriken', damage: 8, knockback: at(0, 0, 0), pos: at(0, 1, 0), heavy: false, ...extra });

describe('UnseenThrow: what throws from beyond sight may take', () => {
  it('allows the hit\'s damage, or the final damage it is given, up to what is left; then nothing', () => {
    const u = new UnseenThrow();
    expect(CAP).toBe(24);
    expect(u.allows(hit())).toBe(8);
    expect(u.allows(hit(), 12)).toBe(12);
    expect(u.allows(hit(), 100)).toBe(CAP);
    u.took(20);
    expect(u.allows(hit())).toBe(CAP - 20);
    expect(u.allows(hit(), 3)).toBe(3);
    u.took(CAP - 20);
    expect(u.allows(hit())).toBe(0);
  });

  it('asking changes nothing: only health really lost counts', () => {
    const u = new UnseenThrow();
    for (let i = 0; i < 10; i++) expect(u.allows(hit(), 100)).toBe(CAP);
    u.took(5); // allowed 24, but only 5 were lost
    expect(u.allows(hit(), 100)).toBe(CAP - 5);
  });

  it('fractions that add up to the cap leave nothing', () => {
    const u = new UnseenThrow();
    for (let i = 0; i < 240; i++) u.took(CAP / 240);
    expect(u.allows(hit())).toBe(0);
  });

  it('seeing the player starts it afresh, for that enemy alone', () => {
    const [a, b] = [new UnseenThrow(), new UnseenThrow()];
    a.took(CAP);
    expect(b.allows(hit(), 100)).toBe(CAP);
    b.took(CAP);
    a.saw();
    expect(a.allows(hit(), 100)).toBe(CAP);
    expect(b.allows(hit())).toBe(0);
  });
});

describe('isFarThrow', () => {
  const me = at(3, 0, 0);
  it('strictly past the range', () => {
    expect(isFarThrow(hit(), me, at(3, 0, 26), 26, dist3)).toBe(false);
    expect(isFarThrow(hit(), me, at(3, 0, 26.01), 26, dist3)).toBe(true);
    expect(isFarThrow(hit(), me, at(3, 0, 25), 24, dist3)).toBe(true); // the range is the caller's
  });

  it('by the measure it is given, from the receiver to the release', () => {
    const above = at(3, 15, 24); // 24 m away in plan, 28.3 m in all
    for (const [h, attacker] of [[hit(), above], [hit({ thrownFrom: above }), me]] as const) {
      expect(isFarThrow(h, me, attacker, 26, dist3)).toBe(true);
      expect(isFarThrow(h, me, attacker, 26, distXZ)).toBe(false);
    }
  });

  it('from the release when the hit carries it, else from the attacker as it lands', () => {
    const [near, far] = [at(3, 0, 10), at(3, 0, 40)];
    expect(isFarThrow(hit({ thrownFrom: far }), me, near, 26, dist3)).toBe(true);
    expect(isFarThrow(hit({ thrownFrom: near }), me, far, 26, dist3)).toBe(false);
    expect(isFarThrow(hit(), me, near, 26, dist3)).toBe(false);
    expect(isFarThrow(hit(), me, far, 26, dist3)).toBe(true);
  });

  it('only what is thrown: shurikens and Fire marked so, not a burn tick or a blade', () => {
    const far = at(3, 0, 40);
    expect(isFarThrow(hit({ kind: 'fire', thrown: true }), me, far, 26, dist3)).toBe(true);
    expect(isFarThrow(hit({ kind: 'fire' }), me, far, 26, dist3)).toBe(false);
    expect(isFarThrow(hit({ kind: 'swipe', thrownFrom: far }), me, far, 26, dist3)).toBe(false);
  });
});

describe('hitCameFrom: where a hit came from', () => {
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

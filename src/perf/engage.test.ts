import { describe, expect, it } from 'vitest';
import type { Actor } from '../core/contract';
import type { Box3 } from '../core/math';
import { pickArenaBoss, StandPoint, type StandPhysics } from './engage';

const actor = (id: number, x: number, z: number, o: { faction?: string; boss?: string; alive?: boolean } = {}) =>
  ({ id, faction: o.faction ?? 'enemy', pos: { x, y: 0, z }, yaw: 0, alive: () => o.alive ?? true, view: () => ({ boss: o.boss }) }) as unknown as Actor;

describe('engage: the intended arena boss', () => {
  const player = actor(0, 0, 0, { faction: 'player' });
  it('picks the alive boss nearest the start, not the biggest enemy or a boss in another arena', () => {
    const near = actor(2, 20, 0, { boss: 'banditKing' });
    const far = actor(3, 60, 0, { boss: 'dragonEmpress' });
    const grunt = actor(1, 5, 0);
    expect(pickArenaBoss([player, grunt, far, near], player)).toEqual({ actor: near, id: 'banditKing' });
    expect(pickArenaBoss([player, grunt, actor(4, 10, 0, { boss: 'shogun', alive: false }), far], player)!.id).toBe('dragonEmpress');
    expect(pickArenaBoss([player, grunt, actor(5, 200, 0, { boss: 'shogun' })], player)).toBeNull();
  });
});

describe('engage: a hazard-safe stand point', () => {
  // a flat floor at y 0, a kill volume x > 4, deep water z < -3, a solid post at (0, 7)
  const inside = (b: Box3, x0: number, z0: number, x1: number, z1: number) => b.max.x > x0 && b.min.x < x1 && b.max.z > z0 && b.min.z < z1;
  const physics: StandPhysics = {
    groundHeight: (_x, _z, _from, out) => {
      const o = out ?? { y: 0, solid: null };
      o.y = 0;
      o.solid = null;
      return o;
    },
    inZone: (b, kind) => (kind === 'killVolume' ? inside(b, 4, -100, 100, 100) : inside(b, -100, -100, 100, -3)),
    isFree: (b) => !inside(b, -0.5, 6.5, 0.5, 7.5),
  };
  const stand = new StandPoint(physics, { bounds: { min: { x: -100, y: -10, z: -100 }, max: { x: 100, y: 50, z: 100 } } });
  it('in front of the boss when that is safe', () => {
    const p = stand.near({ x: 0, y: 0, z: 0 }, Math.PI)!; // facing -z: 6 m in front is (0, -6) — deep water (z < -3), so not there
    expect(stand.safe(p.x, p.z, 0)).toBe(true);
    const q = stand.near({ x: 0, y: 0, z: 0 }, -Math.PI / 2)!; // facing -x: (-6, 0) is safe
    expect(q.x).toBeCloseTo(-6, 6);
    expect(q.z).toBeCloseTo(0, 6);
  });
  it('never in a kill volume, deep water or a solid; round him instead, else null', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const p = stand.near({ x: 0, y: 0, z: 0 }, yaw);
      expect(p, `yaw ${yaw}`).not.toBeNull();
      expect(stand.safe(p!.x, p!.z, 0)).toBe(true);
      expect(p!.x + 0.35).toBeLessThanOrEqual(4);
      expect(p!.z - 0.35).toBeGreaterThanOrEqual(-3);
    }
    // facing +x (into the kill volume): not in front
    const p = stand.near({ x: 0, y: 0, z: 0 }, Math.PI / 2)!;
    expect(p.x).toBeLessThan(4);
    // boxed in everywhere: null
    const none = new StandPoint({ ...physics, isFree: () => false }, { bounds: { min: { x: 0, y: -10, z: 0 }, max: { x: 0, y: 0, z: 0 } } });
    expect(none.near({ x: 0, y: 0, z: 0 }, 0)).toBeNull();
  });
});

describe('engage: the fallback pose on stacked floors', () => {
  // a ground floor at y 0 everywhere and, over x < 0, an upper floor at y 5 (found only when querying from above 5);
  // the upper floor's west half (x < −10) is a kill volume
  const physics: StandPhysics = {
    groundHeight: (x, _z, from = Infinity, out) => {
      const o = out ?? { y: 0, solid: null };
      o.y = x < 0 && from >= 5 ? 5 : 0;
      o.solid = null;
      return o;
    },
    inZone: (b, kind) => kind === 'killVolume' && b.min.x < -10 && b.max.y > 5,
    isFree: () => true,
  };
  const level = { bounds: { min: { x: -100, y: -10, z: -100 }, max: { x: 100, y: 50, z: 100 } } };
  it('returns the EXACT validated pose for the floor it was asked about (placement uses it, no re-query)', () => {
    const stand = new StandPoint(physics, level);
    expect({ ...stand.at(-5, 0, 5)! }).toEqual({ x: -5, y: 5, z: 0 }); // the upper floor
    expect({ ...stand.at(-5, 0, 0)! }).toEqual({ x: -5, y: 0, z: 0 }); // the floor under it
    expect(stand.at(-20, 0, 5)).toBeNull(); // upper floor, but in the kill volume
  });
  it('a boss with no safe point round him falls back to the spawn pose on the spawn floor — or to nothing', () => {
    const stand = new StandPoint({ ...physics, inZone: (b, kind) => kind === 'killVolume' && b.max.y > 5 && b.min.x < 0 && Math.abs(b.min.z) < 20 }, level);
    // the boss on the upper floor, every point round him lethal
    expect(stand.near({ x: -5, y: 5, z: 0 }, 0)).toBeNull();
    // the spawn on the upper floor further along z is safe: that exact pose (y 5, not the ground floor under it)
    expect({ ...stand.at(-5, 30, 5)! }).toEqual({ x: -5, y: 5, z: 30 });
    // the spawn in the lethal strip too: no pose — the page fails the workload before moving the player
    expect(stand.at(-5, 0, 5)).toBeNull();
  });
});

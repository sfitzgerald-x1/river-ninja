// THE HUNT's pure rules (hunt.ts): its ground (the bounds polygon, the exact on-trail test, the glades), the player's
// pace, the notice by ear and the MEMBERSHIP validation — the contract's `Hunt` doc (#449) and the Lead's numbers.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Hunt, Level } from '../../core/contract';
import { HUNT, HuntGround, hears, huntMembership, huntOfSpawn, huntsOf, insidePolygon, paceOf } from './hunt';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, spawn } from './testkit';

const SQUARE = [{ x: -20, z: -20 }, { x: 20, z: -20 }, { x: 20, z: 20 }, { x: -20, z: 20 }];
const levelWith = (hunts: Hunt[], paths: Level['paths'] = [], enemies: EnemySpawn[] = []): Level => {
  const l = flatLevel();
  return { ...l, paths, hunts, spawns: { ...l.spawns, enemies } };
};

describe('the hunt: its ground and the notice by ear', () => {
  it('reads Level.hunts and ambush.hunt; the tuning is PHANTOM_AI.hunt', () => {
    const h: Hunt = { id: 4, bounds: SQUARE, trails: [] };
    expect(huntsOf(levelWith([h]))).toEqual([h]);
    expect(huntsOf(flatLevel())).toEqual([]);
    expect(huntOfSpawn({ at: at(0, 0, 0), radius: 0, hunt: 4 })).toBe(4);
    expect(huntOfSpawn({ at: at(0, 0, 0), radius: 5 })).toBeNull();
    expect(PHANTOM_AI.hunt).toBe(HUNT);
  });
  it('GEOMETRY: the bounds polygon — inside, outside, edges and vertices inside, either winding', () => {
    expect(insidePolygon(SQUARE, 0, 0)).toBe(true);
    expect(insidePolygon(SQUARE, 25, 0)).toBe(false);
    expect(insidePolygon(SQUARE, 20, 5)).toBe(true); // on an edge
    expect(insidePolygon(SQUARE, 20, 20)).toBe(true); // a vertex
    expect(insidePolygon(SQUARE, 20.001, 5)).toBe(false);
    expect(insidePolygon([...SQUARE].reverse(), 0, 0)).toBe(true);
    const L = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 4 }, { x: 4, z: 4 }, { x: 4, z: 10 }, { x: 0, z: 10 }];
    expect(insidePolygon(L, 2, 8)).toBe(true);
    expect(insidePolygon(L, 8, 8)).toBe(false); // the L's notch
  });
  it('ON A TRAIL: XZ ≤ trailHalf (2.5 m) to the nearest segment of a named path (exact), or inside a clearing; paths not joined; other paths do not count', () => {
    const paths = [
      { id: 'trail', points: [at(-20, 0, 0), at(20, 0, 0)], width: 3.5 },
      { id: 'spur', points: [at(5, 0, 6), at(5, 0, 18)], width: 3.5 },
      { id: 'road', points: [at(0, 0, -20), at(0, 0, 20)], width: 4 },
    ] as Level['paths'];
    const h: Hunt = { id: 1, bounds: SQUARE, trails: ['trail', 'spur'], clearings: [{ pos: at(-10, 0, 12), radius: 4.5 }] };
    const g = new HuntGround(levelWith([h], paths), h);
    expect(g.onTrail(5.2, 2.5)).toBe(true); // exactly trailHalf: on
    expect(g.onTrail(5.2, 2.5001)).toBe(false);
    expect(g.onTrail(5.2, 3.0)).toBe(false); // the gap between the trail and the spur's start (not joined)
    expect(g.onTrail(7.5, 10)).toBe(true); // the spur
    expect(g.onTrail(0.4, -10.3)).toBe(false); // on the road: not one of its trails
    expect(g.onTrail(-10, 16.5)).toBe(true); // a clearing's edge (closed disk)
    expect(g.onTrail(-10, 16.51)).toBe(false);
    expect(g.onTrail(40, 0)).toBe(false);
  });
  it('PACE: still < 0.5 m/s whatever his state; crouch-walking = sneak; walk ≤ walkSpeed; run ≤ runSpeed; sprint', () => {
    expect(paceOf(0.2, false)).toBe('still');
    expect(paceOf(0.2, true)).toBe('still');
    expect(paceOf(2.2, true)).toBe('sneak');
    expect(paceOf(3.5, false)).toBe('walk');
    expect(paceOf(8.5, false)).toBe('run');
    expect(paceOf(12.5, false)).toBe('sprint');
  });
  it('NOTICE BY EAR: on a trail 9 / 11 / 14 m, off 12 / 14 / 16 m (any direction, no cone); a sneak 3 m from the front half only (± 90° inclusive); still never', () => {
    const post = at(0, 0, 0), yaw = 0; // facing +Z
    for (const [pace, onT, r] of [['walk', true, 9], ['run', true, 11], ['sprint', true, 14], ['walk', false, 12], ['run', false, 14], ['sprint', false, 16]] as const) {
      for (const bearing of [0, Math.PI / 2, Math.PI]) {
        expect(hears(post, yaw, at(Math.sin(bearing) * r, 0, Math.cos(bearing) * r), pace, onT)).toBe(true); // the edge: heard
        expect(hears(post, yaw, at(Math.sin(bearing) * (r + 0.01), 0, Math.cos(bearing) * (r + 0.01)), pace, onT)).toBe(false);
      }
    }
    expect(hears(post, yaw, at(0, 0, 3), 'sneak', true)).toBe(true); // in front, at 3 m
    expect(hears(post, yaw, at(2.9, 0, 0), 'sneak', false)).toBe(true); // exactly at its side: the boundary is the front half
    expect(hears(post, yaw, at(2.9, 0, -0.01), 'sneak', false)).toBe(false); // just behind the side
    expect(hears(post, yaw, at(0, 0, -1.2), 'sneak', true)).toBe(false); // from behind: silent to it
    expect(hears(post, yaw, at(0, 0, 3.01), 'sneak', true)).toBe(false);
    expect(hears(post, yaw, at(0, 0, 0.5), 'still', true)).toBe(false);
    expect(HUNT.strikers).toBe(3);
    expect(HUNT.drawnShadows).toBe(4);
  });
  it('MEMBERSHIP: a hunt group only if EVERY spawn of the groupId is an ambush phantom of the SAME hunt posted inside its bounds, and no boss group', () => {
    const h: Hunt = { id: 1, bounds: SQUARE, trails: [] };
    const hunter = (id: number, g: number, x: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, 0), 0, 'phantom', { groupId: g, ambush: { at: at(x, 0, 0), radius: 0, hunt: 1 }, ...extra });
    const en = [
      hunter(10, 100, 0), // lone, valid
      hunter(11, 101, 1), hunter(12, 101, 2), // a pair, valid
      hunter(13, 102, 3), spawn(14, at(4, 0, 0), 0, 'blade', { groupId: 102 }), // a blade in the group: invalid
      hunter(15, 103, 30), // posted outside the bounds: invalid
      hunter(16, 104, 5), spawn(17, at(6, 0, 0), 0, 'phantom', { groupId: 104, ambush: { at: at(6, 0, 0), radius: 3 } }), // a member without the hunt: invalid
      hunter(18, 105, 7, { ambush: { at: at(7, 0, 0), radius: 0, hunt: 9 } }), // names no existing hunt
      hunter(19, 106, 8), { ...spawn(20, at(9, 0, 0), 0, 'phantom', { groupId: 106 }), kind: 'shogun' as const }, // a boss's group
    ];
    const m = huntMembership(levelWith([h], [], en));
    expect([...(m.groups.get(1) ?? [])].sort()).toEqual([100, 101]);
    expect(m.errors.length).toBe(5);
    const dup = huntMembership(levelWith([h, { ...h }], [{ id: 'x', points: [at(0, 0, 0)], width: 1 }] as Level['paths']));
    expect(dup.errors.some((e) => e.includes('duplicate'))).toBe(true);
  });
});

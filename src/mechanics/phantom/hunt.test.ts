// THE HUNT's pure rules (hunt.ts): its ground (the bounds polygon, the on-trail grid), the player's pace and the
// notice by ear — the Mechanics Lead's accepted contract text and numbers.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { HUNT, hears, huntOfSpawn, huntsOf, insidePolygon, paceOf, TrailGrid, type Hunt } from './hunt';
import { at, flatLevel } from './testkit';

const SQUARE = [{ x: -20, z: -20 }, { x: 20, z: -20 }, { x: 20, z: 20 }, { x: -20, z: 20 }];
const levelWith = (hunts: Hunt[], paths: Level['paths'] = []): Level => ({ ...flatLevel(), paths, hunts } as Level);

describe('the hunt: its ground and the notice by ear', () => {
  it('reads Level.hunts and ambush.hunt (the contract, local copy)', () => {
    const h: Hunt = { id: 4, bounds: SQUARE, trails: [] };
    expect(huntsOf(levelWith([h]))).toEqual([h]);
    expect(huntsOf(flatLevel())).toEqual([]);
    expect(huntOfSpawn({ at: at(0, 0, 0), radius: 0, hunt: 4 })).toBe(4);
    expect(huntOfSpawn({ at: at(0, 0, 0), radius: 5 })).toBeNull();
  });
  it('the bounds polygon: inside, outside, on an edge, either winding', () => {
    expect(insidePolygon(SQUARE, 0, 0)).toBe(true);
    expect(insidePolygon(SQUARE, 25, 0)).toBe(false);
    expect(insidePolygon(SQUARE, 20, 5)).toBe(true); // on an edge
    expect(insidePolygon([...SQUARE].reverse(), 0, 0)).toBe(true);
    const L = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 4 }, { x: 4, z: 4 }, { x: 4, z: 10 }, { x: 0, z: 10 }];
    expect(insidePolygon(L, 2, 8)).toBe(true);
    expect(insidePolygon(L, 8, 8)).toBe(false); // the L's notch
  });
  it('ON A TRAIL: within trailHalf (2.5 m) of a named path, or inside a clearing; other paths do not count', () => {
    const paths = [
      { id: 'trail', points: [at(-20, 0, 0), at(20, 0, 0)], width: 3.5 },
      { id: 'road', points: [at(0, 0, -20), at(0, 0, 20)], width: 4 },
    ] as Level['paths'];
    const h: Hunt = { id: 1, bounds: SQUARE, trails: ['trail'], clearings: [{ pos: at(10, 0, 12), radius: 4.5 }] };
    const g = new TrailGrid(levelWith([h], paths), h);
    expect(g.on(5.2, 0.4)).toBe(true);
    expect(g.on(5.2, 2.2)).toBe(true);
    expect(g.on(5.2, 3.6)).toBe(false); // beyond 2.5 m of the line
    expect(g.on(0.4, 10.3)).toBe(false); // on the road: not one of its trails
    expect(g.on(10.4, 12.4)).toBe(true); // in the clearing
    expect(g.on(40, 0)).toBe(false); // outside the grid
  });
  it('PACE: still < 0.5 m/s; sneak; walk ≤ walkSpeed; run ≤ runSpeed; sprint', () => {
    expect(paceOf(0.2, false)).toBe('still');
    expect(paceOf(0.2, true)).toBe('still');
    expect(paceOf(2.2, true)).toBe('sneak');
    expect(paceOf(3.5, false)).toBe('walk');
    expect(paceOf(8.5, false)).toBe('run');
    expect(paceOf(12.5, false)).toBe('sprint');
  });
  it('NOTICE BY EAR: on a trail 9 / 11 / 14 m, off 12 / 14 / 16 m (any direction, no cone); sneaking 3 m, front half only; still never', () => {
    const post = at(0, 0, 0), yaw = 0; // facing +Z
    for (const [pace, onT, r] of [['walk', true, 9], ['run', true, 11], ['sprint', true, 14], ['walk', false, 12], ['run', false, 14], ['sprint', false, 16]] as const) {
      for (const bearing of [0, Math.PI / 2, Math.PI]) {
        const near = at(Math.sin(bearing) * (r - 0.05), 0, Math.cos(bearing) * (r - 0.05));
        const far = at(Math.sin(bearing) * (r + 0.05), 0, Math.cos(bearing) * (r + 0.05));
        expect(hears(post, yaw, near, pace, onT)).toBe(true);
        expect(hears(post, yaw, far, pace, onT)).toBe(false);
      }
    }
    expect(hears(post, yaw, at(0, 0, 2.9), 'sneak', true)).toBe(true); // in front
    expect(hears(post, yaw, at(2.9, 0, 0.01), 'sneak', false)).toBe(true); // at its side (just in front)
    expect(hears(post, yaw, at(0, 0, -1.2), 'sneak', true)).toBe(false); // from behind: silent to it
    expect(hears(post, yaw, at(0, 0, 3.1), 'sneak', true)).toBe(false); // beyond 3 m
    expect(hears(post, yaw, at(0, 0, 0.5), 'still', true)).toBe(false);
    expect(HUNT.strikers).toBe(3);
    expect(HUNT.drawnShadows).toBe(4);
  });
});

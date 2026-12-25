// THE ARENA: a member who has arrived keeps to what holds for the player, the open act's ground and its strip (the Lead, 25 Dec).
import { describe, expect, it } from 'vitest';
import type { Battle, Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { arrivedInAct, inArena, nearestInArena, onActiveGround, setActiveActGround, setArrivedInAct, setBattleWon, wrongSide, type GardenBattleV2 } from './battle';

const SPRING = [box3(0, -5, 0, 20, 30, 20)], SUMMER = [box3(20, -5, 0, 40, 30, 20)];
const garden = { groupId: 7, ids: [1, 2], ground: [...SPRING, ...SUMMER], strip: 4, acts: [{ ids: [1], ground: SPRING }, { ids: [2], ground: SUMMER }] } as unknown as GardenBattleV2;
const plain = { groupId: 8, ids: [3], ground: [box3(-40, -5, -40, -20, 30, -20)] } as unknown as Battle;
const world = (): PhysicsWorld =>
  new PhysicsWorld({ terrain: terrainFromFn(-80, -80, 4, 41, 41, () => 0), solids: [], zones: [], rivers: [], bounds: box3(-80, -20, -80, 80, 60, 80), battles: [garden as unknown as Battle, plain], spawns: { enemies: [] } } as unknown as Level);
const red = { id: 1, groupId: 7 }, waiting = { id: 2, groupId: 7 }, guard = { id: 3, groupId: 8 }, stray = { id: 9 };
/** The runner's part: spring is open and the red has arrived in it; the second member still waits for summer. */
const open = (w: PhysicsWorld, ground = SPRING, ids: number[] = [1]): Set<number> => {
  const arrived = new Set(ids);
  setActiveActGround(w, 7, ground);
  setArrivedInAct(w, 7, arrived);
  return arrived;
};

describe('the arena of an open act', () => {
  it('is for a member exactly what onActiveGround is for the player, strip and all', () => {
    const w = world();
    open(w);
    let inside = 0, outside = 0;
    for (let x = -10; x <= 50; x += 0.5) for (let z = -10; z <= 30; z += 0.5) {
      const a = inArena(w, red, x, z), p = onActiveGround(w, garden as unknown as Battle, x, z);
      if (a !== p) throw new Error(`(${x}, ${z}): the member ${a}, the player ${p}`);
      if (a) inside++;
      else outside++;
    }
    expect(inside).toBeGreaterThan(1000);
    expect(outside).toBeGreaterThan(1000);
  });
  it('ends at the strip of the open act, where the whole garden still counts as his ground', () => {
    const w = world();
    open(w);
    expect(inArena(w, red, 10, 10), 'on the ground').toBe(true);
    expect(inArena(w, red, 23.5, 10), 'on the strip').toBe(true);
    expect(inArena(w, red, 26.5, 10), "2.5 m past the strip, on summer's ground").toBe(false);
    expect(wrongSide(w, red, 26.5, 10), 'the control: by memberGround that place is still his').toBe(false);
    expect(inArena(w, red, 10, -6), 'past the strip, on no ground').toBe(false);
    setActiveActGround(w, 7, SUMMER);
    expect(inArena(w, red, 26.5, 10), 'the next act is open: now it is').toBe(true);
    expect(inArena(w, red, 10, 10), "and spring's lawn is not").toBe(false);
  });
  it('binds nobody while no act is open, in a won battle, in a battle without acts, or without a battle', () => {
    const w = world();
    expect(inArena(w, red, 60, 60), 'no act open yet').toBe(true);
    expect(inArena(w, guard, 60, 60), 'a battle without acts').toBe(true);
    expect(inArena(w, stray, 60, 60), 'nobody of any battle').toBe(true);
    open(w);
    expect(inArena(w, red, 60, 60)).toBe(false);
    setBattleWon(w, 7, true);
    expect(inArena(w, red, 60, 60), 'won').toBe(true);
  });
  it('holds only whoever the runner says has arrived, and from the step it says so', () => {
    const w = world();
    setActiveActGround(w, 7, SPRING);
    expect(inArena(w, red, 60, 60), 'an act is open, but the runner has named nobody: nothing moves').toBe(true);
    const arrived = open(w);
    expect(arrivedInAct(w, red)).toBe(true);
    expect(inArena(w, red, 60, 60)).toBe(false);
    expect(arrivedInAct(w, waiting), "summer's man at his post").toBe(false);
    expect(inArena(w, waiting, 30, 10), 'his post in the next quarter is his').toBe(true);
    expect(inArena(w, waiting, 60, 60), 'and so is his way in').toBe(true);
    arrived.add(2);
    expect(inArena(w, waiting, 60, 60), 'the same set, changed by the runner: he has arrived').toBe(false);
    setArrivedInAct(w, 7, null);
    expect(inArena(w, red, 60, 60), 'the runner takes its word back').toBe(true);
  });
  it('gives one way back: the nearest place on the open ground itself, and none to whoever is not held', () => {
    const w = world();
    expect(nearestInArena(w, red, { x: 26.5, y: 0, z: 10 }), 'nobody named').toBeNull();
    open(w);
    expect(nearestInArena(w, waiting, { x: 26.5, y: 0, z: 10 }), "summer's man is not held").toBeNull();
    expect(nearestInArena(w, guard, { x: 26.5, y: 0, z: 10 }), 'a battle without acts').toBeNull();
    const back = nearestInArena(w, red, { x: 26.5, y: 3, z: 10 })!;
    expect(back).toEqual({ x: 19.75, y: 3, z: 10 });
    expect(inArena(w, red, back.x, back.z, back.y)).toBe(true);
    expect(nearestInArena(w, red, { x: 30, y: 0, z: 26 }), 'past a corner').toEqual({ x: 19.75, y: 0, z: 19.75 });
    expect(nearestInArena(w, red, { x: 10, y: 0, z: 10 }), 'already inside: where he stands').toEqual({ x: 10, y: 0, z: 10 });
    for (let x = -12; x <= 52; x += 1.5) for (let z = -12; z <= 32; z += 1.5) {
      const q = nearestInArena(w, red, { x, y: 0, z })!;
      if (!inArena(w, red, q.x, q.z, q.y)) throw new Error(`from (${x}, ${z}) the way back (${q.x}, ${q.z}) is outside`);
    }
    setBattleWon(w, 7, true);
    expect(nearestInArena(w, red, { x: 26.5, y: 0, z: 10 }), 'won').toBeNull();
  });
});

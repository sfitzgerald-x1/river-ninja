import { describe, expect, it } from 'vitest';
import type { Level, River } from './contract';
import { PhysicsWorld } from './physics';
import { makeTestLevel } from './testLevel';

// Review #101: waterAt must see in-place edits to a river's points and widths (no stale broad-phase cache).
describe('waterAt reads river geometry live', () => {
  const setup = (x0: number) => {
    const base = makeTestLevel();
    const probe = new PhysicsWorld({ ...base, rivers: [] });
    const top = Math.max(probe.terrainHeight(x0, 0), probe.terrainHeight(x0 + 3, 0), probe.terrainHeight(x0 + 20, 0)) + 3;
    const river: River = { points: [{ x: x0, y: -50 }, { x: x0, y: 50 }], widths: [2, 2], surfaceY: [top, top], flow: 0 };
    const level: Level = { ...base, rivers: [river] };
    return { level, river };
  };
  it('widening a river in place makes the new area wet (warm world and fresh world)', () => {
    const { level, river } = setup(0);
    const w = new PhysicsWorld(level);
    expect(w.waterAt(3, 0)).toBeNull();
    river.widths[0] = 10;
    river.widths[1] = 10;
    expect(w.waterAt(3, 0)).not.toBeNull();
    expect(new PhysicsWorld(level).waterAt(3, 0)).not.toBeNull();
  });
  it('replacing the centre line with a translated same-length array moves the water', () => {
    const { level, river } = setup(0);
    const w = new PhysicsWorld(level);
    expect(w.waterAt(20, 0)).toBeNull();
    river.points = [{ x: 20, y: -50 }, { x: 20, y: 50 }];
    expect(w.waterAt(20, 0)).not.toBeNull();
  });
});

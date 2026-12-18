import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../../core/physics';
import { makeTestLevel } from '../../../core/testLevel';
import { cropLevel, freezeLevel, frozenLevelSource, thawLevel } from './frozenLevel';

describe('frozen test levels (cropLevel / freezeLevel / thawLevel)', () => {
  const full = makeTestLevel();
  const b = full.bounds;
  // the middle half of the range in plan
  const box = {
    min: { x: b.min.x + (b.max.x - b.min.x) * 0.25, z: b.min.z + (b.max.z - b.min.z) * 0.25 },
    max: { x: b.min.x + (b.max.x - b.min.x) * 0.75, z: b.min.z + (b.max.z - b.min.z) * 0.75 },
  };
  const piece = cropLevel(full, box, { name: 'piece' });

  it('crop: keeps whole every solid / zone / fort that meets the box, drops the rest and the decor; terrain is the same vertices', () => {
    const meets = (bb: { min: { x: number; z: number }; max: { x: number; z: number } }) => bb.max.x >= box.min.x && bb.min.x <= box.max.x && bb.max.z >= box.min.z && bb.min.z <= box.max.z;
    expect(piece.solids.map((s) => s.id)).toEqual(full.solids.filter((s) => meets(s.box)).map((s) => s.id));
    expect(piece.zones.map((z) => z.id)).toEqual(full.zones.filter((z) => meets(z.box)).map((z) => z.id));
    expect(piece.solids.length).toBeGreaterThan(0);
    expect(piece.solids.length).toBeLessThan(full.solids.length);
    expect(piece.decor).toEqual([]);
    expect(piece.terrain.cols).toBe(full.terrain.cols); // the same grid: lookups do the same arithmetic
    expect(piece.terrain.originX).toBe(full.terrain.originX);
    expect(piece.terrain.cellSize).toBe(full.terrain.cellSize);
    // a kept solid is the source's box exactly, and the source is not aliased
    const s0 = piece.solids[0];
    const f0 = full.solids.find((s) => s.id === s0.id)!;
    expect(s0.box).toEqual(f0.box);
    expect(s0).not.toBe(f0);
    s0.box.min.x -= 1;
    expect(f0.box.min.x).not.toBe(s0.box.min.x);
    s0.box.min.x += 1;
  });

  it('crop: physics inside the box is bit-identical to the source (ground and water at 400 points)', () => {
    const pf = new PhysicsWorld(full);
    const pp = new PhysicsWorld(piece);
    const cell = full.terrain.cellSize;
    let n = 0;
    for (let i = 0; i < 20; i++)
      for (let j = 0; j < 20; j++) {
        const x = box.min.x + cell + ((box.max.x - box.min.x - 2 * cell) * (i + 0.37)) / 20;
        const z = box.min.z + cell + ((box.max.z - box.min.z - 2 * cell) * (j + 0.61)) / 20;
        expect(pp.groundHeight(x, z).y).toBe(pf.groundHeight(x, z).y);
        const wf = pf.waterAt(x, z);
        const wp = pp.waterAt(x, z);
        expect(wp ? wp.surfaceY : null).toBe(wf ? wf.surfaceY : null);
        n++;
      }
    expect(n).toBe(400);
  });

  it('freeze → thaw is exact (heights bit for bit), gives a fresh object each time, and the module text loads', () => {
    const json = freezeLevel(piece);
    const a = thawLevel(json);
    const c = thawLevel(json);
    expect(a).toEqual(piece);
    expect(a).not.toBe(c);
    expect(a.terrain.heights).not.toBe(c.terrain.heights);
    for (let i = 0; i < piece.terrain.heights.length; i++) expect(Object.is(a.terrain.heights[i], piece.terrain.heights[i])).toBe(true);
    expect(json.length).toBeLessThan(freezeLevel(full).length); // only the window's heights are stored
    const src = frozenLevelSource(piece, 'PIECE', 'the middle of the greybox range');
    expect(src).toContain('export const PIECE = ');
    const m = /export const PIECE = (".*");\n$/s.exec(src);
    expect(m).not.toBeNull();
    expect(thawLevel(JSON.parse(m![1]) as string)).toEqual(piece);
    // the whole greybox range also round-trips (no crop)
    const whole = thawLevel(freezeLevel(full));
    expect(whole.solids).toEqual(full.solids);
    expect(whole.terrain.heights).toEqual(full.terrain.heights);
    expect(whole.decor).toEqual([]);
  });
});

// NOTHING THROUGH A FALL'S CURTAIN (the captain's blocker on the seam head: two terrain cones through the pond out-fall's
// sheet at (−12, −56)): on the assembled ascent, seeds 1, 2, 3, 7, 42, no ground or solid stands > 0.1 m over a plunge
// pool inside any curtain footprint, and every curtain lands in water. Mutations: a terrain vertex raised 1 m under the
// pond's out-fall; a rock solid set in its footprint.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { curtainFrame, curtainProblems, withFalls } from '../water';
import { buildAscent } from './build';
import { curtainThrough } from './validate';

describe('nothing through a fall curtain (assembled ascent)', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: every curtain clear and landing in water`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      const p = new PhysicsWorld(l);
      const c = curtainProblems(l, withFalls(l).falls ?? [], (x, z) => p.waterAt(x, z));
      console.log(`curtains (seed ${seed}): worst ${c.worst.map((w) => `${w.fall} ${w.over >= 0 ? '+' : ''}${w.over.toFixed(2)}`).join(', ')}`);
      expect(curtainThrough(l, p)).toEqual([]);
    });
  it('the rule bites: a vertex raised 1 m and a rock under the pond out-fall', { timeout: 120_000 }, () => {
    const base = buildAscent(1);
    const f = (withFalls(base).falls ?? []).find((q) => Math.hypot(q.lip.x + 12, q.lip.z + 56) < 3)!;
    // a rock solid in the sheet, 1.5 m past the lip toward the foot
    const rock = structuredClone(base);
    // a point inside the drawn sheet's footprint, past the lip's own column (the sheet's middle, along its flow)
    const fr = curtainFrame(f, base.rivers);
    let rx = f.lip.x, rz = f.lip.z;
    for (let d = 1.5; d < 12; d += 0.25) {
      const x = f.lip.x + f.dir.x * d, z = f.lip.z + f.dir.z * d;
      if (fr.inFoot(x, z)) { rx = x; rz = z; break; }
    }
    rock.solids.push({ id: 99950, box: box3(rx - 0.6, f.foot.y - 1, rz - 0.6, rx + 0.6, f.foot.y + 2, rz + 0.6), material: 'rock', tag: 'rock', shape: 'cylinder' });
    expect(curtainThrough(rock, new PhysicsWorld(rock)).join(' ')).toMatch(/./);
    // a terrain vertex raised 1 m at the same spot
    const bump = structuredClone(base);
    const t = bump.terrain;
    const i = Math.round((rx - t.originX) / t.cellSize), j = Math.round((rz - t.originZ) / t.cellSize);
    const k = j * t.cols + i;
    t.heights[k] = new PhysicsWorld(base).terrainHeight(rx, rz) + 1;
    expect(curtainThrough(bump, new PhysicsWorld(bump)).join(' ')).toMatch(/./);
  });
});

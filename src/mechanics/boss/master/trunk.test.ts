// "Trees are scenery you collide with at the base" (user ruling), and the boss wards likewise: a 'trunk' / 'ward' top is
// never the Shogun master's standing place (the shared offTrunkTop after his own collision step) nor a footing his
// footwork, hops or dash may choose.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
import { at, engage, masterSpawn, setup, solid, templeHall } from './testkit';

const stem = (x: number, z: number, tag: 'trunk' | 'ward', h = 1.8): Solid => solid(box3(x - 0.7, 0, z - 0.7, x + 0.7, h, z + 0.7), 'wood', tag);

describe('the Shogun master and an un-standable top', () => {
  it('his footing check refuses a trunk top and a ward top (his footwork, hops); the floor beside it is a footing', () => {
    for (const tag of ['trunk', 'ward'] as const) {
      const lvl = templeHall();
      lvl.solids.push(stem(8, 0, tag));
      const w = setup(at(0, 0, -6), masterSpawn(at(4, 0, 0)), lvl);
      w.run(0.05);
      const m = w.master as unknown as { footOk(c: unknown, p: Vec3): boolean; pos: Vec3 };
      m.pos.y = 1.8;
      expect(m.footOk(w.ctx(), at(8, 1.8, 0)), `${tag} (from the top)`).toBe(false);
      m.pos.y = 0;
      expect(m.footOk(w.ctx(), at(5, 0, 0)), tag).toBe(true);
    }
  });

  it('put on a trunk top, he slides off and never rests there', () => {
    const lvl = templeHall();
    lvl.solids.push(stem(8, 0, 'trunk'));
    const w = setup(at(0, 0, -6), masterSpawn(at(4, 0, 0)), lvl);
    w.run(0.05);
    engage(w);
    Object.assign(w.master.pos, { x: 8, y: 1.8, z: 0 }); // (put there: his post is on the floor)
    let onTop = 0;
    for (let i = 0; i < 120; i++) {
      w.step();
      const p = w.master.pos;
      if (p.y > 1.7 && Math.abs(p.x - 8) < 0.7 && Math.abs(p.z) < 0.7) onTop++;
    }
    console.log(`[master-trunk] frames on the top: ${onTop} of 120; now at (${w.master.pos.x.toFixed(2)}, ${w.master.pos.y.toFixed(2)}, ${w.master.pos.z.toFixed(2)})`);
    expect(onTop).toBeLessThan(40);
    expect(w.master.pos.y).toBeLessThan(0.5);
  });
});

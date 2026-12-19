// "Trees are scenery you collide with at the base" (user ruling), and the boss wards likewise: a 'trunk' / 'ward' top is
// never a phantom's standing place (the shared offTrunkTop after its own collision step) nor an appear spot.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { standable } from './appear';
import { alertOn, at, flatLevel, setup, solid, spawn } from './testkit';

const stem = (x: number, z: number, tag: 'trunk' | 'ward', h = 1.8): Solid => solid(box3(x - 0.5, 0, z - 0.5, x + 0.5, h, z + 0.5), 'wood', tag);

describe('a phantom and an un-standable top', () => {
  it('an appear spot on a trunk top or a ward top is refused; the ground beside it is not', () => {
    for (const tag of ['trunk', 'ward'] as const) {
      const w = setup([spawn(101, at(8, 0, 0), 0)], at(0, 0, -6), flatLevel([stem(0, 0, tag)]), 0);
      w.run(0.05);
      expect(standable(w.ctx(), at(0, 1.8, 0)), tag).not.toBeNull();
      expect(standable(w.ctx(), at(2, 0, 0)), tag).toBeNull();
    }
  });

  it('a phantom put on a trunk top slides off and never rests there', () => {
    const w = setup([spawn(101, at(0, 1.8, 0), 0)], at(0, 0, -8), flatLevel([stem(0, 0, 'trunk')]), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    let onTop = 0;
    for (let i = 0; i < 120; i++) {
      w.step();
      if (ph.pos.y > 1.7 && Math.abs(ph.pos.x) < 0.5 && Math.abs(ph.pos.z) < 0.5) onTop++;
    }
    console.log(`[phantom-trunk] frames on the top after it was put there: ${onTop} of 120; now at (${ph.pos.x.toFixed(2)}, ${ph.pos.y.toFixed(2)}, ${ph.pos.z.toFixed(2)})`);
    expect(onTop).toBeLessThan(40);
    expect(ph.pos.y).toBeLessThan(0.5);
  });
});

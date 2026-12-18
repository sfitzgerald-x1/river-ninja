// NATURAL ROCK IS NOT A BOX (the captain's rule): validateRocks — no rock box > 0.5 m across unless a declared parkour
// face (`runnable` / `grab`), and every parkour face set ≥ 50 % into a slope. Mutations, then the ascent preview.
import { describe, expect, it, vi } from 'vitest';
import { box3 } from '../core/math';
import { LevelBuilder } from './builder';
import { buriedShare, roundRocks, validateRocks } from './landforms';
import { buildAscentPreview } from './relief';
import { ascent1ADraft } from './relief.draft';
import { TerrainComposer } from './terrain';

vi.setConfig({ testTimeout: 120_000 });

function flat(): LevelBuilder {
  const tc = new TerrainComposer(-20, -20, 1, 41, 41);
  // a 4 m bank along x = 5 (ground 0 west of it, 4 east of it)
  tc.forEachIn({ x0: -20, z0: -20, x1: 20, z1: 20 }, (i, x) => {
    tc.heights[i] = x >= 5 ? 4 : 0;
  });
  return new LevelBuilder('rocks', tc.toData());
}

describe('natural rock is not a box', () => {
  it('validateRocks catches a rock box and a free-standing parkour face; roundRocks fixes the first', () => {
    const b = flat();
    b.solid(box3(-10, -0.3, -10, -8, 1.5, -8), 'rock', { tag: 'rock' }); // a square block
    b.solid(box3(-10, -0.3, 0, -4, 1.2, 1.5), 'rock', { tag: 'outcrop' }); // a slab
    b.solid(box3(-2, -0.3, 8, -1.6, 0.4, 8.4), 'rock', { tag: 'rock' }); // a 0.4 m stone: allowed
    b.solid(box3(0, -0.3, -12, 1.4, 3.5, -6), 'rock', { tag: 'runnable' }); // a face standing free on the flat
    b.solid(box3(4.6, -0.3, -12, 6, 3.6, -6), 'rock', { tag: 'runnable' }); // a face set into the bank
    const lv = b.build(box3(-20, -10, -20, 20, 20, 20), { paper: '#fff', ink: '#000', wash: '#888', accent: '#f00', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 });
    const p = validateRocks(lv);
    expect(p.filter((m) => /natural rock is round/.test(m))).toHaveLength(2);
    expect(p.filter((m) => /standing free/.test(m))).toHaveLength(1);
    expect(buriedShare(b.hf, lv.solids[4].box)).toBeGreaterThanOrEqual(0.5);
    const r = roundRocks(b);
    expect(r).toEqual({ cylinders: 1, split: 1, pieces: 4 });
    const lv2 = b.build(box3(-20, -10, -20, 20, 20, 20), { paper: '#fff', ink: '#000', wash: '#888', accent: '#f00', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 });
    expect(validateRocks(lv2).filter((m) => /natural rock is round/.test(m))).toEqual([]);
  });

  for (const seed of [1, 2, 3])
    it(`the ascent preview, seed ${seed}: every rock is round or a buried parkour face`, () => {
      const p = buildAscentPreview(ascent1ADraft(), seed);
      const problems = validateRocks(p.level);
      const rocks = p.level.solids.filter((s) => s.material === 'rock');
      console.log(`rocks seed ${seed}: ${rocks.length} rock solids — ${rocks.filter((s) => s.shape === 'cylinder').length} round, ${rocks.filter((s) => s.shape !== 'cylinder').length} parkour faces / seals; converted ${p.rounded.cylinders} to one round rock, split ${p.rounded.split} slabs into ${p.rounded.pieces} round pieces; ${problems.length} problems${problems.length ? ': ' + problems.slice(0, 4).join(' · ') : ''}`);
      expect(problems).toEqual([]);
    });
});

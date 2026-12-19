// TREES ARE SCENERY YOU COLLIDE WITH AT THE BASE (the user: "Drop tree climbing"): every tree's trunk is World Art's
// short collision column (trunks.ts) — and, until the motor's no-stand 'trunk' pick is on main, the whole-map order check
// still holds in the WORST case, with every trunk top counted as a standing place 1.8 m up.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { buildAscent } from './build';
import { CLOSURE_OPTS } from './closure';
import { ascentOrder } from './validate';

describe('tree trunks are short collision columns', () => {
  it('seed 1: every tree has one column centred on it, its radius by drawn variant, 1.8 m above the ground, never climbable; bamboo has none', { timeout: 300_000 }, () => {
    const l = buildAscent(1);
    const hf = new PhysicsWorld({ ...l, solids: [] }).terrain;
    const trunks = l.solids.filter((s) => s.tag === 'trunk');
    let checked = 0;
    for (const d of l.decor) {
      const r = trunkBaseRadius(d.kind, d.scale ?? 1, d.seed, d.tag);
      const s = trunks.find((q) => Math.hypot((q.box.min.x + q.box.max.x) / 2 - d.pos.x, (q.box.min.z + q.box.max.z) / 2 - d.pos.z) <= 0.01);
      if (d.kind === 'bamboo') { expect(s?.material === 'wood').toBeFalsy(); continue; }
      if (!s) continue; // saplings and set-dressing without a trunk
      expect((s.box.max.x - s.box.min.x) / 2).toBeCloseTo(r!, 3);
      expect(s.box.max.y).toBeCloseTo(hf.height(d.pos.x, d.pos.z) + TRUNK_COLUMN_HEIGHT, 2);
      expect(s.shape).toBe('cylinder');
      expect(!!s.climbable).toBe(false);
      checked++;
    }
    expect(checked).toBeGreaterThan(200);
  });
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: the whole-map order holds with every trunk top counted as standable (the worst case)`, { timeout: 600_000 }, () => {
      CLOSURE_OPTS.trunkTopsStandable = true;
      try {
        expect(ascentOrder(buildAscent(seed)).problems).toEqual([]);
      } finally {
        CLOSURE_OPTS.trunkTopsStandable = false;
      }
    });
});

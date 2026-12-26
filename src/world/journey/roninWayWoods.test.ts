// THE PLATEAU WOOD ABOVE THE SWITCHBACKS AND THE TREE LINE TO THE BROKEN BRIDGE (roninWayWoods.ts), seed 1:
// off = identical to before; on = dense plateau wood (decor-only, unreachable rims), cylindrical non-climbable solid trunks
// along switchback-3 matching drawn bark, 10 m clear sightline to the broken bridge, solids <= 6,800, no new climbs.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { LEG3_SLOT, LEG_BUDGET } from '../relief';
import { LANTERN_BODIES_ON } from './lanternBodies';
import { RONIN_WAY_WOODS as W, RONIN_WAY_WOODS_ON } from './roninWayWoods';

const T = 300_000;
let on: Level, off: Level;

beforeAll(() => {
  // (its lanterns' bodies, laid after everything, are counted in lanternBodies.test.ts)
  const [prev, bodies] = [RONIN_WAY_WOODS_ON.on, LANTERN_BODIES_ON.on];
  try {
    LANTERN_BODIES_ON.on = false;
    RONIN_WAY_WOODS_ON.on = true;
    on = buildJourney(1);
    RONIN_WAY_WOODS_ON.on = false;
    off = buildJourney(1);
  } finally {
    RONIN_WAY_WOODS_ON.on = prev;
    LANTERN_BODIES_ON.on = bodies;
  }
}, T);

describe('roninWayWoods (plateau wood + switchback-to-bridge tree line)', () => {
  it('stays within map budgets and moves no existing solid id', () => {
    expect(on.solids.length, `map solids <= ${LEG_BUDGET.map.solids}`).toBeLessThanOrEqual(LEG_BUDGET.map.solids);
    expect(on.decor.length, 'map decor <= 34000').toBeLessThanOrEqual(LEG_BUDGET.map.decor);
    const mine = on.solids.filter((s) => s.id <= W.firstId && s.id >= W.lastId);
    expect(mine.length, 'solid path trunks placed').toBeGreaterThanOrEqual(8);
    expect(on.solids.length - off.solids.length).toBe(mine.length);
    const offIds = off.solids.map((s) => s.id);
    const onExistingIds = on.solids.filter((s) => s.id > W.firstId || s.id < W.lastId).map((s) => s.id);
    expect(onExistingIds).toEqual(offIds);
  });

  it('gives every path trunk a cylindrical, non-climbable, slideTop solid matching its drawn decor', () => {
    const mine = on.solids.filter((s) => s.id <= W.firstId && s.id >= W.lastId);
    const decorById = new Map(on.decor.map((d) => [d.id, d]));
    for (const s of mine) {
      expect(s.tag).toBe('trunk');
      expect(s.shape).toBe('cylinder');
      expect(s.climbable).toBe(false);
      expect(s.slideTop).toBe(true);
      const d = decorById.get(s.id);
      expect(d, `decor for trunk solid ${s.id}`).toBeDefined();
      expect(['maple', 'pine']).toContain(d!.kind);
      const cx = (s.box.min.x + s.box.max.x) / 2;
      const cz = (s.box.min.z + s.box.max.z) / 2;
      expect(Math.hypot(cx - d!.pos.x, cz - d!.pos.z)).toBeLessThan(0.01);
      // Every switchback-3 trunk stays >= 10 m east of the broken bridge entry deck (x = 14) and off the lesson slot
      if (cz >= 423.5) expect(cx, `trunk ${s.id} keeps 10 m sightline to bridge`).toBeGreaterThanOrEqual(24.5);
      // Every path trunk stands on switchback-3 ground (y ~ 51), never offering a step onto the 63 m plateau
      expect(s.box.max.y, `trunk ${s.id} well below plateau rim`).toBeLessThan(LEG3_SLOT.rim.y - 4);
    }
  });

  it('crowns the unreachable plateau densely with fiery maples in front and pines toward the cemetery', () => {
    const hf = new Heightfield(on.terrain);
    const addedDecor = on.decor.slice(off.decor.length);
    const platTrees = addedDecor.filter(
      (d) => (d.kind === 'maple' || d.kind === 'pine') && d.tag !== 'shrub' && d.pos.z >= 434 && d.pos.y >= 58,
    );
    expect(platTrees.length, 'dense plateau canopy').toBeGreaterThanOrEqual(140);
    const southMaples = platTrees.filter((d) => d.pos.z <= 454 && d.kind === 'maple').length;
    const northPines = platTrees.filter((d) => d.pos.z >= 458 && d.kind === 'pine').length;
    expect(southMaples, 'autumn maples dominate south/middle plateau').toBeGreaterThan(70);
    expect(northPines, 'pines transition in toward the cemetery').toBeGreaterThan(30);
    // Zero new solids on the plateau itself (all plateau trees are decor-only on unreachable ground)
    const platSolids = on.solids.filter(
      (s) => s.id <= W.firstId && s.id >= W.lastId && hf.height((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2) >= 58,
    );
    expect(platSolids).toEqual([]);
  });

  it('keeps the broken bridge, its wall-run faces, lesson slot, and shrine 14 completely clear', () => {
    const mine = on.solids.filter((s) => s.id <= W.firstId && s.id >= W.lastId);
    const s14 = on.checkpoints.find((c) => c.id === 14)!;
    for (const s of mine) {
      const cx = (s.box.min.x + s.box.max.x) / 2;
      const cz = (s.box.min.z + s.box.max.z) / 2;
      expect(Math.hypot(cx - s14.pos.x, cz - s14.pos.z)).toBeGreaterThanOrEqual(W.path.shrine - 0.1);
      // Clear of LEG3_SLOT deck & pit (x 11.2..16.8, z 426.5..471)
      const inSlot = cx >= 11.2 && cx <= 16.8 && cz >= 426.5 && cz <= 471;
      expect(inSlot).toBe(false);
    }
  });
});

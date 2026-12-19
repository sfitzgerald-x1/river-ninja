// NO-TREE (user: "Drop tree climbing: trees are scenery you collide with at the base"): a tree trunk is a collision
// column tagged 'trunk' — never jumped, never stood on. The archer's own straight-walk check (walkLen: firing points,
// retreat, flank, the walk home) ends at a trunk whatever its height; an untagged column it could hop is still a hop.
// A body that ends up ON a trunk / ward top (a launch, a knock) slides off it by the shared offTrunkTop exit.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { groundTop } from '../enemies';
import { archerSpawn, arena, at, flatLevel, solid } from './testkit';

const column = (trunk: boolean, h: number) => solid(box3(-0.3, 0, 2.7, 0.3, h, 3.3), 'wood', trunk ? { tag: 'trunk' } : {});
/** A low block the body fits on whole (3 m wide, 1.8 m deep): untagged it is stepped onto and off; tagged 'trunk', never. */
const block = (trunk: boolean) => solid(box3(-1.5, 0, 2.7, 1.5, 0.4, 4.5), 'wood', trunk ? { tag: 'trunk' } : {});

describe('NO-TREE: the archer never plans a hop over or onto a trunk', () => {
  it('walkLen along a line through a 1.8 m trunk column 3 m ahead: the walk ends before it', () => {
    const w = arena([archerSpawn(110, at(0, 0, 0), 0)], at(0, 0, -40), { level: flatLevel([column(true, 1.8)]) });
    w.step();
    expect(w.archers[0].walkLen(w.sim.physics, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 6)).toBeLessThan(2.7);
  });
  for (const trunk of [true, false])
    it(`walkLen across a 0.4 m ${trunk ? "'trunk'-tagged" : 'untagged'} block: ${trunk ? 'ends at it' : 'stepped onto and off (the control)'}`, () => {
      const w = arena([archerSpawn(110, at(0, 0, 0), 0)], at(0, 0, -40), { level: flatLevel([block(trunk)]) });
      w.step();
      const len = w.archers[0].walkLen(w.sim.physics, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 6);
      if (trunk) expect(len).toBeLessThan(2.7);
      else expect(len).toBeCloseTo(6, 6);
    });
  // (the hop itself is the blades' steering, which the archer drives: never onto a trunk once the enemies' NO-TREE
  // steering is in the tree — groundTop then reports `trunk`; before it, the hop is taken and offTrunkTop slides it off)
  it('the walk home past a 1.8 m trunk on the line: it gets home; with NO-TREE steering its feet never leave the ground', () => {
    // anchored at (0, 0, 6), spawned at (0, 0, 0): its way home crosses the trunk at z 2.7 … 3.3
    const w = arena([archerSpawn(110, at(0, 0, 0), 0, { patrol: [at(0, 0, 6)] })], at(0, 0, -60), { level: flatLevel([column(true, 1.8)]) });
    const a = w.archers[0];
    let maxY = 0;
    for (let i = 0; i < 900; i++) {
      w.step();
      maxY = Math.max(maxY, a.pos.y);
    }
    expect(Math.hypot(a.pos.x, a.pos.z - 6)).toBeLessThan(0.6);
    const noTreeSteering = 'trunk' in groundTop(w.sim.physics, 0, 3, 5);
    if (noTreeSteering) expect(maxY).toBeLessThan(0.3);
  });
  it('put ON a trunk top it slides off at once and stands on the ground', () => {
    const w = arena([archerSpawn(110, at(0, 1.8, 3), 0)], at(0, 0, -60), { level: flatLevel([column(true, 1.8)]) });
    const a = w.archers[0];
    let k = 0;
    while (a.pos.y > 0.05 && k++ < 60) w.step();
    expect(a.pos.y).toBeLessThan(0.05);
    expect(k).toBeLessThan(60);
  });
});

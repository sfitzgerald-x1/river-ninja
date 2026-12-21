// shared/corpse.ts — the CorpseHold bookkeeping (each class's per-tick identity lives with the class: enemies/corpseHold.test.ts).
import { describe, expect, it } from 'vitest';
import type { SimContext, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { CorpseHold, CORPSE_HOLD_SWITCH } from './corpse';

function ctxOf(time: number, version = 0, solids = 0): SimContext {
  // a flat world at y 0 (restSupport reads the terrain, the solids under the footprint and the dynamic list)
  return { time, dt: 1 / 60, physics: { dynamicVersion: () => version, terrainHeight: () => 0, querySolids: () => [], dynamicSolids: () => [] }, level: { solids: new Array<Solid>(solids).fill({ id: 0, box: box3(0, 0, 0, 1, 1, 1) } as Solid) } } as unknown as SimContext;
}
const pose = (x: number, vy = 0) => ({ pos: { x, y: 0, z: 0 }, vel: { x: 0, y: vy, z: 0 } });

describe('CorpseHold', () => {
  it('settled only when the body step changed nothing and it is grounded', () => {
    const h = new CorpseHold();
    h.observe(ctxOf(1), pose(0), { ...pose(0), grounded: true });
    expect(h.holdable(ctxOf(1.1))).toBe(true);
    h.observe(ctxOf(2), pose(0), { ...pose(0.001), grounded: true });
    expect(h.holdable(ctxOf(2.1)), 'it moved').toBe(false);
    h.observe(ctxOf(3), pose(0), { ...pose(0, -0.1), grounded: true });
    expect(h.holdable(ctxOf(3.1)), 'its velocity changed').toBe(false);
    h.observe(ctxOf(4), pose(0), { ...pose(0), grounded: false });
    expect(h.holdable(ctxOf(4.1)), 'airborne').toBe(false);
  });
  it('a change of the world since it settled (a dynamic solid set, a solid added) is not holdable', () => {
    const h = new CorpseHold();
    h.observe(ctxOf(1, 3, 10), pose(0), { ...pose(0), grounded: true });
    expect(h.holdable(ctxOf(2, 3, 10))).toBe(true);
    expect(h.holdable(ctxOf(2, 4, 10))).toBe(false);
    expect(h.holdable(ctxOf(2, 3, 11))).toBe(false);
  });
  it('unsettle (a skipped body step) and the switch', () => {
    const h = new CorpseHold();
    h.observe(ctxOf(1), pose(0), { ...pose(0), grounded: true });
    h.unsettle();
    expect(h.holdable(ctxOf(2))).toBe(false);
    h.observe(ctxOf(3), pose(0), { ...pose(0), grounded: true });
    CORPSE_HOLD_SWITCH.on = false;
    try {
      expect(h.holdable(ctxOf(4))).toBe(false);
    } finally {
      CORPSE_HOLD_SWITCH.on = true;
    }
  });
  it('claim is true once per step; a step the class updated is never claimed', () => {
    const h = new CorpseHold();
    expect(h.claim(ctxOf(1))).toBe(true);
    expect(h.claim(ctxOf(1))).toBe(false);
    expect(h.claim(ctxOf(2))).toBe(true);
    h.updated(ctxOf(3));
    expect(h.claim(ctxOf(3))).toBe(false);
    expect(h.heldSteps).toBe(2);
    expect(h.done(ctxOf(2)), 'held at t 2').toBe(true);
    expect(h.done(ctxOf(3)), 'updated at t 3').toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createNinja } from '../../mechanics/enemies';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { StubPlayer, stubShuriken } from '../../mechanics/shared/testing/stubs';
import { COMBAT, NINJA } from '../../mechanics/shared/tuning';
import { parseSpot, renderableViews } from './views';

describe('POC views (S7)', () => {
  it('dead and assassinated ninjas stop being rendered once their corpse time expires', () => {
    const level = makeTestLevel();
    const sim = new Sim(level);
    const player = new StubPlayer({ spawn: { x: -50, y: 0, z: -30 } });
    sim.add(player);
    const a = createNinja({ id: 900, kind: 'ninja', pos: { x: -10, y: 0, z: 10 }, yaw: 0, groupId: 1 }, level, { shuriken: stubShuriken });
    const b = createNinja({ id: 901, kind: 'ninja', pos: { x: -6, y: 0, z: 10 }, yaw: 0, groupId: 1 }, level, { shuriken: stubShuriken });
    sim.add(a);
    sim.add(b);
    sim.step(emptyInput(), FIXED_DT);
    const ctx = sim.context(emptyInput(), FIXED_DT);
    deliverHit(ctx, a, makeHit(player, a, { kind: 'swipe', damage: NINJA.hp, knockback: 0 }));
    deliverHit(ctx, b, makeHit(player, b, { kind: 'assassination', damage: COMBAT.assassinDamage, knockback: 0, heavy: true }));
    sim.step(emptyInput(), FIXED_DT);
    expect(renderableViews(sim.actors).map((v) => v.anim)).toEqual(expect.arrayContaining(['dead', 'assassinated']));
    for (let i = 0; i < (NINJA.corpseTime + 0.1) / FIXED_DT; i++) sim.step(emptyInput(), FIXED_DT);
    expect(renderableViews(sim.actors).map((v) => v.id)).toEqual([player.id]);
  });
});

describe('POC ?spot= parsing (nit)', () => {
  it('truncates to an integer and clamps', () => {
    expect(parseSpot('1.5', 5)).toBe(1);
    expect(parseSpot('9', 5)).toBe(4);
    expect(parseSpot('-2', 5)).toBe(0);
    expect(parseSpot('abc', 5)).toBe(0);
    expect(parseSpot(null, 5)).toBe(0);
  });
});

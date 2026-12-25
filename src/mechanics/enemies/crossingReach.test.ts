// Summer, seed 1. At the bank a plank or a stepping stone gives him a different support id,
// not a reason to climb a distant wall or relinquish a blade's turn at sword reach.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { palaceLift } from '../../world/journey/palace/graph';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { GARDEN_GROUP, placeGardenGroups } from '../../world/journey/palace/gardenGroups';
import { WATCH_V2_FIGHT } from '../../world/journey/watchV2Fight';
import { setActiveActGround, setArrivedInAct, type GardenBattleV2 } from '../shared/battle';
import { navFor, surfaceAt } from './nav';
import { canWalk } from './steer';
import { at, setup, spawn } from './testkit';

describe('a red within three metres on a different support', () => {
  let level: Level, floor: number, garden: GardenBattleV2;
  beforeAll(() => {
    const flags = [TEMPLE_COURT_ON, TEMPLE_COURT_GROUND_ON, HALL_FIRST_ON];
    const saved = flags.map((f) => f.on);
    for (const f of flags) f.on = true;
    try { level = buildJourney(1); } finally { flags.forEach((f, i) => f.on = saved[i]); }
    garden = placeGardenGroups(level);
    floor = GARDEN_PLAN.floor + palaceLift(level);
  }, 60000);

  for (const [where, x, z, px, pz] of [
    ['first bridge plank, decent 2', 81.18, 856.715, 79.27, 858.70],
    // The player stands on 6376. Start the red down the same bank as hunter 25,
    // then on the first stone to exercise a walk link without a lost climb bid.
    ['bank to middle stone, hunter 25', 54.98, 862.1, 56.25, 862.93],
    ['stone to stone', 55.8, 860.4, 56.25, 862.93],
  ] as const) it(where, () => {
    const w = setup([spawn(3244, at(x, floor, z), Math.atan2(px - x, pz - z), { groupId: GARDEN_GROUP })], at(px, floor + 0.03, pz), level);
    const n = w.ninjas[0];
    setActiveActGround(w.sim.physics, GARDEN_GROUP, garden.acts![1].ground!);
    setArrivedInAct(w.sim.physics, GARDEN_GROUP, new Set([n.id]));
    w.step();
    w.step();
    expect(w.player.grounded).toBe(true);
    expect(distXZ(n.pos, w.player.pos)).toBeLessThan(3);
    expect(surfaceAt(w.sim.physics, n.pos)).not.toBe(surfaceAt(w.sim.physics, w.player.pos));
    n.notice(w.ctx(), w.player.pos, 'group');
    const faults = new Set<string>();
    for (let i = 0; i < 90; i++) {
      const d = n.debug();
      if (d.unreachable) faults.add('unreachable');
      if (d.role === 'climb' || d.pursuit?.length) faults.add('climb');
      if (d.action === 'windup') break;
      w.step();
    }
    expect([...faults]).toEqual([]);
    expect(n.debug().action).toBe('windup');
  }, 30000);

  it('still asks for a route from the Watch landing to the next tread (ordinary 1, 19.25 s)', () => {
    const groupId = WATCH_V2_FIGHT.group;
    const red = at(97.304, 55.001, 514.908), aim = at(98.911, 54.757, 517.417);
    const w = setup([spawn(2150, red, 0.57, { groupId })], aim, level);
    w.step();
    const n = w.ninjas[0], phys = w.sim.physics;
    expect(surfaceAt(phys, n.pos)).toBe(-4103);
    expect(surfaceAt(phys, w.player.pos)).toBe(-4032);
    expect(distXZ(n.pos, w.player.pos)).toBeLessThan(3);
    expect(canWalk(phys, n.pos, w.player.pos)).toBe(true);
    n.notice(w.ctx(), w.player.pos, 'group');
    const nav = navFor(phys), before = nav.queries;
    // He stands still for the alert animation. Look only at his first decision afterwards.
    for (let i = 0; i < 60; i++) {
      w.step();
      if (n.debug().role !== 'none') break;
    }
    expect(nav.queries).toBeGreaterThan(before);
  }, 30000);
});

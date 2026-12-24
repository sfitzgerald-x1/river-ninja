// THE CAMPFIRE's FIGHT (campfireFight.ts), its entry in the level: who stands where, and that the level check has nothing against it. How it is fought is not in here.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { battleProblems } from '../../mechanics/shared/battle';
import { buildJourney } from '../ascent/journey';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { CAMPFIRE as C, CAMPFIRE_ON, ringD } from './campfire';
import { CAMPFIRE_FIGHT as F, CAMPFIRE_FIGHT_ON, campfireGroundBoxes } from './campfireFight';
import { HEART_WELL } from './heartWell';

const T = 600_000;
const build = (seed: number, place: boolean, fight: boolean): Level => {
  const was = [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on, CAMPFIRE_FIGHT_ON.on];
  [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on, CAMPFIRE_FIGHT_ON.on] = [place, place, fight];
  try { return buildJourney(seed); } finally { [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on, CAMPFIRE_FIGHT_ON.on] = was; }
};

describe('the fight at the campfire', () => {
  it('without its place nobody comes, and with its place but switched off nobody either', () => {
    for (const l of [build(1, false, true), build(1, true, false)]) {
      expect(l.spawns.enemies.filter((e) => e.groupId === F.group)).toEqual([]);
      expect((l.battles ?? []).filter((b) => b.groupId === F.group)).toEqual([]);
    }
  }, T);

  it.each([1, 2, 3])('seed %i: the berserker and two whites who wait unseen, and nothing wrong with the battle', (seed) => {
    const place = build(seed, true, false), l = build(seed, true, true), members = l.spawns.enemies.filter((e) => e.groupId === F.group);
    expect(members.map((e) => [e.id, e.class, !!e.ambush?.unseen])).toEqual([[2511, 'berserker', false], [2512, 'phantom', true], [2513, 'phantom', true]]);
    expect(battleProblems(l).filter((q) => q.includes(String(F.group)))).toEqual([]);
    expect(l.spawns.enemies.filter((e) => e.groupId !== F.group), 'nobody else is touched').toEqual(place.spawns.enemies);
    expect(l.solids).toEqual(place.solids);
    // (the well he drinks from is the one drawn: its mark stands on the battle's spot)
    const well = l.battles!.find((b) => b.groupId === F.group)!.well!;
    expect(l.decor.filter((d) => d.tag === HEART_WELL.tag && Math.hypot(d.pos.x - well.x, d.pos.z - well.z) < 0.01)).toHaveLength(1);
  }, T);

  it('its ground covers the level ring and reaches no more than 1.2 m past it', () => {
    const boxes = campfireGroundBoxes(), on = (x: number, z: number) => boxes.some((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
    const [cx, cz] = C.ring.at;
    for (let x = cx - 15; x <= cx + 15; x += 0.25) for (let z = cz - 15; z <= cz + 15; z += 0.25) {
      if (ringD(x, z) <= C.ring.r) expect(on(x, z), `(${x}, ${z})`).toBe(true);
      if (on(x, z)) expect(ringD(x, z)).toBeLessThanOrEqual(C.ring.r + 1.2);
    }
  });
});

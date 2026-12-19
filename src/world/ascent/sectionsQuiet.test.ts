// QUIET DEBUG STARTS (the demo's `?at=reveal` began in a scuffle; the lead's ruling): every `Level.sections` pose passes
// `quietStartProblem` on the always-on seeds; a start that had to move says so in its name. Mutation: the demo's old
// reveal pose fails, naming the bridgehead heavy that saw it.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { quietStartProblem } from '../shrines';
import { buildAscent } from './build';
import { sectionQuietProblems } from './validate';

describe('debug starts are quiet', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: every debug start passes the quiet rule`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      const p = new PhysicsWorld(l);
      console.log(`starts (seed ${seed}): ${(l.sections ?? []).filter((s) => / m (on|back) \(/.test(s.name)).map((s) => `${s.id}: ${s.name.split(' — ').pop()}`).join('; ')}`);
      expect(sectionQuietProblems(l, p)).toEqual([]);
    });
  it("the rule bites: the demo's old reveal pose (42.1, −165.0) is seen by the bridgehead heavy", { timeout: 120_000 }, () => {
    const l = buildAscent(1);
    const p = new PhysicsWorld(l);
    const heavy = l.spawns.enemies.find((e) => e.groupId === 2 && Math.hypot(e.pos.x - 37.9, e.pos.z + 152.3) < 1)!;
    expect(quietStartProblem(l, p, 42.1, p.terrainHeight(42.1, -165), -165)).toMatch(new RegExp(`enemy ${heavy.id} sees it`));
  });
});

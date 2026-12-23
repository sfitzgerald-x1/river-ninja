// EVERY LEVEL THE GAME BUILDS passes the battles' own check (shared/battle.ts battleProblems): a battle placed on ground, with a class or beside water
// it is not ready for turns this red, wherever it is placed. (Sol on f81fab23: the check had no caller but its own rows.)
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { battleProblems } from '../shared/battle';

describe("the journey's battles", () => {
  it.each([1, 2, 3])('seed %i: nothing is wrong with them', (seed) => {
    expect(battleProblems(buildJourney(seed))).toEqual([]);
  }, 60_000);
});

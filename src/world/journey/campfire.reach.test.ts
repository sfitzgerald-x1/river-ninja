// THE CAMPFIRE'S CLEARING AND THE REACH TABLE: every place round the King's fort that he reaches only without the clearing and its wood, or only with
// them, is their own doing, place by place (`ownDoing.testkit.ts`). They stand in place of the camp woods, so some places only change their tree.
import { describe, it } from 'vitest';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { CAMPFIRE_ON } from './campfire';
import { CAMPFIRE_FIGHT_ON } from './campfireFight';
import { lateOwn, within } from './latePieces.testkit';
import { expectOwnDoing, type Doing } from './ownDoing.testkit';

const CAMPFIRE: Doing = {
  name: 'CAMPFIRE',
  renumbers: true,
  switches: [CAMPFIRE_ON, CAMPFIRE_GROUND_ON, CAMPFIRE_FIGHT_ON],
  own: (on) => {
    const range = lateOwn(on, (q) => !!q.checks.fights?.some((f) => f.key.startsWith('CF-'))).solids;
    return on.solids.filter((s) => within(s, range));
  },
  least: { own: 40, lost: 20, come: 20, shed: false },
};

describe('the campfire’s clearing: every place it takes or gives round the King’s fort is its own doing', () => {
  it.each([1, 2, 3])('seed %i', { timeout: 900_000 }, (seed) => expectOwnDoing(CAMPFIRE, seed));
});

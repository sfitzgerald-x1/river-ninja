// EVERY SLIDE-OFF TOP OF THE FINISHED LEVEL HAS A WAY OFF (`capExitProblems`, the lead's rule), the new valley's rocks, wall and towers included: the rock face's
// corner stones had none while all of them ended at one height (`valleyRock.ts`, `corner`). Seeds 1 to 3; the long form 1 to 12.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { capExitProblems } from './slideTop';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];

describe('every slide-off top on the level has a way off', () => {
  it.each(SEEDS)('seed %i', { timeout: 2_400_000 }, (seed) => {
    const L = buildJourney(seed);
    const caps = L.solids.filter((s) => s.slideTop).length;
    const bad = capExitProblems(L, new PhysicsWorld(L));
    console.log(`CAPS EXIT seed ${seed}: ${caps} slide-off tops, ${bad.length} without a way off ${bad.slice(0, 8).join(' ; ')}`);
    expect(caps).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  });
});

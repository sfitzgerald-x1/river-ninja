// DOES THE 40 m BOW MAKE AN ENCOUNTER HARDER? The replay found one fight of 27 in which he now dies (the King's fort archers, group 2, seed 3).
// One fight proves nothing, so: that encounter 20 times with the old reach and with the new one, begun 18 m from them, and begun 35 to 45 m off.
// He answers her draws (the replay's player does not: his 20 fights are in reach40.seeds.skilled.test.ts, runs 1 to 3 the replay's own). Long form (JOURNEY_LONG=1); REACH40_RUNS=1 for a trial.
// Whether each hit from beyond 30 m was to be seen in his picture is src/poc/vfx/archerSign.test.ts's: there is no camera here.
import { afterEach, describe, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { longForm } from '../../world/journey/mode';
import { pair, restore } from './reach40.kit';

afterEach(restore);

describe.runIf(longForm())('the same encounter with the old reach and with the new one: the average player', () => {
  it("the King's fort archers, 18 m from them, 20 runs", { timeout: 3_600_000 }, () => pair(2, 20, false, 'decent'));
  it("the King's fort archers, 35 to 45 m from them, 20 runs", { timeout: 3_600_000 }, () => pair(2, 20, true, 'decent'));
  it("the King's fort archers, alarmed, from where one of them has a legal shot beyond 30 m, 20 runs", { timeout: 3_600_000 }, () => pair(2, 20, true, 'decent', true));
  const groups = longForm() ? [...new Set(buildJourney(1).spawns.enemies.filter((e) => e.class === 'archer').map((e) => e.groupId))].filter((g) => g !== 2) : [];
  for (const g of groups) it(`group ${g}, alarmed, from where one of them has a legal shot beyond 30 m, 3 runs`, { timeout: 3_600_000 }, () => pair(g, 3, true, 'decent', true));
});

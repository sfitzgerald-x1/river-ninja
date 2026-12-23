// reach40.seeds.test.ts with the skilled player, and with the replay's own, whose third fight ended in a death.
import { afterEach, describe, it } from 'vitest';
import { longForm } from '../../world/journey/mode';
import { pair, restore } from './reach40.kit';

afterEach(restore);

describe.runIf(longForm())('the same encounter with the old reach and with the new one: the skilled player', () => {
  it("the King's fort archers, 18 m from them, 20 runs", { timeout: 3_600_000 }, () => pair(2, 20, false, 'skilled'));
  it("the player of the replay, who answers no archer, 18 m from them, 20 runs (printed, not judged)", { timeout: 3_600_000 }, () => pair(2, 20, false, 'replay'));
  it("the King's fort archers, 35 to 45 m from them, 20 runs", { timeout: 3_600_000 }, () => pair(2, 20, true, 'skilled'));
  it("the King's fort archers, alarmed, from where one of them has a legal shot beyond 30 m, 20 runs", { timeout: 3_600_000 }, () => pair(2, 20, true, 'skilled', true));
});

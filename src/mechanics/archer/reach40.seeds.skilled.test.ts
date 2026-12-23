// reach40.seeds.test.ts with the skilled player: the King's fort archers, old reach against new.
import { afterEach, describe, it } from 'vitest';
import { longForm } from '../../world/journey/mode';
import { pair, restore } from './reach40.kit';

afterEach(restore);

describe.runIf(longForm())('the same encounter with the old reach and with the new one: the skilled player', () => {
  it("the King's fort archers, 18 m from them, 20 runs", { timeout: 3_600_000 }, () => pair(2, 20, false, 'skilled'));
  it("the King's fort archers, 35 to 45 m from them, 20 runs", { timeout: 3_600_000 }, () => pair(2, 20, true, 'skilled'));
});

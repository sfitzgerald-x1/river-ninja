import { expect, it } from 'vitest';
import type { Fall } from '../../core/contract';
import { buildJourney } from '../../world/ascent/journey';
import { sprayWalled } from './falls';

// The player: "there seems to be a water effect eminating from this wall in the spring garden". It was the spray of the fall outside it.
it('only the fall behind the garden\'s north wall goes without its spray', { timeout: 120_000 }, () => {
  const level = buildJourney(1), falls = (level as typeof level & { falls?: Fall[] }).falls ?? [];
  expect(falls.length).toBeGreaterThan(5);
  const walled = falls.filter((f) => sprayWalled(f, level.solids)).map((f) => [Math.round(f.foot.x), Math.round(f.foot.z)]);
  expect(walled).toEqual([[86, 899]]);
});

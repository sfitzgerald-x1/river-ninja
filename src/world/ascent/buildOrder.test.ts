// A BUILD DOES NOT DEPEND ON WHAT WAS BUILT BEFORE IT in the same process (World Art's find on e5398c3: a journey built
// after today's level reused today's landform keep-outs — `ascentSites()` was memoised once per process — and placed six
// extra 'slot-wall' rocks; the reverse moved five solids on today's level). Each build in fresh modules (cold) equals the
// same build after the other one.
import { describe, expect, it, vi } from 'vitest';
import type { Level } from '../../core/contract';

const sig = (l: Level) => ({
  solids: l.solids.map((s) => `${s.tag}:${[s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z].map((v) => v.toFixed(3)).join(',')}`).sort(),
  decor: l.decor.length,
  enemies: l.spawns.enemies.length,
});
const fresh = async () => {
  vi.resetModules();
  return { ...(await import('./build')), ...(await import('./journey')) };
};

describe('builds are independent of build order', () => {
  it('the journey cold = the journey after today; today cold = today after the journey', { timeout: 1_200_000 }, async () => {
    const jCold = sig((await fresh()).buildJourney(1));
    const aCold = sig((await fresh()).buildAscent(1));
    const m = await fresh();
    m.buildAscent(1);
    expect(sig(m.buildJourney(1))).toEqual(jCold);
    expect(sig(m.buildAscent(1))).toEqual(aCold);
  });
});

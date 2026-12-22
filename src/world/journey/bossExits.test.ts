// THE THREE EXITS on the finished journey (bossExits.ts): sound by the game's own check, in route order, and nothing else moved.
// Seeds 1–3; all twelve with JOURNEY_LONG=1.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { bossExitProblems } from '../../game/shrineBarriers';
import { fortBenchLevel } from '../../mechanics/bandit/fortBench';
import { buildJourney } from '../ascent/journey';
import { BOSS_EXITS, BOSS_EXITS_ON, exitsOf } from './bossExits';

const LONG = !!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.JOURNEY_LONG;
const T = 300_000;
const build = (seed: number, on: boolean): Level => {
  const was = BOSS_EXITS_ON.on;
  try { BOSS_EXITS_ON.on = on; return buildJourney(seed); } finally { BOSS_EXITS_ON.on = was; }
};
describe("the bosses' exits", () => {
  for (const seed of LONG ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3])
    it(`seed ${seed}: one after each mini-boss, sound, in route order; no other checkpoint, solid or enemy moves`, () => {
      const [on, off] = [build(seed, true), build(seed, false)];
      const ex = exitsOf(on);
      console.log(`EXITS seed ${seed}: ${ex.map((c) => `#${c.id} ${c.name} (${c.pos.x}, ${c.pos.y}, ${c.pos.z})`).join('; ')}; in order: ${on.checkpoints.map((c) => c.id).join(' ')}`);
      expect(ex.map((c) => [c.id, c.bossExit])).toEqual(BOSS_EXITS.map((e) => [e.id, e.fort]));
      expect(bossExitProblems(on)).toEqual([]);
      expect(on.checkpoints.filter((c) => c.bossExit === undefined)).toEqual(off.checkpoints);
      for (const k of ['solids', 'decor', 'zones', 'spawns', 'forts', 'paths'] as const) expect(JSON.stringify(on[k]) === JSON.stringify(off[k]), k).toBe(true);
      // (route order: after the shrine before his arena, before the first checkpoint beyond it)
      const at = (id: number) => on.checkpoints.findIndex((c) => c.id === id);
      const named = (n: string) => on.checkpoints.findIndex((c) => c.name === n);
      expect(at(91)).toBeGreaterThan(named('Fort shrine'));
      expect(at(91)).toBeLessThan(named('forest gate'));
      expect(at(92)).toBeGreaterThan(named('Spur shrine'));
      expect(at(92)).toBeLessThan(named('the gates'));
      expect(at(93)).toBeGreaterThan(named('Gorge shrine'));
      expect(at(93)).toBeLessThan(named('the forest clearing'));
    }, T);
  it("the King's measured fights keep their men: he, his three bandits and his fort's three archers, not the two at the stairs' foot", () => {
    expect(fortBenchLevel().spawns.enemies.map((e) => e.id).sort((a, b) => a - b)).toEqual([113, 114, 115, 116, 117, 118, 900]);
  }, T);
});

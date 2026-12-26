// THE SAKURA MAZE'S TOLL GATE AMONG THE JOURNEY'S OTHERS: the maze on, everything else as shipped. No gate takes another's id or bar, and every
// enemy a gate names is one it really counts. SEEDS=1,2,… for others than 1–3.
import { describe, expect, it } from 'vitest';
import { barredGateProblems, memberIds } from '../core/barredGates';
import type { Level } from '../core/contract';
import { buildJourney } from '../world/ascent/journey';
import { PALACE_GATES, palaceGates } from '../world/journey/palace/gates';
import { hallIsFirst } from '../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { duplicateIds } from '../world/validate';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.SEEDS ? env.SEEDS.split(',').map(Number) : [1, 2, 3];
const build = (seed: number, maze: boolean): Level => {
  const was = SAKURA_MAZE_ON.on;
  SAKURA_MAZE_ON.on = maze;
  try { return buildJourney(seed); } finally { SAKURA_MAZE_ON.on = was; }
};

/** What is wrong with the ids in the gates' `only`. (`barredGateProblems` passes over an id nobody has: a practice start takes earlier enemies out
 *  before it runs. So the level's own test must ask.) */
const onlyFaults = (l: Level): string[] => (l.barredGates ?? []).flatMap((g) => {
  if (!g.only) return [];
  const counted = memberIds(l, g), out = g.only.filter((id) => !counted.has(id)).map((id) => `gate ${g.id} names #${id}, ${l.spawns.enemies.some((e) => e.id === id) ? 'whom it does not count' : 'whom nobody is'}`);
  if (g.only.length !== counted.size) out.push(`gate ${g.id} names ${g.only.length} and counts ${counted.size}`);
  return out;
});

// The full audit blocks quick CI on seed 1; the identical, named seed 2/3 runs are required in Nightly.
describe("the sakura maze's toll gate among the journey's gates", () => {
  it.each(SEEDS)('seed %i: each under its own id with its own bar, each with the keepers it names; the palace’s as without the maze', (seed) => {
    const level = build(seed, true), gates = level.barredGates!, ids = gates.map((g) => g.id);
    console.log(`GATES seed ${seed}: ${gates.map((g) => `${g.id} (${memberIds(level, g).size})`).join(', ')}`);

    expect(new Set(ids).size, `ids ${ids.join(', ')}`).toBe(ids.length);
    // (every number of the level, the gates' too: main's own test never sees this gate while the maze is off)
    expect(duplicateIds(level)).toEqual([]);
    expect(gates.filter((g) => g.groups.includes(S.camps.berserker.group)).map((g) => g.id), 'the toll gate').toEqual([S.gateId]);
    // (with the Garden of the Four Seasons built, the gates of the rooms it shut off are not built: exactly these are left)
    const left = [1, 2, 3, 4, 5, 8, 11, 12, 13];
    for (const spec of TEMPLE_COURT_ON.on ? palaceGates(level) : PALACE_GATES) {
      const g = gates.find((q) => q.id === spec.id);
      if (spec.id === 14 && hallIsFirst(level)) { // (the hall before the lane has no door there)
        expect(g, spec.gate).toBeUndefined();
        continue;
      }
      if (TEMPLE_COURT_ON.on && !left.includes(spec.id)) {
        expect(g, spec.gate).toBeUndefined();
        continue;
      }
      expect(g, spec.gate).toBeDefined();
      // (with the audience hall before the lane, gate 5 is the hall's own way out: doors, no barricade)
      expect(g!.look, spec.gate).toBe(spec.id === 5 && hallIsFirst(level) ? 'doors' : spec.look);
      expect(g!.bar, spec.gate).toHaveLength(1);
    }
    const bars = gates.flatMap((g) => g.bar.map((b) => JSON.stringify(b)));
    expect(new Set(bars).size, 'a bar that two gates share').toBe(bars.length);
    expect(barredGateProblems(level)).toEqual([]);

    const toll = gates.find((g) => g.id === S.gateId)!;
    expect(toll.only, 'the toll gate names its keepers').toHaveLength(3);
    expect(onlyFaults(level)).toEqual([]);
    // (a wrong id is caught)
    expect(level.spawns.enemies.some((e) => e.id === 9999)).toBe(false);
    const wrong: Level = { ...level, barredGates: gates.map((g) => (g === toll ? { ...g, only: [...g.only!, 9999] } : g)) };
    expect(onlyFaults(wrong)).toEqual([`gate ${S.gateId} names #9999, whom nobody is`, `gate ${S.gateId} names 4 and counts 3`]);

    const off = build(seed, false);
    expect(off.barredGates, 'without the maze: the same gates, bar for bar, less the toll gate').toEqual(gates.filter((g) => g !== toll));
    expect(barredGateProblems(off)).toEqual([]);
    expect(onlyFaults(off)).toEqual([]);
  }, 400_000);
});

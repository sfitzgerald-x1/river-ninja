// THE ENEMIES' WAYS PREPARED BEFORE A SEASON (mechanics/enemies/aheadOfBattle.ts), in the real garden: spring's bandits, Butcher and lieutenant, and nothing in the other three.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { AHEAD_SHAPES, type AheadGround } from '../mechanics/bandit/groundPath';
import { Battles } from '../mechanics/enemies/battle';
import { buildJourney } from '../world/ascent/journey';
import { GARDEN_GROUP as G, placeGardenGroups } from '../world/journey/palace/gardenGroups';
import { HALL_FIRST_ON } from '../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../world/palaceGround';
import { HeartBattles } from './battles';
import { GARDEN_SEAL_XZ } from './gardenSeasonSave';
import mainText from './main.ts?raw';
import { components } from './registry';

const work = vi.hoisted(() => ({ calls: [] as AheadGround[], at: [] as number[], ready: new Set<string>() }));
vi.mock('../mechanics/bandit/groundPath', async (actual) => ({
  ...(await actual<typeof import('../mechanics/bandit/groundPath')>()),
  workAhead: (_: unknown, ground: AheadGround, now: number) => (work.calls.push(ground), work.at.push(now), work.ready.has(ground.name)),
}));
beforeEach(() => void Object.assign(work, { calls: [], at: [], ready: new Set<string>() }));

function garden(on: boolean): Level {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = on;
  try {
    const level = buildJourney(1);
    if (on) placeGardenGroups(level);
    return level;
  } finally {
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped;
  }
}
/** What is asked for with him standing at the seal and so many seasons won, until nothing more is. */
function asked(level: Level, won: number): AheadGround[] {
  const sim = new Sim(level), y = sim.physics.groundHeight(GARDEN_SEAL_XZ.x, GARDEN_SEAL_XZ.z, 90).y, player = components.createPlayer(sim, level), b = new Battles(level);
  Object.assign(player.pos, { ...GARDEN_SEAL_XZ, y });
  b.setClearedActs(G, won);
  const found: AheadGround[] = [];
  for (let i = 0; i < 12; i++) {
    work.calls.length = 0;
    b.prepare(sim.context(emptyInput(), FIXED_DT));
    if (!work.calls.length) return found;
    expect(work.calls).toHaveLength(1);
    // (the first call for a ground leaves it unfinished, the second finishes it: noted once)
    if (!work.ready.has(work.calls[0].name)) found.push(work.calls[0]);
    work.ready.add(work.calls[0].name);
  }
  throw Error('it never ends');
}

it('main.ts: prepared where the battles are not stepped, too: while he appears after a load, and while an entrance is shown', () => {
  // RED IF: the step ends at a shown entrance without the call (as it did: nothing was prepared in all its seconds), or the call for his appearing goes, or stands beside a step of the battles.
  expect(mainText).toMatch(/if \(still\) \{\n\s*if \(battles\.any\) battles\.prepare\(sim\.context\(i, FIXED_DT\), true\);[^\n]*\n\s*return;/);
  expect(mainText).toMatch(/const waits = scene\.held \|\| \(!!garden && \(spawnT > 0 \|\| run\.falling\)\);[^\n]*\n\s*if \(garden && spawnT > 0 && !run\.falling && battles\.any\) battles\.prepare\(sim\.context\(si, stepDt\)\);[^\n]*\n\s*if \(!waits && battles\.any && battles\.step\(/);
});

describe("the ways prepared before a season's first enemy may act (seed 1)", () => {
  it('spring: its bandits, the Butcher, its lieutenant, in this order; summer, autumn and winter: not one call', () => {
    // RED IF: those who are only called in as the season opens (all its bandits) are not known by their class, a class of the other seasons comes into aheadOfBattle.ts's table, a bandit, a berserker or a lieutenant is put into one of them, or Garden.comesNext() mixes the acts up.
    const level = garden(true);
    const spring = asked(level, 0);
    expect(spring.map((g) => g.name), 'spring, and nothing beside it').toEqual([`battle ${G}, act 1`]);
    expect(spring[0].shapes).toEqual([AHEAD_SHAPES.banditTwo, AHEAD_SHAPES.berserkerTwo, AHEAD_SHAPES.lieutenantTwo]);
    expect(spring[0].boxes.length).toBe((level.battles!.find((q) => q.groupId === G) as unknown as { acts: { ground: unknown[] }[] }).acts[0].ground.length);
    for (const won of [1, 2, 3]) {
      work.ready.clear();
      expect(asked(level, won), `${won} won`).toEqual([]);
    }
  }, 240_000);
  it('while an entrance is shown the time stands: what the searches spent in the step before it does not hold the work back', () => {
    // RED IF: HeartBattles.prepare hands the standing time on (workAhead does nothing in a step whose budget is used up, and that step would last the whole entrance).
    const level = garden(true), sim = new Sim(level), player = components.createPlayer(sim, level), b = new HeartBattles(level, null, { sim, spawn: () => undefined });
    Object.assign(player.pos, { ...GARDEN_SEAL_XZ, y: sim.physics.groundHeight(GARDEN_SEAL_XZ.x, GARDEN_SEAL_XZ.z, 90).y });
    const ctx = { ...sim.context(emptyInput(), FIXED_DT), time: 12.5 };
    b.prepare(ctx);
    b.prepare(ctx, true);
    expect(work.at).toEqual([12.5, -1]);
  }, 240_000);
  it('the garden switched off: not one call, wherever a battle of the level stands', () => {
    // RED IF: a battle without a season's acts, or one in which none of the three classes fights, is worked for.
    const level = garden(false), sim = new Sim(level), player = components.createPlayer(sim, level), b = new Battles(level);
    expect(level.battles!.length, 'THE CONTROL: there are battles').toBeGreaterThan(0);
    for (const q of level.battles!) for (const { min, max } of q.ground ?? []) {
      Object.assign(player.pos, { x: (min.x + max.x) / 2, y: max.y, z: (min.z + max.z) / 2 });
      b.prepare(sim.context(emptyInput(), FIXED_DT));
    }
    expect(work.calls).toEqual([]);
  }, 240_000);
});

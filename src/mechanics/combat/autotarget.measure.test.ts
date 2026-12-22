// AUTO TARGET: does any fight get too easy? The same fights with the pick as it was and with the closest enemy (AUTO.on), on the
// bench's own players. The one who gains most is the one who never turns his camera.
//   MEASURE=1 npx vitest run src/mechanics/combat/autotarget.measure.test.ts --maxWorkers=1
import { expect, it } from 'vitest';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { AUTO } from './autoTarget';
import { decentBot, fixedLookBot, gauntletRow, HEADER, hintFor, panicBot, row, runCohort, runGauntlet, skilledBot, spamBot, withAbilities, withAbilityMash, type BotMaker } from './bench';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const player = (o: PlayerOptions) => createPlayer(o);
const ALL = ['berserk', 'fire', 'phase'] as const;
const both = <T>(f: () => T): [T, T] => {
  const out = [false, true].map((on) => { AUTO.on = on; try { return f(); } finally { AUTO.on = true; } });
  return [out[0], out[1]];
};

it.skipIf(env.MEASURE !== '1')('four blades, 15 layouts; three squads in a row, 40 seeds: the old pick and the closest enemy', { timeout: 7_200_000 }, () => {
  const bots: [string, BotMaker][] = [['MASH, camera fixed', fixedLookBot], ['MASH, camera on him', spamBot], ['PANIC', panicBot], ['DECENT', decentBot(hintFor())], ['SKILLED', skilledBot(hintFor())]];
  console.log(`AUTO 4 blades\nAUTO ${HEADER}`);
  for (const [name, bot] of bots) {
    const [a, b] = both(() => runCohort({ player, enemy: createNinja, bot, size: 4 }));
    console.log(`AUTO ${row(`${name} old`, a)}\nAUTO ${row(`${name} NEW`, b)}`);
  }
  const runs = Number(env.AUTO_RUNS ?? 40);
  const g: [string, BotMaker, readonly (typeof ALL)[number][]][] = [
    ['MASH, camera fixed', fixedLookBot, []], ['MASH + all three (gate: at most 1/3)', withAbilityMash(spamBot), ALL], ['fixed camera + all three', withAbilityMash(fixedLookBot), ALL],
    ['DECENT + all three (gate: 2/3)', withAbilities(decentBot(hintFor())), ALL], ['SKILLED + all three (gate: 14/15)', withAbilities(skilledBot(hintFor())), ALL], ['SKILLED, none', skilledBot(hintFor()), []],
  ];
  for (const [name, bot, abilities] of g) {
    const [a, b] = both(() => runGauntlet({ player, enemy: createNinja, bot, abilities, waves: 3, runs }));
    console.log(`AUTO ${gauntletRow(`${name} old`, a)}\nAUTO ${gauntletRow(`${name} NEW`, b)}`);
  }
  expect(AUTO.on).toBe(true);
});

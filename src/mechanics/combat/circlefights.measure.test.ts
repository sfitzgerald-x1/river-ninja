// MEASURE (scratch): the fights of the test player who uses the circle, 22 / 40 against 20 / 30, at 5 hearts + 5 shurikens and 4 + 3.
import { it } from 'vitest';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { COMBAT } from '../shared/tuning';
import { gauntletRow, HEADER, hintFor, row, runCohort, runGauntlet, skilledBot, withAbilities } from './bench';

const ALL = ['berserk', 'fire', 'phase'] as const;
const C = COMBAT as unknown as { shurikenMax: number; spin: { damageMin: number; damageMax: number } };
it.runIf(process.env.MEASURE === '1')('circle fights', () => {
  console.log(`CF ${HEADER}`);
  for (const [hearts, stars] of [[5, 5], [4, 3]] as const) {
    C.shurikenMax = stars;
    const player = (o: any) => createPlayer({ ...o, maxHp: hearts } as any) as any;
    for (const [name, lo, hi] of [['old', 22, 40], ['NEW', 20, 30]] as const) {
      C.spin.damageMin = lo;
      C.spin.damageMax = hi;
      const tag = `${hearts}h${stars}s ${name}`;
      for (const size of [2, 4]) console.log(`CF ${row(`${tag} SKILLED x${size}`, runCohort({ player, enemy: createNinja, bot: skilledBot(hintFor()), size }))}`);
      console.log(`CF ${gauntletRow(`${tag} SKILLED, none, 3 squads`, runGauntlet({ player, enemy: createNinja, bot: skilledBot(hintFor()), waves: 3, runs: 30 }))}`);
      console.log(`CF ${gauntletRow(`${tag} SKILLED + all three, 3 squads`, runGauntlet({ player, enemy: createNinja, bot: withAbilities(skilledBot(hintFor())), abilities: ALL, waves: 3, runs: 30 }))}`);
    }
  }
}, 7_200_000);

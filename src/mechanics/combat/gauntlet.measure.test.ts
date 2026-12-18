// THE GAUNTLET GATES — the abilities' fairness bench, one documented entry point.
//
//   MEASURE=1 npx vitest run src/mechanics/combat/gauntlet.measure.test.ts --maxWorkers=1
//
// Run it with ONE worker when the machine's one-minute load is under 25 (it takes about a minute). Without MEASURE only a
// one-run smoke check runs. A gauntlet is three (or five) 4-squads of blades in a row: pips, charges and cooldowns carry
// over, no heal, 6–10 s of walking between squads; every run has its own seed (the enemies' start points, the wave gaps
// and a 0–3 frame reaction delay for the bot), so N runs are N distinct runs (see bench.ts › runGauntlet).
//
// THE GATES (re-based by the mechanics lead on the robust SKILLED bot, at a 0–3 frame reaction delay):
//   1. SPAM + all three abilities clears AT MOST ONE THIRD of three-fight gauntlets (30 runs) — mashing with the
//      abilities must not win a run. The five-fight row is reported, not gated.
//   2. DECENT + all three wins AT LEAST 10 of 15 three-fight gauntlets.
//   3. SKILLED + all three wins AT LEAST 14 of 15 three-fight gauntlets, and clears FASTER (median of wins) than SKILLED
//      without abilities.
//
// To reuse the cohorts for another enemy (e.g. the Shogun's guards), call runGauntlet with your own `enemy` factory.
import { describe, expect, it } from 'vitest';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import * as PLAYER_MOD from '../player/player';
import type { PlayerOptions } from '../shared/player';
import { DECENT_FINISH, finishRow, SKILLED_FINISH, withFinishPlay, withFinisherReceivers, berserkFireSpamBot, berserkMashBot, berserkThrowSpamBot, decentBot, fireHoldMashBot, gauntletRow, hintFor, mash4Bot, rewardRow, runGauntlet, skilledBot, spamBot, stepSpamBot, withAbilities, withAbilityMash } from './bench';
import { FINISHER, STEALTH_HEAL } from './playerCombat';
import { REWARD } from '../shared/tuning';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = env.MEASURE === '1';
const player = (o: PlayerOptions) => createPlayer(o);
const ALL = ['berserk', 'fire', 'phase'] as const;

describe('the gauntlet gates', () => {
  it('smoke: one SPAM + all three gauntlet runs to an outcome', () => {
    const g = runGauntlet({ player, enemy: createNinja, bot: withAbilityMash(spamBot), abilities: ALL, runs: 1 });
    expect(g.runs).toBe(1);
    expect(g.wins + Object.values(g.diedIn).reduce((a, b) => a + b, 0)).toBe(1);
  }, 120_000);
  it.runIf(MEASURE)('SPAM ≤ 1/3 (three fights) · DECENT ≥ 10/15 · SKILLED ≥ 14/15 and faster than without abilities', () => {
    const spam3 = runGauntlet({ player, enemy: createNinja, bot: withAbilityMash(spamBot), abilities: ALL, waves: 3, runs: 30 });
    const spam5 = runGauntlet({ player, enemy: createNinja, bot: withAbilityMash(spamBot), abilities: ALL, waves: 5, runs: 30 });
    const decent = runGauntlet({ player, enemy: createNinja, bot: withAbilities(decentBot(hintFor())), abilities: ALL, runs: 15 });
    const skilled = runGauntlet({ player, enemy: createNinja, bot: withAbilities(skilledBot(hintFor())), abilities: ALL, runs: 15 });
    const bare = runGauntlet({ player, enemy: createNinja, bot: skilledBot(hintFor()), runs: 15 });
    console.log(
      [
        '── THE GAUNTLET GATES (0–3 frame reaction delay, distinct seeds)',
        gauntletRow('SPAM + all three · 3 fights', spam3),
        gauntletRow('SPAM + all three · 5 fights (reported)', spam5),
        gauntletRow('DECENT + all three · 3 fights', decent),
        gauntletRow('SKILLED + all three · 3 fights', skilled),
        gauntletRow('SKILLED, no abilities · 3 fights', bare),
      ].join('\n'),
    );
    expect(spam3.wins, 'SPAM + all three ≤ 1/3').toBeLessThanOrEqual(spam3.runs / 3);
    expect(decent.wins, 'DECENT + all three ≥ 10/15').toBeGreaterThanOrEqual(10);
    expect(skilled.wins, 'SKILLED + all three ≥ 14/15').toBeGreaterThanOrEqual(14);
    expect(skilled.clear, 'SKILLED + all three faster than without abilities').toBeLessThan(bare.clear);
  }, 3_600_000);
  it.runIf(MEASURE && env.A9 === '1')('A9 rows (40 seeds, three-fight gauntlets): the new kit — reported, the gates applied by hand', () => {
    const n = 40;
    const rows: [string, ReturnType<typeof runGauntlet>][] = [];
    const run = (name: string, bot: Parameters<typeof runGauntlet>[0]['bot'], abilities: readonly ('berserk' | 'fire' | 'phase')[] = ALL) =>
      rows.push([name, runGauntlet({ player, enemy: createNinja, bot, abilities, runs: n })]);
    run('SPAM + all three (taps)', withAbilityMash(spamBot));
    run('FIRE-HOLD masher (L3 into packs)', fireHoldMashBot);
    run('BERSERK masher (X, mash at ×2)', berserkMashBot);
    run('X then spam E (throws at ×2)', berserkThrowSpamBot);
    run('X then spam R (taps, then L3)', berserkFireSpamBot);
    run('STEP-SPAM (free steps on tells)', stepSpamBot);
    run('DECENT + all three', withAbilities(decentBot(hintFor())));
    run('SKILLED + all three', withAbilities(skilledBot(hintFor())));
    run('SKILLED, no abilities', skilledBot(hintFor()), []);
    console.log(['── A9 GAUNTLET (three 4-squads, 40 distinct seeds, 0–3 frame reaction delay)', ...rows.map(([k, g]) => gauntletRow(k, g))].join('\n'));
    expect(rows).toHaveLength(9);
  }, 3_600_000);
  it.runIf(MEASURE && env.A10 === '1')('A10 session (40 seeds, three 4-squads): the reward with bots that PLAY for the finisher; the attribution row; finish-everything — reported, not tuned', () => {
    const n = 40;
    // (a blade without the enemies' E-FINISH takes a 'finisher' as an ordinary swipe: withFinisherReceivers emulates the
    // receiver rule on such a blade, and uses a real E-FINISH blade as it is)
    const blade = withFinisherReceivers(createNinja);
    const rows: [string, ReturnType<typeof runGauntlet>][] = [];
    const run = (name: string, bot: Parameters<typeof runGauntlet>[0]['bot'], abilities: readonly ('berserk' | 'fire' | 'phase')[] = ALL) =>
      rows.push([name, runGauntlet({ player, enemy: blade, bot, abilities, runs: n })]);
    const decent = () => withFinishPlay(withAbilities(decentBot(hintFor())), DECENT_FINISH);
    const skilled = () => withFinishPlay(withAbilities(skilledBot(hintFor())), SKILLED_FINISH);
    run('MASHER (button every 4 frames) + all three', withAbilityMash(mash4Bot));
    run('SPAM + all three (taps)', withAbilityMash(spamBot));
    run('DECENT + all three (plays for it)', decent());
    run('SKILLED + all three (plays for it)', skilled());
    run('SKILLED, no abilities (plays for it)', withFinishPlay(skilledBot(hintFor()), SKILLED_FINISH), []);
    run('FINISH EVERYTHING (skilled + all three)', withFinishPlay(withAbilities(skilledBot(hintFor())), { ...SKILLED_FINISH, every: true, openBelowFull: false }));
    // ATTRIBUTION: DECENT with the reward OFF — with the HEALTH pick's regeneration, and with main's (8 s delay, 4 s a pip,
    // also while engaged; the HEALTH pick's own test override)
    const sp = REWARD.spill as unknown as Record<string, number>;
    const keep = { ...sp };
    const H = (PLAYER_MOD as unknown as { HEALTH_RULES?: { regenOnlyUnengaged: boolean; regenDelay: number; regenInterval: number } }).HEALTH_RULES;
    const keepH = H ? { ...H } : null;
    FINISHER.on = false;
    STEALTH_HEAL.on = false;
    sp.fire = sp.phase = sp.berserk = 0;
    try {
      run('DECENT + all three · reward OFF', decent());
      if (H) Object.assign(H, { regenOnlyUnengaged: false, regenDelay: 8, regenInterval: 4 });
      run(`DECENT + all three · reward OFF · main's regen${H ? '' : ' (no HEALTH pick on this tree: same as above)'}`, decent());
    } finally {
      FINISHER.on = true;
      STEALTH_HEAL.on = true;
      Object.assign(sp, keep);
      if (H && keepH) Object.assign(H, keepH);
    }
    console.log(
      [
        '── A10 SESSION (three 4-squads, 40 distinct seeds, 0–3 frame reaction delay)',
        ...rows.map(([k, g]) => gauntletRow(k, g)),
        '── reward per row (medians per run)',
        ...rows.map(([k, g]) => rewardRow(k, g)),
        '── finisher windows and heals per run',
        ...rows.map(([k, g]) => finishRow(k, g)),
      ].join('\n'),
    );
    expect(rows).toHaveLength(8);
  }, 3_600_000);
});

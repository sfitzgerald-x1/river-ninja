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
import type { PlayerOptions } from '../shared/player';
import { fight, phaseFarmBot, sneakBot, withFinisherReceivers, lowHpLoneTarget, withLaunchFinish, berserkFireSpamBot, berserkMashBot, berserkThrowSpamBot, decentBot, finisherFisherBot, fireHoldMashBot, gauntletRow, hintFor, mash4Bot, rewardRow, runGauntlet, skilledBot, spamBot, stepSpamBot, streakHolderBot, withAbilities, withAbilityMash } from './bench';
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
  it.runIf(MEASURE && env.A10 === '1')('A10 rows (40 seeds): the fodder-kill reward ON vs OFF, the stealth heal, sneak and farming rates — reported, the gates applied by hand', () => {
    const n = 40;
    // (a blade without the enemies' E-FINISH takes a 'finisher' as an ordinary swipe: withFinisherReceivers emulates the
    // receiver rule on such a blade, and uses a real E-FINISH blade as it is)
    const blade = withFinisherReceivers(createNinja);
    const rows: [string, ReturnType<typeof runGauntlet>][] = [];
    const run = (name: string, bot: Parameters<typeof runGauntlet>[0]['bot'], abilities: readonly ('berserk' | 'fire' | 'phase')[] = ALL, waves = 3) =>
      rows.push([name, runGauntlet({ player, enemy: blade, bot, abilities, runs: n, waves })]);
    const decent = () => withLaunchFinish(withAbilities(decentBot(hintFor())), lowHpLoneTarget);
    const skilled = () => withLaunchFinish(withAbilities(skilledBot(hintFor())), lowHpLoneTarget);
    run('MASHER (button every 4 frames) + all three', withAbilityMash(mash4Bot));
    run('SPAM + all three (taps)', withAbilityMash(spamBot));
    run('DECENT + all three', decent());
    run('SKILLED + all three', skilled());
    run('SKILLED, no abilities', withLaunchFinish(skilledBot(hintFor()), lowHpLoneTarget), []);
    run('FINISHER FISHER', finisherFisherBot);
    run('STREAK HOLDER (decent, safe)', streakHolderBot);
    run('FARMING (invisibility → assassinate) · 3', phaseFarmBot);
    // the same rows with the WHOLE reward off: no finisher, no ink spill, no stealth heal
    const sp = REWARD.spill as unknown as Record<string, number>;
    const keep = { ...sp };
    FINISHER.on = false;
    STEALTH_HEAL.on = false;
    sp.fire = sp.phase = sp.berserk = 0;
    try {
      run('MASHER + all three · reward OFF', withAbilityMash(mash4Bot));
      run('SPAM + all three · reward OFF', withAbilityMash(spamBot));
      run('DECENT + all three · reward OFF', decent());
      run('SKILLED + all three · reward OFF', skilled());
    } finally {
      FINISHER.on = true;
      STEALTH_HEAL.on = true;
      Object.assign(sp, keep);
    }
    const med = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)];
    // SNEAK: a camp of 5 unaware guards 12 m ahead, facing away, the player at 2 pips, no abilities — a patient
    // stealth bot (to each back, crouched; it fights only once someone is alerted)
    const camp = Array.from({ length: n }, (_, k) =>
      fight({ player, enemy: blade, bot: sneakBot(decentBot(hintFor())), size: 5, radius: 4, approach: 12, unaware: true, startHp: 2, campYaw: 0, seed: 3001 + k, vary: true, maxTime: 90 }),
    );
    const perMin = (heal: number, secs: number) => (secs > 0 ? (60 * heal) / secs : 0);
    const sneakRow = `SNEAK camp (5 unaware, start 2 pips)       wins ${camp.filter((r) => r.won).length}/${n} · pips at the end median ${med(camp.map((r) => r.hpEnd ?? 0))} (min ${Math.min(...camp.map((r) => r.hpEnd ?? 0))}) · assassinations ${med(camp.map((r) => r.reward!.kills.assassination))} / run · healed by assassination ${med(camp.map((r) => r.reward!.healed.assassination))} / run (capped by the 5 pips) · ${med(camp.filter((r) => r.won).map((r) => perMin(r.reward!.healed.assassination, r.clear))).toFixed(2)} pips / min of camp`;
    // FINISHER FARM: one 4-squad, the finisher fisher (kites, opens windows, finishes), up to 180 s, starting at 2 pips
    const farm = Array.from({ length: n }, (_, k) =>
      fight({ player, enemy: blade, bot: finisherFisherBot, size: 4, startHp: 2, seed: 4001 + k, vary: true, maxTime: 180 }),
    );
    const farmRow = `FINISHER FARM (one 4-squad, start 2 pips)  wins ${farm.filter((r) => r.won).length}/${n} · finishers ${med(farm.map((r) => r.reward!.finishers))} / run (max ${Math.max(...farm.map((r) => r.reward!.finishers))}) · healed by finishers ${med(farm.map((r) => r.reward!.healed.finisher))} / run (max ${Math.max(...farm.map((r) => r.reward!.healed.finisher))}) · ${med(farm.map((r) => perMin(r.reward!.healed.finisher, r.clear > 0 ? r.clear : 180))).toFixed(2)} pips / min · ended at full health in ${farm.filter((r) => (r.hpEnd ?? 0) >= 5).length}/${n} runs`;
    console.log(['── A10 GAUNTLET (three 4-squads, 40 distinct seeds, 0–3 frame reaction delay)', ...rows.map(([k, g]) => gauntletRow(k, g)), '── A10 reward per row (medians per run)', ...rows.map(([k, g]) => rewardRow(k, g)), '── A10 SNEAK / FARM', sneakRow, farmRow].join('\n'));
    expect(rows).toHaveLength(12);
  }, 3_600_000);
});

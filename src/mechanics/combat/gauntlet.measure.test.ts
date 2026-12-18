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
import { STEALTH_HEAL } from './playerCombat';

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
  it.runIf(MEASURE && env.A10 === '1')('A10 rows (40 seeds): the fodder-kill reward + the STEALTH HEAL — reported, the gates applied by hand', () => {
    const n = 40;
    // (main's blades take a 'finisher' as an ordinary swipe until the enemies' E-FINISH lands: emulated here —
    // executed while knocked down / staggered / launched)
    const blade = withFinisherReceivers(createNinja);
    const rows: [string, ReturnType<typeof runGauntlet>][] = [];
    const run = (name: string, bot: Parameters<typeof runGauntlet>[0]['bot'], abilities: readonly ('berserk' | 'fire' | 'phase')[] = ALL, waves = 3) =>
      rows.push([name, runGauntlet({ player, enemy: blade, bot, abilities, runs: n, waves })]);
    run('MASHER (button every 4 frames) + all three', withAbilityMash(mash4Bot));
    run('SPAM + all three (taps)', withAbilityMash(spamBot));
    run('FINISHER FISHER', finisherFisherBot);
    run('STREAK HOLDER (decent, safe)', streakHolderBot);
    run('FARMING (invisibility → assassinate) · 3', phaseFarmBot);
    run('FARMING (invisibility → assassinate) · 5', phaseFarmBot, ALL, 5);
    run('DECENT + all three', withLaunchFinish(withAbilities(decentBot(hintFor())), lowHpLoneTarget));
    run('SKILLED + all three', withLaunchFinish(withAbilities(skilledBot(hintFor())), lowHpLoneTarget));
    run('SKILLED, no abilities', withLaunchFinish(skilledBot(hintFor()), lowHpLoneTarget), []);
    STEALTH_HEAL.on = false;
    try {
      run('DECENT + all three · stealth heal OFF', withLaunchFinish(withAbilities(decentBot(hintFor())), lowHpLoneTarget));
      run('SKILLED + all three · stealth heal OFF', withLaunchFinish(withAbilities(skilledBot(hintFor())), lowHpLoneTarget));
    } finally {
      STEALTH_HEAL.on = true;
    }
    // SNEAK: a camp of 5 unaware guards 12 m ahead (facing its centre), the player at 2 pips, no abilities
    const camp = Array.from({ length: n }, (_, k) =>
      fight({ player, enemy: blade, bot: sneakBot(decentBot(hintFor())), size: 5, radius: 4, approach: 12, unaware: true, startHp: 2, campYaw: 0, seed: 3001 + k, vary: true, maxTime: 60 }),
    );
    const med = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)];
    const sum = (f: (r: (typeof camp)[number]) => number) => camp.reduce((acc, r) => acc + f(r), 0);
    const sneakRow = `SNEAK camp (5 unaware, start 2 pips)        wins ${camp.filter((r) => r.won).length}/${n} · pips at the end median ${med(camp.map((r) => r.hpEnd ?? 0))} (min ${Math.min(...camp.map((r) => r.hpEnd ?? 0))}, max ${Math.max(...camp.map((r) => r.hpEnd ?? 0))}) · kills by kind (totals) hit/finisher/assassination/thrown/fire ${sum((r) => r.reward!.kills.hit)}/${sum((r) => r.reward!.kills.finisher)}/${sum((r) => r.reward!.kills.assassination)}/${sum((r) => r.reward!.kills.thrown)}/${sum((r) => r.reward!.kills.fire)} · healed by assassination median ${med(camp.map((r) => r.reward!.healed.assassination))} (max ${Math.max(...camp.map((r) => r.reward!.healed.assassination))})`;
    console.log(['── A10 GAUNTLET (40 distinct seeds, 0–3 frame reaction delay; finishers executed by the emulated receiver rule)', ...rows.map(([k, g]) => gauntletRow(k, g)), '── A10 reward per row (medians per run)', ...rows.map(([k, g]) => rewardRow(k, g)), '── A10 SNEAK', sneakRow].join('\n'));
    expect(rows).toHaveLength(11);
  }, 3_600_000);
});

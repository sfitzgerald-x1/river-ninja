// Bandit King fight measurements with the REAL player + kit (bots in ./bots). Always on: a small subset of what the
// brief demands (spam loses, skill wins, the encounter's squad spacing holds). MEASURE=1 runs 40 seeds per bot and
// asserts the boss-one DESIGN gates (GATE below). The reading bots (skilled, decent, camper) press the sword in the
// kit's rhythm; the spammer mashes. Run it with --maxWorkers=1.
import { describe, expect, it } from 'vitest';
import { BANDIT_KING } from '../shared/tuning';
import { fight, type BotKind, type FightResult } from './bots';
import { CONTACT_STATS } from './common';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
/** MEASURE: the 40-fight cohorts (seeds 1–40) the K6 tuning was set from; always on: a 3-seed subset. */
const SEEDS = MEASURE ? 40 : 3;
const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const runs = (k: BotKind, n: number = SEEDS) => Array.from({ length: n }, (_, s) => fight(k, s + 1));
function summary(name: string, rs: FightResult[]): string {
  const wins = rs.filter((r) => r.won);
  const deaths: Record<string, number> = {};
  for (const r of rs) if (r.deathBy) deaths[r.deathBy.src] = (deaths[r.deathBy.src] ?? 0) + 1;
  return `${name}: wins ${wins.length}/${rs.length}, died ${rs.filter((r) => r.died).length}, median win ${wins.length ? med(wins.map((r) => r.t)).toFixed(1) : '–'} s, median pips lost ${med(rs.map((r) => r.pipsLost))} (wins: ${wins.length ? med(wins.map((r) => r.pipsLost)) : '–'}), clean wins ${wins.filter((r) => r.pipsLost === 0).length}, median wall stuns ${med(rs.map((r) => r.wallStuns))}, spacing violations ${rs.reduce((s, r) => s + r.spacingViolations, 0)}, hit pairs < 0.25 s ${rs.reduce((s, r) => s + r.hitPairs, 0)}, killing blows ${JSON.stringify(deaths)}`;
}
/**
 * The boss-one DESIGN gates on 40 fights (Mechanics Lead ruling, K7): spam ≤ 1 win; panic ≤ 2; decent 24–32 wins
 * (60–80 %); skilled ≥ 36 (90 %) with a median win of 70–110 s and median pips lost ≤ 2; the camper never wins clean;
 * 0 spacing violations.
 */
const GATE = { spamWinsMax: 1, panicWinsMax: 2, decentWins: [24, 32], skilledWinsMin: 36, skilledMedianWin: [70, 110], skilledMedianPipsMax: 2 } as const;

describe(`Bandit King vs bots (real player + kit, toll camp, ${SEEDS} seeded starts; HP ${BANDIT_KING.hp}, flurry gap ${BANDIT_KING.flurry.gap} s, enrage tells × ${BANDIT_KING.enrageTellMul})`, () => {
  it('SPAM LOSES: attacking every 7 frames and never dodging, the spammer dies', () => {
    const rs = runs('spam');
    console.log('[king-bots] ' + summary('spam', rs));
    if (MEASURE) expect(rs.filter((r) => r.won).length).toBeLessThanOrEqual(GATE.spamWinsMax);
    else expect(rs.filter((r) => r.died).length).toBe(SEEDS);
  }, 3_600_000);

  it('SKILL WINS: the skilled bot beats the King; the whole encounter keeps the squad spacing (0 violations)', () => {
    const rs = runs('skilled');
    console.log('[king-bots] ' + summary('skilled', rs));
    const wins = rs.filter((r) => r.won);
    if (MEASURE) {
      expect(wins.length).toBeGreaterThanOrEqual(GATE.skilledWinsMin);
      const t = med(wins.map((r) => r.t));
      expect(t).toBeGreaterThanOrEqual(GATE.skilledMedianWin[0]);
      expect(t).toBeLessThanOrEqual(GATE.skilledMedianWin[1]);
      expect(med(wins.map((r) => r.pipsLost))).toBeLessThanOrEqual(GATE.skilledMedianPipsMax);
    } else expect(wins.length).toBeGreaterThanOrEqual(SEEDS - 1);
    for (const r of rs) {
      expect(r.spacingViolations).toBe(0);
      expect(r.hitPairs).toBe(0);
    }
  }, 3_600_000);

  it.runIf(MEASURE)('MEASURE: panic, decent (40 each), the platform camper (40), contact-gate rate', () => {
    const panic = runs('panic');
    console.log('[king-bots] ' + summary('panic', panic));
    expect(panic.filter((r) => r.won).length).toBeLessThanOrEqual(GATE.panicWinsMax);
    const decent = runs('decent');
    console.log('[king-bots] ' + summary('decent', decent));
    const dw = decent.filter((r) => r.won).length;
    expect(dw).toBeGreaterThanOrEqual(GATE.decentWins[0]);
    expect(dw).toBeLessThanOrEqual(GATE.decentWins[1]);
    const camp = runs('camper');
    console.log('[king-bots] ' + summary('camper (watch platform)', camp));
    console.log(`[king-bots] contact gate (all fights in this file's worker): ${CONTACT_STATS.withheld} of ${CONTACT_STATS.strikes} player contacts withheld (${((100 * CONTACT_STATS.withheld) / Math.max(1, CONTACT_STATS.strikes)).toFixed(2)} %)`);
    // a decent player camping the platform does NOT win unhurt
    expect(camp.filter((r) => r.won && r.pipsLost === 0).length).toBe(0);
    for (const r of [...panic, ...decent, ...camp]) expect(r.spacingViolations).toBe(0);
  }, 7_200_000);
});

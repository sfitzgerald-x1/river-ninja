// Bandit King fight measurements with the REAL player + kit (bots in ./bots). Always on: a small subset of what the
// brief demands (spam loses, skill wins, the encounter's squad spacing holds). MEASURE=1 runs 40 seeds per bot and
// asserts the boss-one DESIGN gates (GATE below). The reading bots (skilled, decent, camper) press the sword in the
// kit's rhythm; the spammer mashes. Run it with --maxWorkers=1.
import { describe, expect, it, vi } from 'vitest';
import { BANDIT_KING } from '../shared/tuning';
import { fight, type BotKind, type FightResult } from './bots';
import { CONTACT_STATS } from './common';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
/** MEASURE: the 40-fight cohorts (seeds 1–40) the K6 tuning was set from; always on: a 3-seed subset. */
const SEEDS = MEASURE ? 40 : 3;
const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
/** The arena: the ascent's camp (the level's first arena: 3.5 m palisade W / S, the river bank E, open ground N, a
 *  3.5 m deck; three henchmen sitting at the fire) — CAMP=toll for the POC's toll camp. */
const ARENA: 'toll' | 'ascent' = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CAMP === 'toll' ? 'toll' : 'ascent';
/** The bench standard's time cap (180 s; a timeout is neither a win nor a death). */
const runs = (k: BotKind, n: number = SEEDS) => Array.from({ length: n }, (_, s) => fight(k, s + 1, { camp: ARENA, maxTime: MEASURE ? 180 : undefined }));
/** Every cohort: the squad spacing between DIFFERENT attackers' strikes, and no two hits on the player within 0.25 s. */
function expectSpacing(rs: FightResult[]): void {
  for (const r of rs) {
    expect(r.spacingViolations).toBe(0);
    expect(r.hitPairs).toBe(0);
  }
}
function summary(name: string, rs: FightResult[]): string {
  const wins = rs.filter((r) => r.won);
  const deaths: Record<string, number> = {};
  for (const r of rs) if (r.deathBy) deaths[r.deathBy.src] = (deaths[r.deathBy.src] ?? 0) + 1;
  return `${name}: wins ${wins.length}/${rs.length}, died ${rs.filter((r) => r.died).length}, median win ${wins.length ? med(wins.map((r) => r.t)).toFixed(1) : '–'} s, median pips lost ${med(rs.map((r) => r.pipsLost))} (wins: ${wins.length ? med(wins.map((r) => r.pipsLost)) : '–'}), clean wins ${wins.filter((r) => r.pipsLost === 0).length}, median wall stuns ${med(rs.map((r) => r.wallStuns))}, spacing violations ${rs.reduce((s, r) => s + r.spacingViolations, 0)}, hit pairs < 0.25 s ${rs.reduce((s, r) => s + r.hitPairs, 0)}, killing blows ${JSON.stringify(deaths)}`;
}
/**
 * The boss-one DESIGN gates on 40 fights, re-based on the honest bench (bench standard, plan §11.17; Mechanics Lead
 * rulings after K9): spam ≤ 1 win; panic ≤ 2; decent 70–85 % wins (28–34) with ≤ 20 % deaths and a median win ≤ 110 s
 * — the bound is 115 s: the K9 run on the landing code (pick a7b6e26: 34 wins, 6 deaths, median 112.8 s) was ruled
 * noise against 110; skilled ≥ 90 % (36) with a median win of 60–110 s and median pips lost ≤ 2; the camper never
 * wins clean; 0 spacing violations.
 */
const GATE = { spamWinsMax: 1, panicWinsMax: 2, decentWins: [28, 34], decentDeathsMax: 8, decentMedianWinMax: 115, skilledWinsMin: 36, skilledMedianWin: [60, 110], skilledMedianPipsMax: 2 } as const;


describe(`Bandit King vs bots (real player + kit, ${ARENA} camp, ${SEEDS} seeded starts; HP ${BANDIT_KING.hp}, reach ${BANDIT_KING.flurry.range} m, flurry gap ${BANDIT_KING.flurry.gap} s, enrage tells × ${BANDIT_KING.enrageTellMul})`, () => {
  it('SPAM LOSES: attacking every 7 frames and never dodging, the spammer dies (always on: BOTH camps, pinned)', () => {
    if (MEASURE) {
      const rs = runs('spam');
      console.log('[king-bots] ' + summary('spam', rs));
      expectSpacing(rs);
      expect(rs.filter((r) => r.won).length).toBeLessThanOrEqual(GATE.spamWinsMax);
      return;
    }
    for (const camp of ['ascent', 'toll'] as const) {
      const rs = Array.from({ length: SEEDS }, (_, s) => fight('spam', s + 1, { camp }));
      console.log(`[king-bots] ${camp}: ` + summary('spam', rs));
      expectSpacing(rs);
      expect(rs.filter((r) => r.died).length).toBe(SEEDS);
    }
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
    expectSpacing(rs);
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
    expect(decent.filter((r) => r.died).length).toBeLessThanOrEqual(GATE.decentDeathsMax);
    expect(med(decent.filter((r) => r.won).map((r) => r.t))).toBeLessThanOrEqual(GATE.decentMedianWinMax);
    const camp = runs('camper');
    console.log('[king-bots] ' + summary('camper (watch platform)', camp));
    console.log(`[king-bots] contact gate (all fights in this file's worker): ${CONTACT_STATS.withheld} of ${CONTACT_STATS.strikes} player contacts withheld (${((100 * CONTACT_STATS.withheld) / Math.max(1, CONTACT_STATS.strikes)).toFixed(2)} %)`);
    // a decent player camping the platform does NOT win unhurt
    expect(camp.filter((r) => r.won && r.pipsLost === 0).length).toBe(0);
    expectSpacing([...panic, ...decent, ...camp]);
  }, 7_200_000);
});

describe('THE ROAD AMBUSH vs bots (real player + kit, walking the bamboo road; 2 and 3 ambushers)', () => {
  it.runIf(MEASURE)('MEASURE: decent and skilled, 20 seeds each — the skilled bot loses 0–1 pips', () => {
    for (const n of [2, 3])
      for (const kind of ['decent', 'skilled'] as BotKind[]) {
        const rs = Array.from({ length: 20 }, (_, s) => fight(kind, s + 1, { ambush: n, maxTime: 40 }));
        const pips = rs.map((r) => r.pipsLost);
        console.log(`[ambush-bots] ${n} ambushers, ${kind}: cleared ${rs.filter((r) => r.won).length}/20, died ${rs.filter((r) => r.died).length}, median pips lost ${med(pips)}, mean ${(pips.reduce((a, b) => a + b, 0) / pips.length).toFixed(2)}, max ${Math.max(...pips)}, median clear ${med(rs.filter((r) => r.won).map((r) => r.t)).toFixed(1)} s`);
        expectSpacing(rs);
        if (kind === 'skilled') expect(med(pips)).toBeLessThanOrEqual(1);
      }
  }, 3_600_000);
});

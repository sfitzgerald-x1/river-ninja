// Bandit King fight measurements with the REAL player + kit (bots in ./bots). Always on: a small subset of what the
// brief demands (spam loses, skill wins, the encounter's squad spacing holds). MEASURE=1 prints the full table over
// 20 seeds per bot (fairness targets: spam loses ≥ 90 %, panic loses most, decent wins ≥ 60 %, skilled wins ≥ 95 %
// in 60–90 s losing 0–1 pips).
import { describe, expect, it } from 'vitest';
import { BANDIT_KING } from '../shared/tuning';
import { fight, type BotKind, type FightResult } from './bots';
import { CONTACT_STATS } from './common';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const SEEDS = MEASURE ? 20 : 3;
const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const runs = (k: BotKind, n: number = SEEDS) => Array.from({ length: n }, (_, s) => fight(k, s + 1));
function summary(name: string, rs: FightResult[]): string {
  const wins = rs.filter((r) => r.won);
  return `${name}: wins ${wins.length}/${rs.length}, died ${rs.filter((r) => r.died).length}, median win ${wins.length ? med(wins.map((r) => r.t)).toFixed(1) : '–'} s, median pips lost ${med(rs.map((r) => r.pipsLost))} (wins: ${wins.length ? med(wins.map((r) => r.pipsLost)) : '–'}), median wall stuns ${med(rs.map((r) => r.wallStuns))}, median King HP left ${med(rs.map((r) => r.kingHp)).toFixed(0)}, spacing violations ${rs.reduce((s, r) => s + r.spacingViolations, 0)}, hit pairs < 0.25 s ${rs.reduce((s, r) => s + r.hitPairs, 0)}`;
}

describe(`Bandit King vs bots (real player + kit, toll camp, ${SEEDS} seeded starts, HP ${BANDIT_KING.hp})`, () => {
  it('SPAM LOSES: attacking every 7 frames and never dodging, the spammer dies', () => {
    const rs = runs('spam');
    console.log('[king-bots] ' + summary('spam', rs));
    expect(rs.filter((r) => r.died).length).toBeGreaterThanOrEqual(Math.ceil(0.9 * SEEDS));
  }, 600000);

  it('SKILL WINS: the skilled bot beats the King; the whole encounter keeps the squad spacing (0 violations)', () => {
    const rs = runs('skilled');
    console.log('[king-bots] ' + summary('skilled', rs));
    expect(rs.filter((r) => r.won).length).toBeGreaterThanOrEqual(SEEDS - (MEASURE ? 1 : 0));
    for (const r of rs) {
      expect(r.spacingViolations).toBe(0);
      expect(r.hitPairs).toBe(0);
    }
  }, 600000);

  it.runIf(MEASURE)('MEASURE: the table (panic, decent; spacing over every fight); the platform camper over 10 seeds; contact-gate rate', () => {
    for (const k of ['panic', 'decent'] as BotKind[]) console.log('[king-bots] ' + summary(k, runs(k)));
    const camp = runs('camper', 10);
    console.log('[king-bots] ' + summary('camper (watch platform)', camp) + `, clean wins ${camp.filter((r) => r.won && r.pipsLost === 0).length}`);
    console.log(`[king-bots] contact gate (all fights in this file's worker): ${CONTACT_STATS.withheld} of ${CONTACT_STATS.strikes} player contacts withheld (${((100 * CONTACT_STATS.withheld) / Math.max(1, CONTACT_STATS.strikes)).toFixed(2)} %)`);
    // a decent player camping the platform does NOT win unhurt
    expect(camp.filter((r) => r.won && r.pipsLost === 0).length).toBe(0);
  }, 3_600_000);
});

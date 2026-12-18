// The Shogun master fairness bench (real player + real kit; the abilities are stand-ins, see bots.ts). Always on: a
// light subset. MEASURE=1: the full table, 20 seeds per cohort (run once, `--maxWorkers=4`).
import { describe, expect, it } from 'vitest';
import { masterFight, type Abilities, type MasterBot, type MasterFight } from './bots';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
function cohort(label: string, kind: MasterBot, seeds: number, abilities?: Abilities) {
  const fights: MasterFight[] = [];
  for (let s = 0; s < seeds; s++) fights.push(masterFight(kind, s, { abilities }));
  const wins = fights.filter((f) => f.won);
  const row = {
    label,
    wins: wins.length,
    seeds,
    medianWinT: median(wins.map((f) => f.t)),
    medianWinPips: median(wins.map((f) => f.pipsLost)),
    medianPhase: median(fights.map((f) => f.phaseReached)),
    closeHits: fights.reduce((a, f) => a + f.closeHits, 0),
  };
  console.log(`[master] ${label.padEnd(26)} wins ${row.wins}/${seeds} · median winning time ${row.medianWinT.toFixed(1)} s · median pips lost by winners ${row.medianWinPips} · median phase reached ${row.medianPhase} · hit pairs < 0.25 s: ${row.closeHits}`);
  return row;
}

describe('the Shogun master bench (real player + kit; stand-in abilities)', () => {
  it('always on: spam and the aimed masher lose; no two hits on the player within 0.25 s', () => {
    const spam = cohort('spam', 'spam', 2);
    const aimed = cohort('aimed mash', 'aimed', 2);
    expect(spam.wins + aimed.wins).toBe(0);
    expect(spam.closeHits + aimed.closeHits).toBe(0);
  }, 300_000);

  it.runIf(MEASURE)('MEASURE: every cohort (20 seeds)', () => {
    const ALL = { berserk: true, fire: true, phase: true };
    const rows = [
      cohort('spam', 'spam', 20),
      cohort('aimed mash', 'aimed', 20),
      cohort('base-kit skilled', 'baseSkilled', 20),
      cohort('abilities skilled', 'skilled', 20, ALL),
      cohort('abilities skilled − berserk', 'skilled', 20, { ...ALL, berserk: false }),
      cohort('abilities skilled − fire', 'skilled', 20, { ...ALL, fire: false }),
      cohort('abilities skilled − phase', 'skilled', 20, { ...ALL, phase: false }),
      cohort('abilities decent', 'decent', 20, ALL),
      cohort('shuriken kiter', 'kiter', 20),
      cohort('berserk-only rusher', 'berserkRusher', 20),
    ];
    for (const r of rows) expect(r.closeHits).toBe(0);
  }, 3_600_000);
});

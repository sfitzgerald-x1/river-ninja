// The Hollow Ronin fairness bench (real player, real kit, base kit only). Always on: a light subset (spam loses; the
// skilled bot wins). MEASURE=1: the full table — spam / decent / skilled / second-hit × alone / with three phantoms,
// 20 seeds each (run once, `--maxWorkers=4`).
import { describe, expect, it } from 'vitest';
import { roninFight, type RoninBot, type RoninFight } from './bots';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
function cohort(kind: RoninBot, seeds: number, phantoms: number) {
  const fights: RoninFight[] = [];
  for (let s = 0; s < seeds; s++) fights.push(roninFight(kind, s, { phantoms }));
  const wins = fights.filter((f) => f.won);
  const row = {
    kind,
    phantoms,
    wins: wins.length,
    seeds,
    medianWinT: median(wins.map((f) => f.t)),
    medianPips: median(fights.map((f) => f.pipsLost)),
    medianWinPips: median(wins.map((f) => f.pipsLost)),
    medianDealt: median(fights.map((f) => 360 - f.hpLeft)),
    evades: median(fights.map((f) => f.evades)),
    closeHits: fights.reduce((a, f) => a + f.closeHits, 0),
  };
  console.log(
    `[ronin] ${kind.padEnd(7)} phantoms ${phantoms}: wins ${row.wins}/${seeds}, median winning time ${row.medianWinT.toFixed(1)} s, median pips lost ${row.medianPips} (winners ${row.medianWinPips}), median evades ${row.evades}, median damage dealt ${row.medianDealt.toFixed(0)}, hit pairs < 0.25 s: ${row.closeHits}`,
  );
  return row;
}

describe('the Hollow Ronin bench (real player + kit, base kit)', () => {
  it('always on: a spam bot loses; the skilled bot wins; no two hits on the player within 0.25 s', () => {
    const spam = cohort('spam', 3, 0);
    expect(spam.wins).toBe(0);
    const skilled = cohort('skilled', 2, 0);
    expect(skilled.wins).toBe(2);
    expect(spam.closeHits + skilled.closeHits).toBe(0);
  }, 300_000);

  it.runIf(MEASURE)('MEASURE: spam / decent / skilled / second × alone / three phantoms (20 seeds)', () => {
    const rows = [];
    for (const phantoms of [0, 3]) for (const kind of ['spam', 'aimed', 'decent', 'skilled', 'second', 'kiter', 'kiterNoDodge', 'percher'] as RoninBot[]) rows.push(cohort(kind, 20, phantoms));
    for (const r of rows) expect(r.closeHits).toBe(0);
  }, 3_600_000);
});

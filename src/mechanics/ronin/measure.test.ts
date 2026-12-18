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

// THE BENCH STANDARD rows (the Mechanics Lead's audit): WITH HIS THREE PHANTOMS, as the real arena has them (world/ascent
// A3: squad 12 "the Ronin's hollow ones", three phantoms in the arena; RONIN_ALONE=1 for the Ronin alone), with and
// without the two abilities a real run has at his fight (Berserk + Fire). Reported; the
// gates are ruled on these numbers (decent 70–85 %, skilled ≥ 90 % in 60–110 s, spam ≤ 1 of 20).
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mergeCounts = (rs: Record<string, number>[]) => {
  const o: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r)) o[k] = (o[k] ?? 0) + v;
  return o;
};
function stdRow(label: string, kind: RoninBot, seeds: number, abilities: boolean) {
  const fights: RoninFight[] = [];
  const phantoms = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.RONIN_ALONE === '1' ? 0 : 3;
  for (let s = 0; s < seeds; s++) fights.push(roninFight(kind, s, { phantoms, abilities, maxTime: 300 }));
  const wins = fights.filter((f) => f.won);
  const r = {
    label,
    wins: wins.length,
    deaths: fights.filter((f) => f.died).length,
    timeouts: fights.filter((f) => !f.won && !f.died).length,
    seeds,
    winT: median(wins.map((f) => f.t)),
    winPips: median(wins.map((f) => f.pipsLost)),
    winPipsMax: wins.length ? Math.max(...wins.map((f) => f.pipsLost)) : NaN,
    evades: median(fights.map((f) => f.evades)),
    dealt: median(fights.map((f) => 360 - f.hpLeft)),
    fire: mergeCounts(fights.map((f) => f.fire)),
    uses: mergeCounts(fights.map((f) => f.uses)),
    disengages: sum(fights.map((f) => f.disengages)),
    punishes: mergeCounts(fights.map((f) => mergeCounts(f.punishStarts.map((q) => ({ [q.src]: 1 }))))),
    closeHits: sum(fights.map((f) => f.closeHits)),
  };
  console.log(
    `[ronin-std] ${label.padEnd(26)} wins ${r.wins}/${seeds} · deaths ${r.deaths} · timeouts ${r.timeouts} · median win ${r.winT.toFixed(1)} s · pips taken (wins, median / max) ${r.winPips} / ${r.winPipsMax} · median evades ${r.evades} · median damage dealt ${r.dealt.toFixed(0)}`,
  );
  console.log(
    `[ronin-std]   uses ${JSON.stringify(r.uses)} · Fire on him ${JSON.stringify(r.fire)} · his resets ${r.disengages} · punishes started ${JSON.stringify(r.punishes)} · hit pairs < 0.25 s ${r.closeHits}`,
  );
  return r;
}
describe('the Hollow Ronin bench — the bench standard (alone; Berserk + Fire as a real run has them)', () => {
  it.runIf(MEASURE && (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.RONIN_STD === '1')('MEASURE RONIN_STD: spam / decent (40) / skilled ± abilities; the percher with Fire', () => {
    const rows = [
      stdRow('spam + Berserk + Fire', 'spam', 20, true),
      stdRow('spam, base kit', 'spam', 20, false),
      stdRow('decent + Berserk + Fire', 'decent', 40, true),
      stdRow('decent, base kit', 'decent', 40, false),
      stdRow('skilled + Berserk + Fire', 'skilled', 20, true),
      stdRow('skilled, base kit', 'skilled', 20, false),
      stdRow('percher with Fire', 'percherFire', 20, true),
    ];
    for (const r of rows) expect(r.closeHits, r.label).toBe(0);
  }, 10_800_000);
});

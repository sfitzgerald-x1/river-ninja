// G2 balance gate for the bandit grunt (real player + kit; bots in ./gruntbots). Always on: a light subset (a deliberate
// player clears a pack of 3; an aimed masher is not free against 5). MEASURE=1 prints the table — the reviewer's three
// bots against 3 and 5 bandits, 15 layouts per cell: wins, clean wins, mean clear time, mean pips lost.
// Targets (lead's ruling): aimed mash vs 5 loses ≥ 2 pips on average or wins < 60 %; vs 3 loses ≥ 1 pip on average;
// deliberate wins ≥ 90 % losing ≤ 1 pip on average at both sizes; a pack of 3 dies to a deliberate player in ≤ 6 s.
import { describe, expect, it, vi } from 'vitest';
import { packFight, type GruntBot, type PackResult } from './gruntbots';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const runs = (k: GruntBot, n: number, layouts: number) => Array.from({ length: layouts }, (_, s) => packFight(k, n, s + 1));
function row(k: GruntBot, n: number, rs: PackResult[]): string {
  const wins = rs.filter((r) => r.won);
  return `${k} vs ${n}: wins ${wins.length}/${rs.length}, clean wins ${wins.filter((r) => r.pipsLost === 0).length}, mean clear ${wins.length ? mean(wins.map((r) => r.t)).toFixed(1) : '–'} s, mean pips lost ${mean(rs.map((r) => r.pipsLost)).toFixed(2)}`;
}

describe('bandit packs vs bots (real player + kit)', () => {
  it('a deliberate player clears a pack of 3 (3 layouts) losing ≤ 1 pip on average', () => {
    const rs = runs('deliberate', 3, 3);
    console.log('[packs] ' + row('deliberate', 3, rs));
    expect(rs.every((r) => r.won)).toBe(true);
    expect(mean(rs.map((r) => r.pipsLost))).toBeLessThanOrEqual(1);
  }, 120000);

  it('an aimed masher is not free against 5 (3 layouts): it loses pips', () => {
    const rs = runs('aimed', 5, 3);
    console.log('[packs] ' + row('aimed', 5, rs));
    expect(mean(rs.map((r) => r.pipsLost))).toBeGreaterThanOrEqual(1);
  }, 120000);

  it.runIf(MEASURE)('MEASURE: the table (15 layouts per cell)', () => {
    for (const k of ['facing', 'aimed', 'deliberate'] as GruntBot[]) for (const n of [3, 5]) console.log('[packs-table] ' + row(k, n, runs(k, n, 15)));
  }, 3_600_000);
});

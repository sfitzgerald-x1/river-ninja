// Heavy samurai fight measurements with the REAL player + kit (bots in ./bots). Always on: what the brief demands of
// the class (spam is defeated, skill wins). MEASURE=1 prints the gate matrix: spam / panic / decent / skilled against
// 1 heavy, 2 heavies, 2 heavies + 2 blades, 3 heavies + 2 blades (20 seeds each).
import { describe, expect, it } from 'vitest';
import { HEAVY } from '../shared/tuning';
import { fight, type BotKind, type FightResult } from './bots';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';

/** Always on: a light subset (load rule); MEASURE=1 runs the full 20 seeds per cell. */
const SEEDS = MEASURE ? 20 : 8;
const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const runs = (k: BotKind, heavies = 1, blades = 0, n: number = SEEDS, phantoms = 0) => Array.from({ length: n }, (_, s) => fight(k, s + 1, { heavies, blades, phantoms, maxTime: 90 }));
function summary(name: string, rs: FightResult[]): string {
  const wins = rs.filter((r) => r.won);
  return `${name}: wins ${wins.length}/${rs.length}, died ${rs.filter((r) => r.died).length}, median win ${wins.length ? med(wins.map((r) => r.t)).toFixed(1) : '–'} s, median pips lost ${med(rs.map((r) => r.pipsLost))}, median poise breaks ${med(rs.map((r) => r.staggers))}`;
}

describe(`heavy vs bots (real player + kit, ${SEEDS} seeded starts, HEAVY.hp ${HEAVY.hp})`, () => {
  it('SPAM IS DEFEATED: attacking every 7 frames and never dodging, the spammer dies against one heavy in ≥ 80 % of starts and never kills it inside 20 s', () => {
    const rs = runs('spam');
    console.log('[heavy] ' + summary('spam vs 1 heavy', rs));
    expect(rs.filter((r) => r.died).length).toBeGreaterThanOrEqual(0.8 * SEEDS);
    for (const r of rs) if (r.won) expect(r.t).toBeGreaterThanOrEqual(20);
  }, 240000);

  it('SPAM IS DEFEATED by a heavy + 2 blades in every start', () => {
    const rs = runs('spam', 1, 2, 8);
    console.log('[heavy] ' + summary('spam vs heavy + 2 blades', rs));
    expect(rs.every((r) => r.died)).toBe(true);
  }, 240000);

  it('SKILL WINS: the skilled bot beats one heavy every time losing ≤ 1 pip (median), in 12–25 s; a decent bot wins ≥ 60 %', () => {
    const sk = runs('skilled');
    const de = runs('decent');
    console.log('[heavy] ' + summary('skilled vs 1 heavy', sk));
    console.log('[heavy] ' + summary('decent vs 1 heavy', de));
    expect(sk.every((r) => r.won)).toBe(true);
    expect(med(sk.map((r) => r.pipsLost))).toBeLessThanOrEqual(1);
    const t = med(sk.map((r) => r.t));
    expect(t).toBeGreaterThanOrEqual(12);
    expect(t).toBeLessThanOrEqual(25);
    expect(de.filter((r) => r.won).length).toBeGreaterThanOrEqual(0.6 * SEEDS);
  }, 240000);

  it.runIf(MEASURE)('MEASURE: the gate matrix', () => {
    // the rows that matter for the journey: '1 heavy' (the toll-road keeper) and '1 heavy + 1 blade + 1 phantom' (leg
    // 4's climb landing); the larger groups are bench-only compositions
    const groups: [string, number, number, number][] = [
      ['1 heavy', 1, 0, 0],
      ['1 heavy + 1 blade + 1 phantom', 1, 1, 1],
      ['2 heavies', 2, 0, 0],
      ['2 heavies + 2 blades', 2, 2, 0],
      ['3 heavies + 2 blades', 3, 2, 0],
    ];
    for (const k of ['spam', 'panic', 'decent', 'skilled'] as BotKind[]) for (const [name, h, b, f] of groups) console.log(`[heavy-matrix] ${k} vs ${name}: ` + summary('', runs(k, h, b, SEEDS, f)).slice(2));
  }, 3_600_000);
});

// Bandit King fight measurements with the REAL player + kit (bots in ./bots). Always on: a small subset of what the
// brief demands (spam loses, skill wins, the encounter's squad spacing holds). MEASURE=1 runs the boss-one DESIGN rows
// (GATE below), one at a time with MEASURE_ROW. The reading bots (skilled, decent, camper) press the sword in the
// kit's rhythm; the spammer mashes. Run it with --maxWorkers=1.
import { describe, expect, it, vi } from 'vitest';
import { BANDIT_KING } from '../shared/tuning';
import { distXZ } from '../../core/math';
import { fight, type BotKind, type FightResult } from './bots';
import { isKing, type BanditKing } from './king';
import { CONTACT_STATS } from './common';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
/** The arena: the ascent's camp (the level's first arena: 3.5 m palisade W / S, the river bank E, open ground N, a
 *  3.5 m deck; three henchmen sitting at the fire) — CAMP=toll for the POC's toll camp. */
const ARENA: 'toll' | 'ascent' = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CAMP === 'toll' ? 'toll' : 'ascent';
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
 * The boss-one DESIGN gates on the honest bench (bench standard, plan §11.17; Mechanics Lead rulings after K9), each a
 * ROW that runs on its own under the load rule (MEASURE=1 MEASURE_ROW=decent|skilled|spam|camper|panic; all when unset):
 *   decent  — 40 seeds: 28–34 wins, ≤ 12 deaths, median win ≤ 115 s. Both bounds record accepted runs: the median names
 *             the K9 run on pick a7b6e26 (34 wins, 6 deaths, 112.8 s, ruled noise against 110); the death bound names
 *             the K9.2 run on the corrected bench (28 wins, 11 deaths, 103.5 s), accepted by the Mechanics Lead as THE
 *             BASELINE ON THE HONEST BENCH (the design cap is 8; re-judged with K-FINISH's heals, the chop's ring the
 *             first lever);
 *   skilled — 20 seeds: ≥ 18 wins, median win 60–110 s, median pips lost (wins) ≤ 2;
 *   spam    — with henchmen, 20 seeds: ≤ 1 win;
 *   camper  — the platform camper, 20 seeds: no clean win;
 *   panic   — 40 seeds: ≤ 2 wins (kept from K7);
 * every row: 0 spacing violations. Fights cap at 180 s (the bench standard): a timeout is neither a win nor a death.
 */
const GATE = {
  decent: { seeds: 40, wins: [28, 34], deathsMax: 12, medianWinMax: 115 },
  skilled: { seeds: 20, winsMin: 18, medianWin: [60, 110], medianPipsMax: 2 },
  spam: { seeds: 20, winsMax: 1 },
  camper: { seeds: 20, cleanWinsMax: 0 },
  panic: { seeds: 40, winsMax: 2 },
} as const;
const ROW = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE_ROW;
const row = (name: keyof typeof GATE) => MEASURE && (!ROW || ROW === name);
const cohort = (k: BotKind, n: number) => Array.from({ length: n }, (_, s) => fight(k, s + 1, { camp: ARENA, maxTime: 180 }));

describe(`Bandit King vs bots (real player + kit, ${ARENA} camp; HP ${BANDIT_KING.hp}, reach ${BANDIT_KING.flurry.range} m, flurry gap ${BANDIT_KING.flurry.gap} s, enrage tells × ${BANDIT_KING.enrageTellMul})`, () => {
  it('SPAM LOSES: attacking every 7 frames and never dodging, the spammer dies (always on: BOTH camps, 3 seeds each, henchmen)', () => {
    for (const camp of ['ascent', 'toll'] as const) {
      const rs = Array.from({ length: 3 }, (_, s) => fight('spam', s + 1, { camp }));
      console.log(`[king-bots] ${camp}: ` + summary('spam', rs));
      expectSpacing(rs);
      expect(rs.filter((r) => r.died).length).toBe(3);
    }
  }, 3_600_000);

  it('SKILL WINS: the skilled bot beats the King; the whole encounter keeps the squad spacing (always on: 3 seeds)', () => {
    const rs = Array.from({ length: 3 }, (_, s) => fight('skilled', s + 1, { camp: ARENA }));
    console.log('[king-bots] ' + summary('skilled', rs));
    expect(rs.filter((r) => r.won).length).toBeGreaterThanOrEqual(2);
    expectSpacing(rs);
  }, 3_600_000);

  it.runIf(row('decent'))(`MEASURE row decent (${GATE.decent.seeds} seeds): ${GATE.decent.wins[0]}–${GATE.decent.wins[1]} wins, ≤ ${GATE.decent.deathsMax} deaths, median win ≤ ${GATE.decent.medianWinMax} s`, () => {
    const rs = cohort('decent', GATE.decent.seeds);
    console.log('[king-bots] ' + summary('decent', rs));
    const wins = rs.filter((r) => r.won);
    expect(wins.length).toBeGreaterThanOrEqual(GATE.decent.wins[0]);
    expect(wins.length).toBeLessThanOrEqual(GATE.decent.wins[1]);
    expect(rs.filter((r) => r.died).length).toBeLessThanOrEqual(GATE.decent.deathsMax);
    expect(med(wins.map((r) => r.t))).toBeLessThanOrEqual(GATE.decent.medianWinMax);
    expectSpacing(rs);
  }, 14_400_000);

  it.runIf(row('skilled'))(`MEASURE row skilled (${GATE.skilled.seeds} seeds): ≥ ${GATE.skilled.winsMin} wins, median win ${GATE.skilled.medianWin[0]}–${GATE.skilled.medianWin[1]} s, ≤ ${GATE.skilled.medianPipsMax} pips`, () => {
    const rs = cohort('skilled', GATE.skilled.seeds);
    console.log('[king-bots] ' + summary('skilled', rs));
    const wins = rs.filter((r) => r.won);
    expect(wins.length).toBeGreaterThanOrEqual(GATE.skilled.winsMin);
    const t = med(wins.map((r) => r.t));
    expect(t).toBeGreaterThanOrEqual(GATE.skilled.medianWin[0]);
    expect(t).toBeLessThanOrEqual(GATE.skilled.medianWin[1]);
    expect(med(wins.map((r) => r.pipsLost))).toBeLessThanOrEqual(GATE.skilled.medianPipsMax);
    expectSpacing(rs);
  }, 7_200_000);

  it.runIf(row('spam'))(`MEASURE row spam with henchmen (${GATE.spam.seeds} seeds): ≤ ${GATE.spam.winsMax} win`, () => {
    const rs = cohort('spam', GATE.spam.seeds);
    console.log('[king-bots] ' + summary('spam', rs));
    expect(rs.filter((r) => r.won).length).toBeLessThanOrEqual(GATE.spam.winsMax);
    expectSpacing(rs);
  }, 3_600_000);

  it.runIf(row('camper'))(`MEASURE row camper (${GATE.camper.seeds} seeds): never a clean win`, () => {
    const rs = cohort('camper', GATE.camper.seeds);
    console.log('[king-bots] ' + summary('camper (watch platform)', rs));
    expect(rs.filter((r) => r.won && r.pipsLost === 0).length).toBeLessThanOrEqual(GATE.camper.cleanWinsMax);
    expectSpacing(rs);
  }, 7_200_000);

  it.runIf(row('panic'))(`MEASURE row panic (${GATE.panic.seeds} seeds): ≤ ${GATE.panic.winsMax} wins`, () => {
    const rs = cohort('panic', GATE.panic.seeds);
    console.log('[king-bots] ' + summary('panic', rs));
    console.log(`[king-bots] contact gate (all fights in this file's worker): ${CONTACT_STATS.withheld} of ${CONTACT_STATS.strikes} player contacts withheld (${((100 * CONTACT_STATS.withheld) / Math.max(1, CONTACT_STATS.strikes)).toFixed(2)} %)`);
    expect(rs.filter((r) => r.won).length).toBeLessThanOrEqual(GATE.panic.winsMax);
    expectSpacing(rs);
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

/**
 * ARENA 1 — THE OPEN CAMP bench rows (tables only: no gate yet; MEASURE=1 MEASURE_ROW=arena1, A1_PART=camp|open to run
 * half): the in-camp rows OLD (KING_TEST.legacyCamp: the leash and its reset, the courtyard-bound King) against NEW on
 * the same seeds, and the open camp's own rows — the RUNNER (sprints out and keeps running 40 s, then stops), the KITER
 * (opens 30 m, turns, throws three shurikens, repeats), the PERCHER (on a 4.5 m pillar outside the camp he cannot reach,
 * throwing) and the GATE-AND-ROAD decent player (fights out on the open ground north of the camp).
 */
describe('ARENA 1 (open camp) bench rows', () => {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  const A1 = MEASURE && ROW === 'arena1';
  const part = env.A1_PART;
  const line = (name: string, rs: FightResult[]) => {
    const wins = rs.filter((r) => r.won);
    const pipsBy: Record<string, number> = {};
    for (const r of rs) for (const [k, v] of Object.entries(r.pipsBy)) pipsBy[k] = (pipsBy[k] ?? 0) + v;
    return `${summary(name, rs)}; timeouts ${rs.filter((r) => !r.won && !r.died).length}; median damage to him ${med(rs.map((r) => r.kingDamage ?? 0)).toFixed(0)}; damage while unreachable ${rs.reduce((s, r) => s + (r.dmgWhileUnreachable ?? 0), 0).toFixed(0)}; median s unreachable ${med(rs.map((r) => r.unreachableSeconds ?? 0)).toFixed(1)}; median win pips ${wins.length ? med(wins.map((r) => r.pipsLost)) : '–'}; pips by source ${JSON.stringify(pipsBy)}`;
  };
  it.runIf(A1 && part !== 'open')('in-camp rows, OLD (legacy camp) / NEW (open camp), same seeds', () => {
    for (const [k, n] of [
      ['spam', 20],
      ['decent', 40],
      ['skilled', 20],
      ['camper', 20],
    ] as [BotKind, number][])
      for (const legacy of [true, false]) {
        const rs = Array.from({ length: n }, (_, s) => fight(k, s + 1, { camp: 'ascent', maxTime: 180, legacy }));
        console.log(`[arena1] ${legacy ? 'OLD' : 'NEW'} ` + line(k, rs));
      }
  }, 14_400_000);
  it.runIf(A1 && part !== 'camp')('open-camp rows: runner, kiter, percher, gate-and-road decent', () => {
    const runner = Array.from({ length: 20 }, (_, s) => fight('runner', s + 1, { camp: 'ascent', maxTime: 75 }));
    const caught = runner.map((r) => r.catchTime).filter((t): t is number => t !== null && t !== undefined);
    console.log(`[arena1] ` + line('runner', runner) + `; caught after stopping ${caught.length}/${runner.filter((r) => !r.died).length} (median ${caught.length ? med(caught).toFixed(2) : '–'} s, max ${caught.length ? Math.max(...caught).toFixed(2) : '–'} s)`);
    console.log(`[arena1] ` + line('kiter', Array.from({ length: 20 }, (_, s) => fight('kiter', s + 1, { camp: 'ascent', maxTime: 180 }))));
    console.log(`[arena1] ` + line('percher', Array.from({ length: 20 }, (_, s) => fight('percher', s + 1, { camp: 'ascent', maxTime: 90 }))));
    console.log(`[arena1] ` + line('gateroad', Array.from({ length: 40 }, (_, s) => fight('gateroad', s + 1, { camp: 'ascent', maxTime: 180 }))));
  }, 14_400_000);
  // the KITER with no clock (the lead's ruling: a 180 s row that times out does not settle him): capped at 600 s
  it.runIf(MEASURE && ROW === 'arena1' && part === 'kiter')('the kiter with no clock (600 s cap)', () => {
    // and the damage he takes WHILE PURSUING (the player outside his camp target and beyond pursuit.runBeyond)
    const pursuedDmg: number[] = [];
    const rs = Array.from({ length: 20 }, (_, s) => {
      let dmg = 0;
      let last = -1;
      const r = fight('kiter', s + 1, {
        camp: 'ascent',
        maxTime: 600,
        onStep: (w) => {
          const k = w.sim.actors.find(isKing) as BanditKing | undefined;
          if (!k) return;
          const hp = k.hp();
          const zone = k.pursuing() && !(k as unknown as { campTarget: boolean }).campTarget && distXZ(k.pos, w.player.pos) > BANDIT_KING.pursuit.runBeyond;
          if (last >= 0 && hp < last && zone) dmg += last - hp;
          last = hp;
        },
      });
      pursuedDmg.push(dmg);
      return r;
    });
    const kb: Record<string, number> = {};
    for (const r of rs) if (r.deathBy) kb[r.deathBy.src] = (kb[r.deathBy.src] ?? 0) + 1;
    console.log(`[arena1] ` + line('kiter-600', rs) + `; median pips lost (all) ${med(rs.map((r) => r.pipsLost))}; damage to him while pursuing: total ${pursuedDmg.reduce((a, b) => a + b, 0).toFixed(0)}, worst fight ${Math.max(...pursuedDmg).toFixed(0)}; killing blows ${JSON.stringify(kb)}`);
  }, 14_400_000);
});

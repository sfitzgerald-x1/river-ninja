// PHASE SPAM vs INVINCIBILITY (user: "We should make sure that constant phazing doesnt make you invincible, if so, we
// need to add some limit to it"). Three Phase policies against the squads, heavies and archers, beside the existing
// rows on the same seeds; every hit that reaches the player is classified (refused by a step's i-frames, by a roll's,
// by the hurt grace, or taken) and the protected uptime is counted per tick. MEASURE=1 only.
import { PHZ_VARIANT } from './phzsetup';
import { describe, expect, it } from 'vitest';
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
import type { AbilityId } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { createArcher } from '../archer';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { decentBot, fight, hintFor, mash4Bot, runGauntlet, skilledBot, type Bot, type BotMaker, type EnemyMaker, type FightResult } from './bench';
import { constantPhaserBot, instrumentPlayer, phaseMasherBot, phaseOnTellBot, rollSpamBot, zeroTally, type PhaseTally } from './phasebench';

const MEASURE = env.MEASURE === '1';
const SEEDS = Number(env.PHZ_SEEDS ?? 20);

// ------------------------------------------------------------------------------------ instrumentation
let T: PhaseTally = zeroTally();
const reset = () => void (T = zeroTally());
const player = (o: PlayerOptions) => instrumentPlayer(createPlayer(o), () => T);
type Tally = PhaseTally;

const CHAIN = Number(env.PHZ_CHAIN ?? 0);
const REFILL = Number(env.PHZ_REFILL ?? 1.5);
const counting = (make: BotMaker): BotMaker => (rng) => {
  const b0: Bot = make(rng);
  let tokens = CHAIN;
  let lastT = 0;
  const b: Bot = CHAIN > 0 ? (s) => {
    tokens = Math.min(CHAIN, tokens + (s.t - lastT) / REFILL);
    lastT = s.t;
    const i = b0(s);
    const pr = i.pressed as Record<string, boolean>;
    if (pr.ability3) {
      if (tokens >= 1) tokens -= 1;
      else pr.ability3 = false;
    }
    return i;
  } : b0;
  return (s) => {
    for (const e of s.events) {
      if (e.type === 'enemyTelegraph') T.tells++;
      if (e.type === 'abilityUsed' && (e.p as { id?: string; to?: unknown }).id === 'phase' && (e.p as { to?: unknown }).to) T.steps++;
    }
    return b(s);
  };
};

// ------------------------------------------------------------------------------------ rows
interface Agg {
  wins: number;
  runs: number;
  clears: number[];
  pips: number;
  minutes: number;
  t: Tally;
}
const fresh = (): Agg => ({ wins: 0, runs: 0, clears: [], pips: 0, minutes: 0, t: zeroTally() });
const add = (a: Agg, r: FightResult) => {
  a.runs++;
  if (r.won) {
    a.wins++;
    a.clears.push(r.clear);
  }
  a.pips += r.pipsLost;
  a.minutes += (T.ticks * FIXED_DT) / 60;
  for (const k of ['arrived', 'stepIframe', 'dodgeIframe', 'grace', 'taken', 'ticks', 'stepTicks', 'dodgeTicks', 'vanishTicks', 'steps', 'tells'] as const) a.t[k] += T[k];
  a.t.deathBy.push(...T.deathBy);
};
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);
const pct = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(1) + ' %' : '—');
const line = (name: string, a: Agg) => {
  const deaths: Record<string, number> = {};
  for (const k of a.t.deathBy) deaths[k] = (deaths[k] ?? 0) + 1;
  return `${name.padEnd(30)} ${String(a.wins).padStart(2)}/${a.runs}  clear ${median(a.clears).toFixed(2).padStart(6)} s  pips/min ${(a.pips / Math.max(1e-9, a.minutes)).toFixed(2).padStart(5)}  hits arrived ${String(a.t.arrived).padStart(4)} (tells ${a.t.tells}): step-iframe ${pct(a.t.stepIframe, a.t.arrived)}, roll ${pct(a.t.dodgeIframe, a.t.arrived)}, grace ${pct(a.t.grace, a.t.arrived)}, taken ${pct(a.t.taken, a.t.arrived)}  uptime step ${pct(a.t.stepTicks, a.t.ticks)} roll ${pct(a.t.dodgeTicks, a.t.ticks)} vanish ${pct(a.t.vanishTicks, a.t.ticks)}  steps/min ${(a.t.steps / Math.max(1e-9, a.minutes)).toFixed(1)}  deaths ${JSON.stringify(deaths)}`;
};

const BOTS: [string, BotMaker, number][] = [
  ['average (decent)', decentBot(hintFor()), 40],
  ['skilled', skilledBot(hintFor()), 40],
  ['masher (mash4)', mash4Bot, 20],
  ['roll spammer', rollSpamBot, 20],
  ['(A) PHASE ON TELL', phaseOnTellBot, 40],
  ['(B) CONSTANT PHASER', constantPhaserBot, 20],
  ['(C) PHASE MASHER', phaseMasherBot, 20],
];
const ABIL: readonly AbilityId[] = ['phase'];

function rows(title: string, one: (bot: BotMaker, seed: number) => FightResult, only?: string[]): string[] {
  const out = [`── ${title}`];
  for (const [name, bot, n] of BOTS) {
    if (only && !only.some((o) => name.includes(o))) continue;
    const a = fresh();
    for (let k = 0; k < Math.min(n, SEEDS === 20 ? n : SEEDS); k++) {
      reset();
      add(a, one(counting(bot), 1001 + k));
    }
    out.push(line(name, a));
  }
  return out;
}

describe.skipIf(!MEASURE)('PHASE SPAM vs INVINCIBILITY', () => {
  const only = env.PHZ_ONLY ? env.PHZ_ONLY.split(',') : undefined;
  const set = env.PHZ_SET ?? 'squad,heavy,heavy2,archer';
  it('rows', { timeout: 3_600_000 }, () => {
    const lines: string[] = [];
    const base = { player, abilities: ABIL, ground: 'flat' as const, vary: true, maxTime: 120 };
    if (set.includes('squad'))
      lines.push(
        ...rows('SQUAD GAUNTLET (three 4-blade squads, carry-over)', (bot, seed) => {
          // one gauntlet run = one result (runGauntlet with runs 1, seed0 = seed)
          const g = runGauntlet({ player, enemy: createNinja, bot, abilities: ABIL, waves: 3, size: 4, runs: 1, seed0: seed });
          return g.results[0];
        }, only),
      );
    if (set.includes('heavy,') || set.endsWith('heavy')) lines.push(...rows('A LONE HEAVY', (bot, seed) => fight({ ...base, enemy: createHeavy as EnemyMaker, bot, size: 1, radius: 6, seed }), only));
    if (set.includes('heavy2')) lines.push(...rows('TWO HEAVIES', (bot, seed) => fight({ ...base, enemy: createHeavy as EnemyMaker, bot, size: 2, radius: 6, seed }), only));
    if (set.includes('archer')) lines.push(...rows('THREE ARCHERS (flat ground, a 14 m ring)', (bot, seed) => fight({ ...base, enemy: createArcher as EnemyMaker, bot, size: 3, radius: 14, seed }), only));
    console.log('\n' + PHZ_VARIANT + (CHAIN ? ` chain ${CHAIN} refill ${REFILL}` : '') + '\n' + lines.join('\n'));
  });
});


describe('PHASE: constant phasing is not invincibility (pinned)', () => {
  it('the constant phaser against a lone heavy, 5 seeds: it wins none, its step i-frame uptime ≤ 20 %', { timeout: 300_000 }, () => {
    let wins = 0;
    let ticks = 0;
    let stepTicks = 0;
    for (let k = 0; k < 5; k++) {
      reset();
      const r = fight({ player, abilities: ABIL, ground: 'flat', vary: true, maxTime: 120, enemy: createHeavy as EnemyMaker, bot: counting(constantPhaserBot), size: 1, radius: 6, seed: 1001 + k });
      if (r.won) wins++;
      ticks += T.ticks;
      stepTicks += T.stepTicks;
    }
    expect(wins).toBe(0);
    expect(ticks).toBeGreaterThan(0);
    expect(stepTicks / ticks).toBeLessThanOrEqual(0.2);
  });
});

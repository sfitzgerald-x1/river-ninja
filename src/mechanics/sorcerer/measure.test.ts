// The sorcerer's measured fights (real player, real combat kit, the shared bench). A small subset always runs; MEASURE=1
// prints the full tables the Mechanics Lead's targets are read from. Run it alone, with --maxWorkers=1. Shurikens only: no
// ability is unlocked (before the Empress the player has no fire).
//   alone, a decent player: dead within 20 s, ≤ 1 heart at the median · never throwing: ≥ 3 hearts in 30 s
//   with two reds or two bandits: 0 deaths in 60 at full hearts, ≤ 1 in 50 two hearts down, ≤ 3 hearts at the median
import { describe, expect, it, vi } from 'vitest';
import { createBandit } from '../bandit';
import { fight, type EnemyMaker, type FightResult } from '../combat/bench';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { COMBAT, PLAYER } from '../shared/tuning';
import { ignoringBot, sorcererBot, type SorcererBotOptions, type Tier } from './bots';
import { createSorcerer, type SorcererActor } from './index';

vi.setConfig({ testTimeout: 3_600_000 });
const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)] : NaN);
const FULL: number = PLAYER.maxHp;

type Mates = 'none' | 'reds' | 'bandits';
interface Row {
  rs: FightResult[];
  him: SorcererActor[];
  hand: NonNullable<SorcererBotOptions['hand']>;
}
function cohort(tier: Tier | 'stand' | 'walk', mates: Mates, n: number, o: { first?: SorcererBotOptions['first']; every?: number; hearts?: number; maxTime?: number } = {}): Row {
  const him: SorcererActor[] = [];
  const hand = { total: 0, empty: 0, longest: 0 };
  const mate: EnemyMaker = mates === 'bandits' ? createBandit : createNinja;
  const bot = tier === 'stand' || tier === 'walk' ? ignoringBot(tier === 'walk') : sorcererBot(tier, { first: o.first ?? 'him', every: o.every, hand });
  const rs = Array.from({ length: n }, (_, k) =>
    fight({
      player: createPlayer,
      enemy: mate,
      enemyAt: (i) => (i > 0 ? mate : (s, l, d) => {
        const a = createSorcerer(s, l, d) as SorcererActor;
        him.push(a);
        return a;
      }),
      bot,
      size: mates === 'none' ? 1 : 3,
      ground: 'flat',
      approach: mates === 'none' ? 0 : 12,
      radius: mates === 'none' ? 14 : 3,
      vary: true,
      seed: 1001 + k,
      maxTime: o.maxTime ?? 60,
      ...(o.hearts !== undefined && o.hearts < FULL ? { startHp: o.hearts } : {}),
    }),
  );
  return { rs, him, hand };
}
/** (a fight begun with hearts missing counts them as lost: taken off again here) */
const lost = (r: FightResult, hearts = FULL) => r.pipsLost - (FULL - hearts);
const casts = (s: SorcererActor) => s.stats.casts.fan + s.stats.casts.ring;
function print(name: string, { rs, him, hand }: Row, hearts = FULL): void {
  const wins = rs.filter((r) => r.won);
  const dead = him.filter((s) => s.isDead());
  const L = rs.map((r) => lost(r, hearts));
  console.log(
    `[sorcerer] ${name}: ${rs.length} fights, cleared ${wins.length}, player deaths ${rs.filter((r) => r.died).length}, median clear ${med(wins.map((r) => r.clear)).toFixed(1)} s, hearts lost median ${med(L)} mean ${(L.reduce((a, x) => a + x, 0) / rs.length).toFixed(2)} max ${Math.max(...L)}` +
      ` | he: killed in ${dead.length}, lived median ${med(dead.map((s) => s.stats.diedAt - s.stats.alertAt)).toFixed(1)} s, casts median ${med(him.map(casts))}, broken ${(him.reduce((a, s) => a + s.stats.broken, 0) / rs.length).toFixed(1)} a fight, dead before any cast ${Math.round((100 * dead.filter((s) => casts(s) === 0).length) / rs.length)} %` +
      (hand.total ? ` | hand empty ${((100 * hand.empty) / hand.total).toFixed(0)} % of the time, longest ${hand.longest.toFixed(1)} s` : ''),
  );
}

describe('the sorcerer, measured', () => {
  it('a decent player alone kills him with shurikens; one who never throws loses hearts (always on: a few fights)', () => {
    const a = cohort('decent', 'none', 4);
    print('alone, decent', a);
    expect(a.rs.every((r) => r.won)).toBe(true);
    const b = cohort('stand', 'none', 2, { maxTime: 30 });
    print('ignored 30 s, standing', b);
    expect(Math.min(...b.rs.map((r) => r.pipsLost))).toBeGreaterThanOrEqual(2);
  });

  it.runIf(MEASURE)('alone', () => {
    for (const tier of ['decent', 'skilled'] as const) print(`alone, ${tier}`, cohort(tier, 'none', 60));
    print('alone, decent, one shuriken per refill (2.5 s)', cohort('decent', 'none', 40, { every: COMBAT.shurikenRegen }));
    print('alone, decent, dodging but never throwing, 30 s', cohort('decent', 'none', 40, { first: 'never', maxTime: 30 }));
    for (const how of ['stand', 'walk'] as const) print(`alone, ignored 30 s (${how})`, cohort(how, 'none', 20, { maxTime: 30 }));
  });

  for (const mates of ['reds', 'bandits'] as const)
    it.runIf(MEASURE)(`with two ${mates}`, () => {
      for (const first of ['him', 'reds'] as const) {
        const who = first === 'him' ? 'him first' : 'the men on the ground first';
        print(`two ${mates}, decent, ${who}, full hearts`, cohort('decent', mates, 60, { first }));
        print(`two ${mates}, decent, ${who}, two hearts down`, cohort('decent', mates, 50, { first, hearts: FULL - 2 }), FULL - 2);
      }
      print(`two ${mates}, skilled, him first, full hearts`, cohort('skilled', mates, 20));
    });
  // (the same two men without him: what he adds)
  it.runIf(MEASURE)('the same camps without him', () => {
    for (const [name, make] of [['reds', createNinja], ['bandits', createBandit]] as const) {
      const rs = Array.from({ length: 60 }, (_, k) => fight({ player: createPlayer, enemy: make, bot: sorcererBot('decent', { first: 'reds' }), size: 2, ground: 'flat', approach: 12, radius: 3, vary: true, seed: 1001 + k }));
      const L = rs.map((r) => r.pipsLost);
      console.log(`[sorcerer] two ${name} alone, decent: ${rs.length} fights, player deaths ${rs.filter((r) => r.died).length}, hearts lost median ${med(L)} mean ${(L.reduce((a, x) => a + x, 0) / rs.length).toFixed(2)}`);
    }
  });
});

// The sorcerer's measured fights (real player, real combat kit, the shared bench). A small subset always runs; MEASURE=1
// prints the full tables the Mechanics Lead's targets are read from. Run it alone, with --maxWorkers=1. Shurikens only: no
// ability is unlocked (before the Empress the player has no fire).
// THE BAR (the Lead, fixed before the runs; a decent player): alone: 0 deaths in 60 at 5 hearts and at 3, ≤ 1 heart at the
//   median, ≥ 2 casts at the median, 10–20 s, dead before any cast in ≤ 1 of 5 · never throwing and keeping one direction:
//   ≥ 3 hearts in 30 s; turning in answer to each fan: ≤ 1 · with two reds / two bandits, either order: 0 deaths in 60 at 5,
//   ≤ 1 in 50 at 3 (on 80), ≤ 3 hearts at the median, more than the pair alone costs · an empty hand never > 4 s
import { describe, expect, it, vi } from 'vitest';
import { createBandit } from '../bandit';
import { fight, type EnemyMaker, type FightResult } from '../combat/bench';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { PLAYER } from '../shared/tuning';
import { ignoringBot, sorcererBot, type SorcererBotOptions, type Tier } from './bots';
import { createSorcerer, SORCERER, type SorcererActor } from './index';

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
function cohort(tier: Tier | 'stand' | 'walk', mates: Mates, n: number, o: { first?: SorcererBotOptions['first']; every?: number; wait?: boolean; circle?: SorcererBotOptions['circle']; hearts?: number; maxTime?: number } = {}): Row {
  const him: SorcererActor[] = [];
  const hand = { total: 0, empty: 0, longest: 0 };
  const mate: EnemyMaker = mates === 'bandits' ? createBandit : createNinja;
  const bot = tier === 'stand' || tier === 'walk' ? ignoringBot(tier === 'walk') : sorcererBot(tier, { first: o.first ?? 'him', every: o.every, wait: o.wait, circle: o.circle, hand });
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

  const flag = SORCERER as { sidestep: boolean };
  for (const sidestep of [false, true])
    it.runIf(MEASURE)(sidestep ? 'VARIANT B: the fan leads, and he sidesteps throws outside his charge' : 'VARIANT A: the fan leads', () => {
      flag.sidestep = sidestep;
      try {
        const V = sidestep ? 'B' : 'A';
        const plays: [string, { wait?: boolean }][] = sidestep ? [['throws at will', {}], ['waits for the charge', { wait: true }]] : [['throws at will', {}]];
        for (const [how, o] of plays) {
          print(`${V} alone, decent, ${how}, 5 hearts`, cohort('decent', 'none', 60, o));
          print(`${V} alone, decent, ${how}, 3 hearts`, cohort('decent', 'none', 60, { ...o, hearts: 3 }), 3);
          print(`${V} alone, skilled, ${how}`, cohort('skilled', 'none', 40, o));
          for (const mates of ['reds', 'bandits'] as const)
            for (const first of ['him', 'reds'] as const) {
              const who = `${first === 'him' ? 'him' : 'the pair'} first, ${how}`;
              print(`${V} two ${mates}, decent, ${who}, 5 hearts`, cohort('decent', mates, 60, { ...o, first }));
              print(`${V} two ${mates}, decent, ${who}, 3 hearts`, cohort('decent', mates, 80, { ...o, first, hearts: 3 }), 3);
            }
        }
        if (sidestep) return;
        for (const circle of ['steady', 'turns'] as const) print(`never throws, circles 30 s (${circle})`, cohort('decent', 'none', 40, { first: 'never', circle, maxTime: 30 }));
        print('never throws, rolls from each fan, 30 s', cohort('decent', 'none', 40, { first: 'never', maxTime: 30 }));
      } finally {
        flag.sidestep = false;
      }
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

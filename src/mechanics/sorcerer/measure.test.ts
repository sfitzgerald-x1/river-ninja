// The sorcerer's measured fights (real player, real combat kit, the shared bench). A small subset always runs; MEASURE=1
// prints the full tables the Mechanics Lead's targets are read from. Run it alone, with --maxWorkers=1. Shurikens only: no
// ability is unlocked (before the Empress the player has no fire).
// THE BAR (the Lead, fixed before the runs; a decent player): alone: 0 deaths in 60 at 5 hearts and at 3, ≤ 1 heart at the
//   median, ≥ 2 casts at the median, 10–20 s, dead before any cast in ≤ 1 of 5 · never throwing and keeping one direction:
//   ≥ 3 hearts in 30 s; turning in answer to each fan: ≤ 1 · with two reds / two bandits, either order: 0 deaths in 60 at 5,
//   ≤ 1 in 50 at 3 (on 80), ≤ 3 hearts at the median, more than the pair alone costs · an empty hand never > 4 s
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { createBandit } from '../bandit';
import { fight, type BotMaker, type EnemyMaker, type FightResult } from '../combat/bench';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { COMBAT } from '../shared/tuning';
import { ignoringBot, sorcererBot, type SorcererBotOptions, type Tier } from './bots';
import { createSorcerer, SORCERER, type SorcererActor } from './index';

vi.setConfig({ testTimeout: 3_600_000 });
const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)] : NaN);

type Mates = 'none' | 'reds' | 'bandits';
/** How a fight with him alone begins. noticed: he is roused as it starts, 14 m off, and the player acts at once · unseen: he is
 *  calm, the player comes from 24 m · walks / sneaks: calm, the player comes openly, or sneaking to 16 m, from 30 m · seen16: roused at 16 m · ready: at 15 m, and he has had the second he needs to rise */
type Start = 'noticed' | 'unseen24' | 'seen16' | 'ready15' | 'walks' | 'sneaks';
const STARTS: Record<Start, { radius: number; unaware?: boolean; idle?: number }> = { noticed: { radius: 14 }, unseen24: { radius: 24, unaware: true }, seen16: { radius: 16 }, ready15: { radius: 15, idle: 1 }, walks: { radius: 30, unaware: true }, sneaks: { radius: 30, unaware: true } };
/** Who hits the player, and how often the men on the ground strike, summed over a cohort. */
interface Tally { his: number; theirs: number; tells: number; time: number; onMates: number }
const HIM = 960; // (the bench's first id)
interface Row {
  rs: FightResult[];
  him: SorcererActor[];
  hand: NonNullable<SorcererBotOptions['hand']>;
}
function cohort(tier: Tier | 'stand' | 'walk', mates: Mates, n: number, o: { first?: SorcererBotOptions['first']; every?: number; wide?: number; circle?: SorcererBotOptions['circle']; react?: number; hearts?: number; maxTime?: number; start?: Start; standOff?: number; sword?: SorcererBotOptions['sword']; hold?: number; cast?: 'mute' | 'unbooked'; tally?: Tally } = {}): Row {
  const him: SorcererActor[] = [];
  const hand = { total: 0, empty: 0, longest: 0 };
  const mate: EnemyMaker = mates === 'bandits' ? createBandit : createNinja;
  const play = tier === 'stand' || tier === 'walk' ? ignoringBot(tier === 'walk') : sorcererBot(tier, { first: o.first ?? 'him', every: o.every, wide: o.wide, circle: o.circle, react: o.react, sneak: o.start === 'sneaks', standOff: o.standOff, sword: o.sword, hand });
  // (the player waits for the start's `idle`; what he sees is counted)
  const idle = STARTS[o.start ?? 'noticed'].idle ?? 0;
  const bot: BotMaker = (rng) => {
    const b = play(rng);
    return (q) => {
      const T = o.tally;
      if (T) {
        if (q.enemies.some((v) => v.id !== HIM)) T.time += FIXED_DT;
        for (const e of q.events) {
          const v = e.p as { attackerId?: number; targetId?: number; damage?: number; enemyId?: number; kind?: string };
          if (e.type === 'hit' && v.targetId === q.me.id) v.attackerId === HIM ? (T.his += v.damage!) : (T.theirs += v.damage!);
          if (e.type === 'hit' && v.attackerId === HIM && v.targetId !== q.me.id) T.onMates++;
          if (e.type === 'enemyTelegraph' && v.enemyId !== HIM) T.tells++;
        }
      }
      return q.t < idle ? q.aim(q.enemies[0] ? q.chest(q.enemies[0]) : { x: 0, y: 0, z: 1 }) : b(q);
    };
  };
  // (hold: how many shurikens he can carry, and starts with; the refill stays as it is)
  const C = COMBAT as { shurikenMax: number };
  const carries = C.shurikenMax;
  if (o.hold) C.shurikenMax = o.hold;
  const rs = Array.from({ length: n }, (_, k) =>
    fight({
      // (fewer hearts are fewer to begin with: `startHp` would hold him still for 1.2 s, a head start for the sorcerer)
      player: o.hearts ? (q) => createPlayer({ ...q, maxHp: o.hearts }) : createPlayer,
      enemy: mate,
      enemyAt: (i) => (i > 0 ? mate : (s, l, d) => {
        const a = createSorcerer(s, l, d) as SorcererActor;
        him.push(a);
        const h = a as unknown as { tryCast(...q: unknown[]): boolean; squad: { reserveInterval?: unknown } };
        if (o.cast === 'mute') h.tryCast = () => false;
        if (o.cast === 'unbooked') {
          const cast = h.tryCast.bind(a);
          h.tryCast = (...q) => {
            h.squad.reserveInterval = () => {};
            try {
              return cast(...q);
            } finally {
              delete h.squad.reserveInterval;
            }
          };
        }
        return a;
      }),
      bot,
      size: mates === 'none' ? 1 : 3,
      ground: 'flat',
      approach: mates === 'none' ? 0 : STARTS[o.start ?? 'noticed'].unaware ? 30 : 12,
      radius: mates === 'none' ? STARTS[o.start ?? 'noticed'].radius : 3,
      ...(STARTS[o.start ?? 'noticed'].unaware ? { unaware: true, campYaw: Math.PI } : {}), // (a camp that looks toward him)
      vary: true,
      seed: 1001 + k,
      maxTime: o.maxTime ?? 60,
    }),
  );
  C.shurikenMax = carries;
  return { rs, him, hand };
}
const casts = (s: SorcererActor) => s.stats.casts.fan + s.stats.casts.ring;
function print(name: string, { rs, him, hand }: Row): void {
  const wins = rs.filter((r) => r.won);
  const dead = him.filter((s) => s.isDead());
  const L = rs.map((r) => r.pipsLost);
  console.log(
    `[sorcerer] ${name}: ${rs.length} fights, cleared ${wins.length}, player deaths ${rs.filter((r) => r.died).length}, median clear ${med(wins.map((r) => r.clear)).toFixed(1)} s, hearts lost median ${med(L)} mean ${(L.reduce((a, x) => a + x, 0) / rs.length).toFixed(2)} max ${Math.max(...L)}` +
      ` | he: killed in ${dead.length}, lived median ${med(dead.map((s) => s.stats.diedAt - s.stats.alertAt)).toFixed(1)} s, casts median ${med(him.map(casts))}, broken ${(him.reduce((a, s) => a + s.stats.broken, 0) / rs.length).toFixed(1)} a fight, dead before any cast ${Math.round((100 * dead.filter((s) => casts(s) === 0 && s.stats.alertAt < s.stats.diedAt - 0.5).length) / rs.length)} %` +
      ` | noticed the player at ${med(him.map((s) => s.stats.alertFrom)).toFixed(1)} m, first charge ${med(him.filter((s) => s.stats.chargeAt > 0).map((s) => s.stats.chargeAt - s.stats.alertAt)).toFixed(1)} s later at ${med(him.filter((s) => s.stats.chargeAt > 0).map((s) => s.stats.chargeFrom)).toFixed(1)} m, killed before he had noticed anyone ${him.filter((s) => s.isDead() && !(s.stats.alertAt < s.stats.diedAt - 0.5)).length}` +
      (hand.total ? ` | hand empty ${((100 * hand.empty) / hand.total).toFixed(0)} % of the time, longest ${hand.longest.toFixed(1)} s` : ''),
  );
}

describe('the sorcerer, measured', () => {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  it('a decent player alone kills him with shurikens; one who never throws loses hearts (always on: a few fights)', () => {
    const a = cohort('decent', 'none', 4);
    print('alone, decent', a);
    expect(a.rs.every((r) => r.won)).toBe(true);
    const b = cohort('stand', 'none', 2, { maxTime: 30 });
    print('ignored 30 s, standing', b);
    expect(Math.min(...b.rs.map((r) => r.pipsLost))).toBeGreaterThanOrEqual(2);
  });

  // (A: the fan leads. Measured and dropped: B, he sidesteps every throw outside his charge: fights dragged on and up to 15
  // players in 80 died; C, one throw between two casts: he still died before any cast in 47 % of fights alone, and a player
  // who throws each shuriken as it comes back killed him inside 30 s in only 14 of 60. E: his first
  // charge begins as he rises. D and F, 36 health without and with it, were the user's next step: he has 44 now)
  const S = SORCERER as { hp: number; early: boolean };
  const VARIANTS: Record<string, Partial<typeof S>> = { A: {}, E: { early: true } };
  for (const V of (env.VARIANTS ?? 'A').split(','))
    it.runIf(MEASURE)(`VARIANT ${V}: ${JSON.stringify(VARIANTS[V])}`, () => {
      const was = { hp: S.hp, early: S.early };
      Object.assign(S, VARIANTS[V]);
      try {
        print(`${V} alone, decent, 5 hearts`, cohort('decent', 'none', 60));
        print(`${V} alone, decent, 3 hearts`, cohort('decent', 'none', 80, { hearts: 3 }));
        for (const start of ['unseen24', 'seen16', 'ready15'] as const) for (const hearts of [5, 3]) print(`${V} alone, decent, ${start}, ${hearts} hearts`, cohort('decent', 'none', 60, { start, hearts }));
        print(`${V} alone, decent, misses one throw in five, 5 hearts`, cohort('decent', 'none', 60, { wide: 0.2 }));
        print(`${V} alone, skilled`, cohort('skilled', 'none', 40));
        for (const mates of ['reds', 'bandits'] as const)
          for (const first of ['him', 'reds'] as const) {
            const who = first === 'him' ? 'him first' : 'the pair first';
            print(`${V} two ${mates}, decent, ${who}, 5 hearts`, cohort('decent', mates, 60, { first }));
            print(`${V} two ${mates}, decent, ${who}, 3 hearts`, cohort('decent', mates, 80, { first, hearts: 3 }));
          }
        // (the Lead: one shuriken as each comes back, 2.5 s: he dies inside 30 s in at least 9 fights of 10)
        print(`${V} one throw per 2.5 s, 30 s`, cohort('decent', 'none', 60, { every: COMBAT.shurikenRegen, maxTime: 30 }));
        if (V !== 'A' || env.ANSWERS !== '1') return; // (his fan against a player who never throws)
        for (const circle of ['steady', 'turns'] as const) print(`never throws, circles 30 s (${circle})`, cohort('decent', 'none', 40, { first: 'never', circle, maxTime: 30 }));
        // (the Lead: a slow learner, 0.4 s after each fan: ≤ 2 hearts in 30 s)
        print('never throws, turns back 0.4 s after each fan, 30 s', cohort('decent', 'none', 40, { first: 'never', circle: 'turns', react: 0.4, maxTime: 30 }));
        print('never throws, rolls 0.4 s after each fan, 30 s', cohort('decent', 'none', 40, { first: 'never', react: 0.4, maxTime: 30 }));
        print('never throws, rolls from each fan, 30 s', cohort('decent', 'none', 40, { first: 'never', maxTime: 30 }));
      } finally {
        Object.assign(S, was);
      }
    });
  // WHY HE ADDS SO LITTLE BESIDE OTHERS: the same squads with him, with him silent, and with fire that books no moment in the
  // squad's schedule (a booked moment is one in which no mate may land a blow)
  it.runIf(env.WHY === '1')('who hurts the player, and how often the men on the ground strike', () => {
    for (const mates of ['bandits', 'reds'] as const) {
      const say = (name: string, n: number, T: Tally, L: number[], clear: number) =>
        console.log(`[why] two ${mates}, ${name}: hearts ${(L.reduce((a, x) => a + x, 0) / n).toFixed(2)} a fight, of them his ${(T.his / n).toFixed(2)}, theirs ${(T.theirs / n).toFixed(2)}; they live ${(T.time / n).toFixed(1)} s and wind up ${((60 * T.tells) / T.time).toFixed(1)} blows a minute; his fire struck a mate ${T.onMates} times; cleared in ${clear.toFixed(1)} s`);
      const blank = (): Tally => ({ his: 0, theirs: 0, tells: 0, time: 0, onMates: 0 });
      for (const first of ['him', 'reds'] as const)
        for (const [name, cast] of [['as he is', undefined], ['his fire books no moment', 'unbooked'], ['silent', 'mute']] as const) {
          const tally = blank();
          const { rs } = cohort('decent', mates, 60, { first, cast, tally });
          say(`${first === 'him' ? 'him first' : 'the pair first'}, ${name}`, 60, tally, rs.map((r) => r.pipsLost), med(rs.map((r) => r.clear)));
        }
      const T = blank();
      const b = sorcererBot('decent', { first: 'reds' });
      const bot: BotMaker = (rng) => {
        const f = b(rng);
        return (q) => {
          if (q.enemies.length) T.time += FIXED_DT;
          for (const e of q.events) {
            const v = e.p as { targetId?: number; damage?: number };
            if (e.type === 'hit' && v.targetId === q.me.id) T.theirs += v.damage!;
            if (e.type === 'enemyTelegraph') T.tells++;
          }
          return f(q);
        };
      };
      // (a pair alone, and the same pair standing where they stand beside him)
      const make = mates === 'bandits' ? createBandit : createNinja;
      const rs = Array.from({ length: 60 }, (_, k) => fight({ player: createPlayer, enemy: make, bot, size: 2, ground: 'flat', approach: 12, radius: 3, vary: true, seed: 1001 + k }));
      say('without him', 60, T, rs.map((r) => r.pipsLost), med(rs.map((r) => r.clear)));
    }
  });
  // THE SET: the player walks up openly from 30 m to a calm camp, sneaks up, or stands off and throws
  it.runIf(env.SET === '1')('a player who walks up openly, one who sneaks, one who stands off', () => {
    const was = { hp: S.hp, early: S.early };
    for (const V of (env.VARIANTS ?? 'A').split(',')) {
      Object.assign(S, was, VARIANTS[V]);
      const row = (name: string, c: Row) => {
        print(`${V} ${name}`, c);
        console.log(`[set] ${V} ${name}: he got a spell off in ${c.him.filter((h) => casts(h) > 0).length} of ${c.rs.length} fights, hearts ${(c.rs.reduce((a, q) => a + q.pipsLost, 0) / c.rs.length).toFixed(2)}, median ${med(c.rs.map((q) => q.pipsLost))}, deaths ${c.rs.filter((q) => q.died).length}, he lived ${med(c.him.filter((h) => h.isDead()).map((h) => h.stats.diedAt - h.stats.alertAt)).toFixed(1)} s`);
      };
      for (const [hearts, n] of [[7, 60], [5, 60], [3, 100]] as const) row(`alone, walks up, ${hearts} hearts`, cohort('decent', 'none', n, { start: 'walks', hearts }));
      row('alone, sneaks up in the open, 5 hearts', cohort('decent', 'none', 60, { start: 'sneaks' }));
      {
        const c = cohort('decent', 'none', 60, { start: 'walks', sword: 'only' });
        const dead = c.him.filter((h) => h.isDead());
        console.log(`[set] ${V} alone, sword only (double jumps under him), 60 s: killed ${dead.length} of 60, median ${med(dead.map((h) => h.stats.diedAt - h.stats.alertAt)).toFixed(1)} s after he was roused, spells ${(c.him.reduce((a, h) => a + casts(h), 0) / 60).toFixed(1)} a fight, hearts ${(c.rs.reduce((a, q) => a + q.pipsLost, 0) / 60).toFixed(2)}, deaths ${c.rs.filter((q) => q.died).length}`);
      }
      for (const standOff of [23, 23.9]) {
        const c = cohort('decent', 'none', 60, { start: 'walks', standOff });
        const free = c.him.filter((h) => h.isDead() && casts(h) === 0).length;
        console.log(`[set] ${V} alone, a player who stops ${standOff} m from his post and throws: killed ${c.him.filter((h) => h.isDead()).length} of 60, ${free} without a spell, spells ${(c.him.reduce((a, h) => a + casts(h), 0) / 60).toFixed(1)} a fight, hearts ${(c.rs.reduce((a, q) => a + q.pipsLost, 0) / 60).toFixed(2)}, deaths ${c.rs.filter((q) => q.died).length}, median ${med(c.rs.map((q) => q.clear)).toFixed(1)} s`);
      }
      const slow = cohort('decent', 'none', 60, { start: 'walks', every: COMBAT.shurikenRegen, maxTime: 60 });
      row('alone, one throw per 2.5 s', slow);
      console.log(`[set] ${V} alone, one throw per 2.5 s: dead inside 30 s of being roused in ${slow.him.filter((h) => h.stats.diedAt - h.stats.alertAt <= 30).length} of 60`);
      for (const mates of ['reds', 'bandits'] as const)
        for (const first of ['him', 'reds'] as const) {
          const who = first === 'him' ? 'him first' : 'the pair first';
          for (const [hearts, n] of [[7, 60], [5, 60], [3, 100]] as const) row(`two ${mates}, ${who}, walks up, ${hearts} hearts`, cohort('decent', mates, n, { first, start: 'walks', hearts }));
        }
    }
    Object.assign(S, was);
    // (the same pairs, met the same way, without him)
    for (const [name, make] of [['reds', createNinja], ['bandits', createBandit]] as const)
      for (const [hearts, n] of [[7, 60], [5, 60], [3, 100]] as const) {
        const rs = Array.from({ length: n }, (_, k) => fight({ player: (q) => createPlayer({ ...q, maxHp: hearts }), enemy: make, bot: sorcererBot('decent', { first: 'reds' }), size: 2, ground: 'flat', approach: 30, radius: 3, unaware: true, campYaw: Math.PI, vary: true, seed: 1001 + k }));
        console.log(`[set] two ${name} WITHOUT him, walks up, ${hearts} hearts: hearts ${(rs.reduce((a, q) => a + q.pipsLost, 0) / n).toFixed(2)}, median ${med(rs.map((q) => q.pipsLost))}, deaths ${rs.filter((q) => q.died).length} of ${n}`);
    }
  });
  // THREE SHURIKENS (the user, 2026-12-22: he starts with three and finds up to three more). HANDS=short: one row, 20 fights
  it.runIf(!!env.HANDS)('with a hand of 3, 4 and 6: alone and beside two others, from 4 and 5 hearts', () => {
    const line = (name: string, c: Row) => {
      const n = c.rs.length;
      const dead = c.him.filter((h) => h.isDead());
      const lived = dead.map((h) => h.stats.diedAt - h.stats.alertAt);
      console.log(`[hand] ${name}: deaths ${c.rs.filter((q) => q.died).length} of ${n}, hearts median ${med(c.rs.map((q) => q.pipsLost))} mean ${(c.rs.reduce((a, q) => a + q.pipsLost, 0) / n).toFixed(2)}, a spell off in ${c.him.filter((h) => casts(h) > 0).length} of ${n} (median ${med(c.him.map(casts))}), he fell in ${dead.length}, lived ${med(lived).toFixed(1)} s, inside 30 s ${lived.filter((t) => t <= 30).length}; hand empty ${((100 * c.hand.empty) / Math.max(1e-9, c.hand.total)).toFixed(0)} %, longest ${c.hand.longest.toFixed(1)} s`);
    };
    if (env.HANDS === 'short') return line('hand 3, alone, 4 hearts', cohort('decent', 'none', 20, { start: 'walks', hearts: 4, hold: 3 }));
    for (const hold of [3, 4, 6]) {
      for (const hearts of [4, 5]) {
        line(`hand ${hold}, alone, ${hearts} hearts`, cohort('decent', 'none', 60, { start: 'walks', hearts, hold }));
        line(`hand ${hold}, alone, ${hearts} hearts, jumps for him when empty`, cohort('decent', 'none', 60, { start: 'walks', hearts, hold, sword: 'empty' }));
        for (const mates of ['reds', 'bandits'] as const) for (const first of ['him', 'reds'] as const) line(`hand ${hold}, two ${mates}, ${first === 'him' ? 'him first' : 'the pair first'}, ${hearts} hearts`, cohort('decent', mates, 60, { start: 'walks', first, hearts, hold }));
      }
      for (const standOff of [23, 23.9]) line(`hand ${hold}, stops ${standOff} m from his post, 4 hearts`, cohort('decent', 'none', 60, { start: 'walks', standOff, hearts: 4, hold }));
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

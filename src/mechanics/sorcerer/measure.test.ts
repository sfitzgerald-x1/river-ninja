// The sorcerer's measured fights (real player, real combat kit, the shared bench). A small subset always runs; MEASURE=1
// prints the full tables the Mechanics Lead's targets are read from. Run it alone, with --maxWorkers=1.
//   alone, a decent player: dead within ≈ 15 s, ≤ 1 heart at the median · ignored for 30 s: ≥ 3 hearts
//   with two reds or two bandits: 0 deaths in 60 at full hearts, ≤ 1 in 50 two hearts down, ≤ 3 hearts at the median
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ, Rng } from '../../core/math';
import { createBandit } from '../bandit';
import { fight, type EnemyMaker, type FightResult } from '../combat/bench';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { PLAYER } from '../shared/tuning';
import { scriptedInput } from '../../core/input';
import { ignoringBot, sorcererBot, type Tier } from './bots';
import { createSorcerer, type SorcererActor } from './index';
import { SORCERER } from './spells';
import { arena, at, spawn } from './testkit';

vi.setConfig({ testTimeout: 1_800_000 });
const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)] : NaN);
const FULL: number = PLAYER.maxHp;

type Mates = 'none' | 'reds' | 'bandits';
interface Row {
  rs: FightResult[];
  him: SorcererActor[];
}
function cohort(tier: Tier | 'stand' | 'walk', mates: Mates, n: number, o: { throws?: boolean; hearts?: number; maxTime?: number } = {}): Row {
  const him: SorcererActor[] = [];
  const mate: EnemyMaker = mates === 'bandits' ? createBandit : createNinja;
  const bot = tier === 'stand' || tier === 'walk' ? ignoringBot(tier === 'walk') : sorcererBot(tier, { throws: o.throws });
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
      approach: mates === 'none' ? 0 : 10,
      radius: mates === 'none' ? 11 : 3,
      vary: true,
      seed: 1001 + k,
      maxTime: o.maxTime ?? 60,
      ...(o.hearts !== undefined && o.hearts < FULL ? { startHp: o.hearts } : {}),
    }),
  );
  return { rs, him };
}
/** (a fight begun with hearts missing counts them as lost: taken off again here) */
const lost = (r: FightResult, hearts = FULL) => r.pipsLost - (FULL - hearts);
function print(name: string, { rs, him }: Row, hearts = FULL): void {
  const wins = rs.filter((r) => r.won);
  const casts = him.reduce((a, s) => a + s.stats.casts.fan + s.stats.casts.ring, 0);
  const open = him.flatMap((s) => s.stats.openings);
  console.log(
    `[sorcerer] ${name}: ${rs.length} fights, won ${wins.length}, deaths ${rs.filter((r) => r.died).length}, median clear ${med(wins.map((r) => r.clear)).toFixed(1)} s, hearts lost median ${med(rs.map((r) => lost(r, hearts)))} mean ${(rs.reduce((a, r) => a + lost(r, hearts), 0) / rs.length).toFixed(2)} max ${Math.max(...rs.map((r) => lost(r, hearts)))}, casts a fight ${(casts / rs.length).toFixed(1)}, knocked down ${him.reduce((a, s) => a + s.stats.broken, 0)}, openings ${open.length}`,
  );
}

/**
 * HOW LONG IS HE OPEN? From the landing after his own cast, a player `d` m away reacts (0.25 ± 0.04 s + 0–3 frames, the
 * decent timing), sprints in and swipes in rhythm, camera on him. Reported: swipes landed before the cooling ends, whether
 * he died, and how long he stayed on the ground in reach.
 */
function openingAt(d: number, seed: number): { inCool: number; killed: boolean; grounded: number } | null {
  const rng = new Rng(seed * 7717 + 3);
  const w = arena([spawn(300 + seed, at(0, 0, 11))], at(0, 0, 0), { maxHp: 500 });
  w.step();
  w.alertAll();
  const s = w.sorcerers[0];
  if (!w.run(20, undefined, () => s.stats.openings.length > 0)) return null;
  // the measured distance, from where he landed; nothing of his cast is left to dodge
  Object.assign(w.player.pos as object, { x: s.pos.x, y: 0, z: s.pos.z - d });
  const t0 = w.sim.time;
  const go = t0 + 0.25 + (rng.next() * 2 - 1) * 0.04 + Math.floor(rng.next() * 4) * FIXED_DT;
  let press = -1;
  let inCool = 0;
  let grounded = 0;
  const seen = w.log.length;
  w.run(5, (t) => {
    const yaw = Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z);
    if (t < go) return scriptedInput([], [], [], yaw);
    const gap = distXZ(s.pos, w.player.pos);
    if (gap > 2.4) return scriptedInput(gap > 4 ? ['forward', 'sprint'] : ['forward'], [], [], yaw);
    const hit = t - press >= 0.2;
    if (hit) press = t;
    return scriptedInput([], hit ? ['attack'] : [], [], yaw);
  }, () => {
    inCool = Math.max(inCool, w.log.slice(seen).filter((e) => e.type === 'hit' && e.p.targetId === s.id && e.time <= t0 + SORCERER.cool).length);
    if (!s.airborne()) grounded = w.sim.time - t0;
    return !s.alive() || s.airborne();
  });
  return { inCool, killed: !s.alive(), grounded };
}

describe('the sorcerer, measured', () => {
  it('a decent player alone beats him; ignoring him costs hearts (always on: a few fights)', () => {
    const a = cohort('decent', 'none', 4);
    print('alone, decent, sword only', a);
    expect(a.rs.every((r) => r.won)).toBe(true);
    const b = cohort('stand', 'none', 2, { maxTime: 30 });
    print('ignored 30 s, standing', b);
    expect(Math.min(...b.rs.map((r) => r.pipsLost))).toBeGreaterThanOrEqual(2);
  });

  it.runIf(MEASURE)('the opening, by distance', () => {
    for (const d of [6, 8, 10, 12, 14]) {
      const rs = Array.from({ length: 20 }, (_, k) => openingAt(d, k + 1)).filter((r) => r !== null);
      const pct = (f: (r: (typeof rs)[number]) => boolean) => `${Math.round((100 * rs.filter(f).length) / rs.length)} %`;
      console.log(`[sorcerer] opening from ${d} m: ${rs.length} openings, reached and hit ${pct((r) => r.inCool >= 1)}, three swipes inside the 2.0 s ${pct((r) => r.inCool >= 3)}, killed before he could rise again ${pct((r) => r.killed)}, on the ground from touching down: median ${med(rs.map((r) => r.grounded)).toFixed(2)} s`);
    }
  });

  it.runIf(MEASURE)('alone', () => {
    for (const tier of ['decent', 'skilled'] as const) for (const throws of [false, true]) print(`alone, ${tier}, ${throws ? 'sword and shuriken' : 'sword only'}`, cohort(tier, 'none', 40, { throws }));
    for (const how of ['stand', 'walk'] as const) print(`ignored 30 s, ${how}`, cohort(how, 'none', 20, { maxTime: 30 }));
  });

  for (const mates of ['reds', 'bandits'] as const)
    it.runIf(MEASURE)(`with two ${mates}`, () => {
      print(`two ${mates}, decent, full hearts`, cohort('decent', mates, 60));
      print(`two ${mates}, decent, two hearts down`, cohort('decent', mates, 50, { hearts: FULL - 2 }), FULL - 2);
      print(`two ${mates}, skilled, full hearts`, cohort('skilled', mates, 20));
    });
});

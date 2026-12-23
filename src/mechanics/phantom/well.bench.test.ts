// THE FIRST WELL, SHORT RUNS OF ONE FIGHT (test-only): the Mourners' graveyard as the trial has it, five reds and their wisps, against the
// ordinary player of stretchPlayersV2.testkit.ts. Off unless WELL=1:
//   WELL=1 [WELL_REDS=5|3] [WELL_WISP=1] [WELL_N=10] [WELL_FROM=1] [WELL_TRACE=1] [WELL_BUILD=name] npx vitest run src/mechanics/phantom/well.bench.test.ts
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type InputState } from '../../core/contract';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { TRIAL_BATTLE, trialWell } from '../../game/trialWell';
import { buildJourney } from '../../world';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { prepareNav } from '../enemies';
import { TURN } from '../shared/turn';
import { lagFrames } from './standardPlayers.copy.testkit';
import { ANSWERS, stretchPlayerV2, unknown, VERSION, type Answer } from './stretchPlayersV2.testkit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const REDS = env.WELL_REDS === '3' ? 3 : 5, N = Number(env.WELL_N ?? 10), FROM = Number(env.WELL_FROM ?? 1), WISP = env.WELL_WISP === '1';
const HEARTS = 4, SHURIKENS = 5, LIMIT = 180, NEAR = 12, ON_HIM = 6, EARLY = 5;
/** The trail from the start to the way in (forestHunt.design.ts, J19 to D10): beside it the bamboo is dense. */
const TRAIL = [[101.6, 591.4], [105.2, 587], [106.4, 582], [105.5, 578]] as const;
type Foe = Actor & { groupId?: number };
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const r2 = (v: number) => Math.round(v * 100) / 100;
const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : NaN;
};

function fight(seed: number) {
  const level = buildJourney(1);
  trialWell(level);
  // (before the runner is made: it counts the battle's members in the level's spawns, once)
  if (REDS === 3) level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId !== TRIAL_BATTLE || [7711, 7712, 7713].includes(e.id));
  const battle = level.battles?.find((b) => b.groupId === TRIAL_BATTLE);
  if (!battle?.ground) throw new Error('battle 7701 is not in the level, or has no ground');
  const ground = battle.ground;
  const mid = (k: 'x' | 'z') => (Math.min(...ground.map((b) => b.min[k])) + Math.max(...ground.map((b) => b.max[k]))) / 2, middle = { x: mid('x'), z: mid('z') };
  const sim = new Sim(level, { activation: true }); // (as the game)
  const battles = new HeartBattles(level, null, { sim, spawn: (s) => components.spawnSome(sim, level, s) });
  const player = components.createPlayer(sim, level);
  components.spawnEnemies(sim, level); prepareNav(sim.physics);
  const report = () => battles.list().find((b) => b.groupId === TRIAL_BATTLE)!;
  const foes = () => sim.actors.filter((a): a is Foe => a.faction === 'enemy' && (a as Foe).groupId === TRIAL_BATTLE && a.hp() > 0);
  const hud = player.hud(), members = foes().map((a) => a.id);
  const setup = { members, of: report().wisps?.of, hearts: [player.hp(), player.maxHp()], shurikens: hud.shuriken, powers: (hud.abilities ?? []).filter((a) => a.unlocked).length };

  const cls = new Map<number, string>();
  const know = () => { for (const a of sim.actors) if (!cls.has(a.id)) cls.set(a.id, a === player ? 'himself' : members.includes(a.id) ? 'reds' : (a.view().ninjaClass ?? a.view().boss ?? a.kind)); };
  know();
  const lost: Record<string, number> = { reds: 0, wisp: 0 };
  let events: BenchEvent[] = [], unnamed = 0, resets = 0, wispsKilled = 0, thrown = 0, finishers = 0, healed = 0, last = '', on = false, leg = 0;
  let start: number | null = null, began: number | null = null;
  const cuts: { id: number; t: number }[] = [];
  sim.events.onAny((type, p) => events.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('playerDamaged', (e) => (unnamed += e.amount)); // (its `hit` follows at once, with who it was; a hazard has none)
  sim.events.on('hit', (e) => {
    if (e.attackerId === player.id && cls.get(e.targetId) === 'wisp') wispsKilled++; // (one blow undoes it, never told as a kill)
    if (e.attackerId === player.id && e.killed && (e.kind as string) === 'finisher') finishers++;
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    const by = cls.get(e.attackerId) ?? 'unknown';
    lost[by] = (lost[by] ?? 0) + e.damage;
    unnamed -= e.damage;
    last = `${by} (${e.attackerId}, ${e.kind})`;
    if (by === 'wisp') cuts.push({ id: e.attackerId, t: sim.time });
  });
  sim.events.on('heal', (e) => { healed += (e as { amount: number }).amount; });
  sim.events.on('throw', (e) => { if (e.ownerId === player.id) thrown++; });
  sim.events.on('battleReset', (e) => { if (e.groupId === TRIAL_BATTLE) { resets++; on = false; began = null; } });

  const eye = new GameEye(sim.physics, player, level.spawns.playerYaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const him = stretchPlayerV2('ordinary', { eye, seed, physics: sim.physics, view: (id) => viewOf(foes())(id) });
  const peak = { early: { near: 0, striking: 0 }, later: { near: 0, striking: 0 } };
  /** THE OPENING, step by step (asked for by the enemies' coder): s since it began, the reds within 6 m, and was he moving toward one of these */
  const opening: { t: number; near: { id: number; d: number }[]; toward: boolean }[] = [];
  let end: 'won' | 'died' | 'timeout' | null = null, second = 0;
  while (!end) {
    const now = foes(), s = senseFor(sim, player, now, events);
    events = []; let answer = him.decide(s);
    const run = (to: { x: number; z: number }) => (flat(to, player.pos) > 1 ? s.aim({ x: to.x, y: player.pos.y + 1, z: to.z }, ['forward']) : null);
    const close = now.some((a) => flat(a.pos, player.pos) < NEAR);
    on ||= close || now.some((a) => a.awareness() !== 'unaware');
    if (!on) {
      // (after a start over he may be on the ground already: then straight to its middle)
      while (leg < TRAIL.length && (player.pos.z < 577 || flat({ x: TRAIL[leg][0], z: TRAIL[leg][1] }, player.pos) < 1.5)) leg++;
      answer = run(leg < TRAIL.length ? { x: TRAIL[leg][0], z: TRAIL[leg][1] } : middle);
    } else if (!close && (!answer || (!answer.move.x && !answer.move.y && !Object.values(answer.pressed).some(Boolean)))) {
      const seen = s.enemies.filter((e) => sim.physics.lineOfSight(s.chest(player), s.chest(e))).sort((a, b) => s.dist(a) - s.dist(b))[0];
      answer = run(seen ? seen.pos : middle);
    }
    queue.push(answer);
    const input = eye.see(queue.length > lag ? queue.shift()! : null);
    Object.assign(input, { fovY: (eye.view().fov * Math.PI) / 180, aspect: eye.view().aspect }); // (a battle opens by who is on his screen)
    const was = { x: player.pos.x, z: player.pos.z };
    sim.step(input, FIXED_DT);
    battles.step(sim.context(input, FIXED_DT)); know();
    if (unnamed > 0) { lost.nobody = (lost.nobody ?? 0) + unnamed; last = 'nobody (a hazard)'; } unnamed = 0;
    const state = report().state;
    if (state === 'fighting') [start, began] = [start ?? sim.time, began ?? sim.time]; // (`began`: this attempt's, new after a start over)
    if (began !== null) {
      const reds = foes().filter((a) => members.includes(a.id)), p = sim.time - began < EARLY ? peak.early : peak.later;
      if (!resets && sim.time - began < 8) {
        const near = reds.filter((a) => flat(a.pos, player.pos) <= ON_HIM), step = flat(player.pos, was);
        opening.push({ t: sim.time - began, near: near.map((a) => ({ id: a.id, d: r2(flat(a.pos, player.pos)) })), toward: step > FIXED_DT && near.some((a) => flat(a.pos, was) - flat(a.pos, player.pos) > 0.5 * step) });
      }
      p.near = Math.max(p.near, reds.filter((a) => flat(a.pos, player.pos) <= ON_HIM).length);
      p.striking = Math.max(p.striking, reds.filter((a) => ['windup', 'attack', 'throw'].includes(a.view().anim)).length);
    }
    if (env.WELL_TRACE === '1' && sim.time >= second) {
      second++;
      const by = foes().filter((a) => flat(a.pos, player.pos) <= 8).map((a) => `${a.id} ${cls.get(a.id)} ${flat(a.pos, player.pos).toFixed(1)} m ${a.view().anim}`);
      console.log(`[well trace] ${seed} ${sim.time.toFixed(1)} s (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}) hearts ${player.hp()} ${state}: ${by.join(', ') || 'nobody'}`);
    }
    end = state === 'won' ? 'won' : !player.alive() ? 'died' : sim.time >= LIMIT ? 'timeout' : null;
  }
  const answered = him.warnings.filter((w) => w.cls === 'wisp' && w.askedAt !== null);
  const dodged = answered.filter((w) => !cuts.some((c) => c.id === w.id && Math.abs(c.t - w.landsAt) < 0.5)).length;
  const { reds, wisp: wisps, ...other } = lost;
  const many = opening.filter((o) => o.near.length > 1), lastMany = many.length ? many[many.length - 1].t : 0, upTo3 = opening.filter((o) => o.t <= 3);
  const firstOne = opening.find((o) => o.t > (many[0]?.t ?? 0) && o.near.length <= 1)?.t ?? null;
  const start6 = { most: Math.max(0, ...opening.map((o) => o.near.length)), firstAtMostOne: firstOne === null ? null : r2(firstOne), lastOverOne: r2(lastMany), at3: opening.find((o) => o.t >= 3)?.near.length ?? null, towardShareTo3: r2(upTo3.filter((o) => o.toward).length / Math.max(1, upTo3.length)) };
  if (firstOne === null || firstOne > 3) for (let k = 0; k < opening.length; k += 15) console.log(`[well open] ${seed} ${opening[k].t.toFixed(2)} s: ${opening[k].near.map((n) => `${n.id} ${n.d} m`).join(', ') || 'nobody'}${opening[k].toward ? ' | he moves toward one of them' : ''}`);
  const row = { seed, end, seconds: start === null ? null : r2(sim.time - start), heartsLeft: player.hp(), lost: { reds, wisps, other }, lastBlow: end === 'died' ? last : null, wispsRose: [...cls.values()].filter((c) => c === 'wisp').length, wispsKilled, resets, thrown, finishers, healed, redsAtOnce: peak, opening: start6, wispWarnings: { answered: answered.length, dodged } };
  return { row, setup, pressing: battle.pressing, lostAll: total(lost) };
}

describe.skipIf(env.WELL !== '1')('the first well, at the Mourners\' graveyard', () => {
  it(`${N} runs`, { timeout: N * 600_000 }, () => {
    if (WISP) (ANSWERS as Record<string, Answer | undefined>)['wisp/rush'] = { lands: (m) => m.duration, way: 'aside', within: 16 };
    // (a finisher and a stealth kill give a heart back, as in the game he plays; what is off are hearts by kill count: they are the game shell's)
    console.log(`[well] build ${env.WELL_BUILD ?? '(not named)'}, ${REDS} reds, ${WISP ? 'WITH' : 'without'} the answer to the wisp's charge, ${VERSION}, ordinary, ${HEARTS} hearts, ${SHURIKENS} shurikens, ${N} runs from seed ${FROM}`);
    const broken: string[] = [];
    const runs = Array.from({ length: N }, (_, i) => i).flatMap((i) => {
      try {
        const f = fight(FROM + i);
        console.log(`[well run] ${JSON.stringify(f.row)}`);
        return [f];
      } catch (e) {
        console.log(`[well] BROKEN RUN, seed ${FROM + i}: ${String(e)}`);
        return (broken.push(`seed ${FROM + i}`), []);
      }
    });
    const rows = runs.map((r) => r.row), wins = rows.filter((r) => r.end === 'won'), sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
    const lostIn = wins.map((r) => r.lost.reds + r.lost.wisps + total(r.lost.other)), secs = wins.map((r) => r.seconds ?? NaN);
    const most = (when: 'early' | 'later', what: 'near' | 'striking') => `${Math.max(...rows.map((r) => r.redsAtOnce[when][what]))} (over two in ${rows.filter((r) => r.redsAtOnce[when][what] > 2).length} runs)`;
    const deaths = (by: string) => rows.filter((r) => r.lastBlow?.startsWith(by)).length, answered = sum((r) => r.wispWarnings.answered), dodged = sum((r) => r.wispWarnings.dodged);
    console.log([
      `[well] won ${wins.length} of ${N}, died ${rows.filter((r) => r.end === 'died').length}, timeout ${rows.filter((r) => r.end === 'timeout').length}, started over ${sum((r) => r.resets)} times`,
      wins.length ? `[well] the wins: hearts lost median ${median(lostIn)}, worst ${Math.max(...lostIn)}; seconds median ${r2(median(secs))}, slowest ${Math.max(...secs)}` : '[well] no win: no hearts or seconds of wins',
      `[well] most reds within ${ON_HIM} m: first ${EARLY} s ${most('early', 'near')}, later ${most('later', 'near')}; most winding up or striking: first ${EARLY} s ${most('early', 'striking')}, later ${most('later', 'striking')}`,
      `[well] the opening, reds within ${ON_HIM} m: at most one again after ${rows.map((r) => r.opening.firstAtMostOne ?? 'over 8').join(' ')} s; for the last time more than one at ${rows.map((r) => r.opening.lastOverOne).join(' ')} s; there 3 s after it began ${rows.map((r) => r.opening.at3 ?? '-').join(' ')}; share of those 3 s he moved toward one of them ${rows.map((r) => r.opening.towardShareTo3).join(' ')}`,
      `[well] the runner publishes no count of who is let in; its rule: ${TURN.alone.max} within ${TURN.alone.within} m while it opens, then ${JSON.stringify(runs[0]?.pressing)}`,
      `[well] deaths by reds ${deaths('reds')}, by wisps ${deaths('wisp')}; hearts lost to reds ${sum((r) => r.lost.reds)}, to wisps ${sum((r) => r.lost.wisps)}, to others ${sum((r) => total(r.lost.other))}`,
      `[well] wisps' warnings he answered ${answered}, dodged ${answered ? `${Math.round((100 * dodged) / answered)} %` : 'none to dodge'}; finishers ${sum((r) => r.finishers)} ; hearts given back ${sum((r) => r.healed)}; hearts left in the wins median ${median(wins.map((r) => r.heartsLeft))}; not in his table: ${[...unknown].join(', ') || 'nothing'}`,
    ].join('\n'));
    expect(broken, 'runs that broke').toEqual([]);
    for (const { row, setup, lostAll } of runs) {
      expect(setup, `seed ${row.seed}: the battle and the player`).toEqual({ members: [7711, 7712, 7713, 7714, 7715].slice(0, REDS), of: REDS + 1, hearts: [HEARTS, HEARTS], shurikens: SHURIKENS, powers: 0 });
      expect(row.seconds, `seed ${row.seed}: the fight begins`).not.toBeNull();
      expect(HEARTS - row.heartsLeft, `seed ${row.seed}: hearts lost, by cause, less those given back`).toBe(lostAll - row.healed);
      expect(row.end, `seed ${row.seed}`).not.toBe('timeout');
    }
  });
});

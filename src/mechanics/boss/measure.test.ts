// Measurements with the REAL player + combat kit (test-only imports of player/ and combat/):
//   1. shuriken-only kill from a safe perch (south wall top of the test range fort, outside the courtyard volume);
//   2. time-to-kill for a scripted "good" fight (dodge every attack by its answer, punish recoveries / staggers).
// The numbers are logged (console) and bounded so a tuning change that breaks the design targets is noticed.
// Exploratory runs (tuning variants, the 100-seed "decent human" bot) only with MEASURE=1:
//   MEASURE=1 npx vitest run src/mechanics/boss/measure.test.ts
import { describe, expect, it } from 'vitest';
import type { Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Action } from '../../core/contract';
import { distXZ, norm3, Rng, sub3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { createPlayer } from '../player';
import { isBossActor, spawnEnemies } from '../shared/enemy';
import { chestOf, yawToward } from '../shared/targeting';
import { MOVE, PLAYER, SHOGUN } from '../shared/tuning';
import { ATTACKS } from './attacks';
import { createShogun } from './index';
import type { Shogun } from './shogun';
import { harness } from './testing';

const DT = FIXED_DT;

/** Camera-relative input aimed at `target` from behind `from` (the camera fields the real kit reads). */
function aimed(from: Actor, target: Actor, down: Action[] = [], pressed: Action[] = [], yawOffset = 0): InputState {
  const yaw = yawToward(from.pos, target.pos) + yawOffset;
  const i = scriptedInput(down, pressed, [], yaw);
  const c = chestOf(from);
  const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - fwd.x * 3, y: c.y + 1, z: c.z - fwd.z * 3 };
  i.aimDir = norm3(sub3(chestOf(target), i.cameraPos));
  return i;
}

/**
 * The fight bot. PERFECT = frame-perfect answers, punishes every opening (recover / stagger / stun / roar / his back).
 * A "decent human": every telegraph is noticed only `reaction` ± `jitter` s after it starts (seeded), `miss` of them
 * (independently) are not answered at all (nor the slam's shockwave), and only recover / stagger / stun are punished.
 * The fight ends when either dies (no respawn) or after maxTime.
 */
interface BotOpts {
  reaction: number;
  jitter: number;
  miss: number;
  seed: number;
  punish: 'all' | 'windows';
  maxTime: number;
}
const PERFECT: BotOpts = { reaction: 0, jitter: 0, miss: 0, seed: 1, punish: 'all', maxTime: 400 };
const HUMAN = (seed: number): BotOpts => ({ reaction: 0.3, jitter: 0.05, miss: 0.25, seed, punish: 'windows', maxTime: 400 });

/** One scripted fight with the real player + kit (see BotOpts). */
function goodFight(bot: BotOpts = PERFECT) {
  const kit = createCombatKit();
  const rng = new Rng(0x51ed + bot.seed * 7919);
  const h = harness({ player: { x: 0, y: 0, z: 1.5 }, makePlayer: (spawn) => createPlayer({ spawn, yaw: 0, combat: kit.combat }) });
  const p = h.player;
  const boss = h.boss;
  const m = () => p.motor;
  let holdAttack = 0; // > 0: holding attack for a charge spin (seconds held)
  let lastAttack = -1;
  let n = 0;
  const tele = () => h.events('enemyTelegraph').at(-1);
  /** Per telegraph: when the bot may react, and whether it misses it entirely. */
  const seen: { react: number; missed: boolean; kind: string }[] = [];
  h.sim.events.on('enemyTelegraph', (e) => seen.push({ react: n * DT + bot.reaction + (bot.jitter ? rng.range(-bot.jitter, bot.jitter) : 0), missed: bot.miss > 0 && rng.next() < bot.miss, kind: e.kind }));
  const lastSlam = () => [...seen].reverse().find((x) => x.kind === 'slam');
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  let damageTaken = 0;
  const hitsTaken: string[] = [];
  h.sim.events.on('playerDamaged', (e) => {
    damageTaken += e.amount;
    hitsTaken.push(`${tele()?.kind ?? '?'}@${boss.currentState()} p${boss.bossInfo().phase} dmg ${e.amount} pmode ${m().mode}`);
  });
  const policy = (): InputState => {
    n++;
    const v = boss.view();
    const d = boss.debugInfo();
    const dist = distXZ(p.pos, boss.pos);
    const rising = !m().grounded && p.vel.y > 0;
    const keep: Action[] = rising ? ['jump'] : [];
    // 1. shockwave rings: jump them (unless the slam itself went unnoticed)
    for (const r of lastSlam()?.missed ? [] : d.rings) {
      const gap = distXZ(p.pos, r.center) - 0.35 - r.radius - r.thickness / 2;
      if (gap > 0 && gap < SHOGUN.slam.waveSpeed * 0.1 && m().grounded) return aimed(p, boss, ['jump'], ['jump']);
    }
    // 2. telegraphs: the answer from the plan's table, at the last moment
    if (v.anim === 'windup') {
      holdAttack = 0;
      const e = tele()!;
      const cur = seen.at(-1);
      const hover = () => aimed(p, boss, [...keep, ...(dist > 3.6 ? (['forward'] as Action[]) : dist < 2.6 ? (['back'] as Action[]) : [])]);
      if (cur && (cur.missed || n * DT < cur.react)) return hover(); // not (yet) noticed
      const left = e.duration * (1 - v.animProgress);
      const chained = e.kind === 'sweep' && e.duration < SHOGUN.sweep.telegraph * SHOGUN.enrageTelegraphMul - 1e-6;
      // a chained sweep too short to jump again (phase 3): Shift at the last moment — a roll on the ground, an air dash
      // in the air: both have i-frames
      if (chained && e.duration < 0.5 && left <= LEAD * DT && m().mode !== 'dodge' && m().mode !== 'airDash') return aimed(p, boss, ['forward'], ['dodge']);
      if (e.kind === 'sweep' && !(chained && e.duration < 0.5) && left <= 0.2 && m().grounded && dist < SHOGUN.sweep.radius + 1) return aimed(p, boss, ['jump'], ['jump']);
      if (e.kind === 'slam' && left <= LEAD * DT && m().mode !== 'dodge') return aimed(p, boss, ['forward'], ['dodge']); // roll through, behind him
      if (e.kind === 'thrust' && left <= DT * 1.5 && m().mode !== 'dodge') return aimed(p, boss, ['right'], ['dodge']);
      return aimed(p, boss, [...keep, ...(dist > 3.6 ? (['forward'] as Action[]) : dist < 2.6 ? (['back'] as Action[]) : [])]);
    }
    // 3. punish windows: recover / stagger / wall stun / roar (he cannot interrupt any of them)
    const window = boss.currentState();
    const open = window === 'recover' || window === 'stagger' || window === 'stun' || (bot.punish === 'all' && window === 'roar');
    const rem = (1 - v.animProgress) * (window === 'stagger' ? SHOGUN.staggerTime : window === 'stun' ? SHOGUN.thrust.wallStun : window === 'roar' ? SHOGUN.roarTime : 0.9);
    const behind = Math.abs(((yawToward(boss.pos, p.pos) - boss.yaw + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) > (110 * Math.PI) / 180;
    if (open || (bot.punish === 'all' && behind)) {
      if (dist > 2.3) return aimed(p, boss, [...keep, 'forward']);
      if (holdAttack > 0) {
        holdAttack += DT;
        if (holdAttack >= 1.0 || rem < 0.6) {
          holdAttack = 0;
          return aimed(p, boss, []); // release → spin
        }
        return aimed(p, boss, ['attack']);
      }
      if ((window === 'stagger' || window === 'stun') && rem >= 1.55) {
        holdAttack = DT;
        return aimed(p, boss, ['attack'], ['attack']); // charge spin (55 poise, 40 dmg at full)
      }
      if (n - lastAttack >= 9) {
        lastAttack = n;
        return aimed(p, boss, ['attack'], ['attack']); // swipe combo
      }
      return aimed(p, boss, keep);
    }
    holdAttack = 0;
    // 4. neutral: hover at 2.6–3.6 m in front of him (he attacks; we answer and punish)
    return aimed(p, boss, [...keep, ...(dist > 3.6 ? (['forward'] as Action[]) : dist < 2.6 ? (['back'] as Action[]) : [])]);
  };
  boss.notice(h.ctx(), p.pos, 'boss');
  const byState: Record<string, number> = {};
  let staggers = 0;
  let prevState = boss.currentState();
  h.sim.events.on('hit', (e) => {
    if (e.attackerId !== p.id) return;
    const k = `${boss.currentState()}/${e.kind}`;
    byState[k] = (byState[k] ?? 0) + e.damage;
  });
  let t = 0;
  for (let k = 0; k < Math.round(bot.maxTime / DT) && boss.alive() && p.alive(); k++) {
    h.sim.step(policy(), DT);
    t += DT;
    if (boss.currentState() === 'stagger' && prevState !== 'stagger') staggers++;
    prevState = boss.currentState();
  }
  for (const k of Object.keys(byState)) byState[k] = Math.round(byState[k]);
  const tally = h.events('enemyTelegraph').reduce<Record<string, number>>((acc, e) => ((acc[e.kind] = (acc[e.kind] ?? 0) + 1), acc), {});
  return { hitsTaken, t, killed: !boss.alive(), bossHp: boss.hp(), playerHp: p.hp(), damageTaken, respawns: h.events('playerRespawn').length, hits: h.events('hit').filter((e) => e.attackerId === p.id).length, byState, staggers, tally };
}

describe('measurements (real player + combat kit)', () => {
  it('shuriken-only from the south wall top (a safe perch outside the courtyard): ≥ 5 minutes to kill', () => {
    const level = makeTestLevel();
    const sim = new Sim(level);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: -8, y: 8.02, z: 150.75 }, yaw: 0, combat: kit.combat }); // placed on the perch
    sim.add(player);
    spawnEnemies(level, { shogun: createShogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    const boss = sim.actors.find(isBossActor) as unknown as Shogun;
    let t = 0;
    let thrown = 0;
    sim.events.on('throw', () => thrown++);
    for (let n = 0; n < Math.round(1200 / DT) && boss.alive(); n++) {
      sim.step(aimed(player, boss, [], n % 6 === 0 ? ['throw'] : []), DT);
      t += DT;
    }
    console.log(`[measure] shuriken perch: ${boss.alive() ? `alive after ${t.toFixed(0)} s (hp ${boss.hp().toFixed(0)})` : `killed in ${t.toFixed(0)} s`}, ${thrown} shurikens, player hp ${player.hp()}`);
    expect(thrown).toBeGreaterThan(0); // shurikens really were thrown…
    expect(boss.alive()).toBe(false); // …and they really kill him (the measurement is a time, not a timeout)
    expect(player.hp()).toBe(PLAYER.maxHp); // the perch is safe…
    expect(t).toBeGreaterThanOrEqual(300); // …but slow: the design rule is ≥ 5 minutes for shurikens only
  }, 60_000);

  it('scripted perfect fight in the courtyard: he dies and the bot takes no damage', () => {
    const r = goodFight();
    console.log(`[measure] perfect fight: ${r.killed ? `killed in ${r.t.toFixed(1)} s` : `boss alive after ${r.t.toFixed(1)} s (hp ${r.bossHp.toFixed(0)})`}; damage taken ${r.damageTaken}; ${r.hits} hits; poise breaks ${r.staggers}; damage by boss state / hit kind ${JSON.stringify(r.byState)}; telegraphs ${JSON.stringify(r.tally)}`);
    expect(r.killed).toBe(true);
    expect(r.damageTaken).toBe(0); // every attack has an answer the bot executes
  }, 60_000);
});

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const a = [...xs].sort((x, y) => x - y);
  return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
};

/** MEASURE=1 in the environment (read without Node typings: the project has none). */
const MEASURE = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.MEASURE;

describe.runIf(MEASURE)('exploratory measurements (MEASURE=1)', () => {
  it('perfect fight with candidate SHOGUN numbers (live-read values only; restored afterwards)', () => {
    const S = SHOGUN as unknown as { hp: number; damageTakenMul: number; poise: number };
    const saved = { hp: S.hp, damageTakenMul: S.damageTakenMul, poise: S.poise };
    const variants = [
      { hp: 320, damageTakenMul: 0.5, poise: 100 },
      { hp: 480, damageTakenMul: 0.35, poise: 140 },
      { hp: 560, damageTakenMul: 0.3, poise: 150 },
      { hp: 640, damageTakenMul: 0.3, poise: 160 },
    ];
    try {
      for (const v of variants) {
        Object.assign(S, v);
        const r = goodFight();
        console.log(`[measure] variant hp ${v.hp} / damageTakenMul ${v.damageTakenMul} / poise ${v.poise}: ${r.killed ? `killed in ${r.t.toFixed(1)} s` : `alive after ${r.t.toFixed(0)} s`}, poise breaks ${r.staggers}, damage taken ${r.damageTaken}`);
      }
    } finally {
      Object.assign(S, saved);
    }
    expect(SHOGUN.hp).toBe(saved.hp);
  }, 120_000);

  it('"decent human" bot, 100 seeds (0.30 s ± 50 ms reactions, 25 % missed telegraphs, punishes recover / stagger / stun only); also with thrust damage 1', () => {
    const T = ATTACKS.thrust as unknown as { damage: number };
    const SL = ATTACKS.slam as unknown as { damage: number };
    const saved = T.damage;
    const savedSlam = SL.damage;
    try {
      for (const [thrustDamage, slamDamage] of [
        [saved, savedSlam],
        [1, savedSlam],
        [saved, 1],
      ]) {
        T.damage = thrustDamage;
        SL.damage = slamDamage;
        const wins: number[] = [];
        const deaths: number[] = [];
        let damage = 0;
        let timeouts = 0;
        const teleTotal: Record<string, number> = {};
        const dmgBy: Record<string, number> = {};
        for (let seed = 1; seed <= 100; seed++) {
          const r = goodFight(HUMAN(seed));
          damage += r.damageTaken;
          for (const [k, v] of Object.entries(r.tally)) teleTotal[k] = (teleTotal[k] ?? 0) + v;
          for (const x of r.hitsTaken) {
            const k = x.split('@')[0];
            dmgBy[k] = (dmgBy[k] ?? 0) + Number(x.split('dmg ')[1].split(' ')[0]);
          }
          if (r.killed) wins.push(r.t);
          else if (r.playerHp <= 0) deaths.push(r.t);
          else timeouts++;
        }
        console.log(`[measure] human bot (hp ${SHOGUN.hp}, damageTakenMul ${SHOGUN.damageTakenMul}, poise ${SHOGUN.poise}, shuriken ×${SHOGUN.shurikenTakenMul}, damage sweep ${ATTACKS.sweep.damage} / slam ${ATTACKS.slam.damage} / ring ${SHOGUN.slam.waveDamage} / thrust ${thrustDamage} / anti-air ${ATTACKS.upSlash.damage}, slam recover ${ATTACKS.slam.recover}, chain ${SHOGUN.sweep.chainTelegraph}): wins ${wins.length}/100, median winning TTK ${median(wins).toFixed(1)} s, median death time ${median(deaths).toFixed(1)} s, timeouts ${timeouts}, cumulative damage taken ${damage} (${(damage / 100).toFixed(2)} per fight); telegraphs ${JSON.stringify(teleTotal)}; damage taken by last telegraph kind ${JSON.stringify(dmgBy)}`);
      }
    } finally {
      T.damage = saved;
      SL.damage = savedSlam;
    }
    expect(ATTACKS.thrust.damage).toBe(saved);
    expect(ATTACKS.slam.damage).toBe(savedSlam);
  }, 600_000);
});

// Measurements with the REAL player + combat kit (test-only imports of player/ and combat/):
//   1. shuriken-only kill from a safe perch (south wall top of the test range fort, outside the courtyard volume);
//   2. time-to-kill for a scripted "good" fight (dodge every attack by its answer, punish recoveries / staggers).
// The numbers are logged (console) and bounded so a tuning change that breaks the design targets is noticed.
import { describe, expect, it } from 'vitest';
import type { Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Action } from '../../core/contract';
import { distXZ, norm3, sub3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { createPlayer } from '../player';
import { isBossActor, spawnEnemies } from '../shared/enemy';
import { chestOf, yawToward } from '../shared/targeting';
import { MOVE, SHOGUN } from '../shared/tuning';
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

/** One scripted 'good' fight (frame-perfect answers, punishes every opening) with the real player + kit. */
function goodFight() {
    const kit = createCombatKit();
  const h = harness({ player: { x: 0, y: 0, z: 1.5 }, makePlayer: (spawn) => createPlayer({ spawn, yaw: 0, combat: kit.combat }) });
  const p = h.player;
  const boss = h.boss;
  const m = () => p.motor;
  let holdAttack = 0; // > 0: holding attack for a charge spin (seconds held)
  let lastAttack = -1;
  let n = 0;
  const tele = () => h.events('enemyTelegraph').at(-1);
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
    // 1. shockwave rings: jump them
    for (const r of d.rings) {
      const gap = distXZ(p.pos, r.center) - 0.35 - r.radius - r.thickness / 2;
      if (gap > 0 && gap < SHOGUN.slam.waveSpeed * 0.1 && m().grounded) return aimed(p, boss, ['jump'], ['jump']);
    }
    // 2. telegraphs: the answer from the plan's table, at the last moment
    if (v.anim === 'windup') {
      holdAttack = 0;
      const e = tele()!;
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
    const open = window === 'recover' || window === 'stagger' || window === 'stun' || window === 'roar';
    const rem = (1 - v.animProgress) * (window === 'stagger' ? SHOGUN.staggerTime : window === 'stun' ? SHOGUN.thrust.wallStun : window === 'roar' ? SHOGUN.roarTime : 0.9);
    const behind = Math.abs(((yawToward(boss.pos, p.pos) - boss.yaw + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) > (110 * Math.PI) / 180;
    if (open || behind) {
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
  for (let k = 0; k < Math.round(400 / DT) && boss.alive() && p.alive(); k++) {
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
  it('shuriken-only from the south wall top (a safe perch outside the courtyard): time to kill', () => {
    const level = makeTestLevel();
    const sim = new Sim(level);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: { x: -8, y: 8.02, z: 150.75 }, yaw: 0, combat: kit.combat });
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
    expect(player.hp()).toBe(5); // the perch is safe…
    expect(t).toBeGreaterThanOrEqual(300); // …but slow: the design rule is ≥ 5 minutes for shurikens only
  }, 60_000);

  it('scripted good fight in the courtyard: time to kill', () => {
    const r = goodFight();
    console.log(`[measure] good fight: ${r.killed ? `killed in ${r.t.toFixed(1)} s` : `boss alive after ${r.t.toFixed(1)} s (hp ${r.bossHp.toFixed(0)})`}; player hp ${r.playerHp} (damage taken ${r.damageTaken}, respawns ${r.respawns}); ${r.hits} hits; poise breaks ${r.staggers}; damage by boss state / hit kind ${JSON.stringify(r.byState)}; telegraphs ${JSON.stringify(r.tally)}`);
    expect(r.killed).toBe(true);
    expect(r.damageTaken).toBe(0); // every attack has an answer the bot executes
  }, 60_000);

  it('the same fight with candidate SHOGUN numbers (live-read values only; restored afterwards)', () => {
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
        expect(r.killed && r.damageTaken === 0).toBe(true);
        console.log(`[measure] variant hp ${v.hp} / damageTakenMul ${v.damageTakenMul} / poise ${v.poise}: ${r.killed ? `killed in ${r.t.toFixed(1)} s` : `alive after ${r.t.toFixed(0)} s`}, poise breaks ${r.staggers}, damage taken ${r.damageTaken} ${JSON.stringify(r.hitsTaken)}`);
      }
    } finally {
      Object.assign(S, saved);
    }
    expect(SHOGUN.hp).toBe(saved.hp);
  }, 120_000);
});

// THE TWO STAGES (the user: "a two stage boss, where if you clear the first half of the health (which is beefier than the
// other bosses) you crack his armor and he plays more fast and aggressive"). Stage 1 armoured (its own pool; his fire from
// 60 % of it), THE ARMOUR BREAK (a kneel, then his roar), stage 2 cracked (its own pool, poise 90, the Bandit King's rage
// as his baseline: full tells, a tighter tempo, a second rush, no counter from light hits).
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { deliverHit, makeHit } from '../../shared/damage';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, setup, templeHall, type World, pastPostRoar } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
const S = MASTER_AI.stages;
const R = MASTER_AI.rage;
type Priv = {
  debugSetPhase(c: unknown, p: number): void;
  debugStartAttack(k: string, c: unknown): boolean;
  stageNow(): 1 | 2;
  state: string;
  phase: number;
  poise: number;
  cooldown: number;
  inkBeads(): number;
  takeInkBead(): boolean;
  health: { hp: number; max: number };
};
const priv = (w: World) => w.master as unknown as Priv;
const hit = (w: World, spec: { damage: number; poise?: number; heavy?: boolean }) =>
  deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'swipe' as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? 0, heavy: spec.heavy ?? false, knockback: 0 }));
const cracked = (w: World) => (w.master.view() as { armourCracked?: boolean }).armourCracked === true;
function fight(playerAt = at(0, 0, -6)) {
  const w = setup(playerAt, masterSpawn(at(0, 0, 6)), templeHall());
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  return w;
}
/** Drop stage 1's pool to `left` HP and land one hit of `dmg` raw damage. */
function breakWith(w: World, left: number, dmg: number) {
  priv(w).health.hp = left;
  return hit(w, { damage: dmg });
}
function until(w: World, pred: () => boolean, s: number): number {
  const t0 = w.sim.time;
  for (let i = 0; i < steps(s); i++) {
    if (pred()) return w.sim.time - t0;
    w.step();
  }
  return pred() ? w.sim.time - t0 : Infinity;
}

describe('the two-stage Shogun', () => {
  it(`stage 1 is its own pool (${S.pools[0]} HP); his fire (phase 2) from ${S.fireAt * 100} % of it; the view's hp / maxHp are the current stage's pool`, () => {
    const w = fight();
    expect(priv(w).stageNow()).toBe(1);
    expect(w.master.hp()).toBe(S.pools[0]);
    expect(w.master.maxHp()).toBe(S.pools[0]);
    expect(w.master.view().maxHp).toBe(S.pools[0]);
    hit(w, { damage: S.pools[0] * (1 - S.fireAt) - 1 });
    expect(priv(w).phase).toBe(1);
    hit(w, { damage: 2 });
    expect(priv(w).phase).toBe(2);
    expect(cracked(w)).toBe(false);
  });

  it('THE BREAK: the hit that empties stage 1 kills nothing and carries nothing over; `armourCracked` and `bossPhase` 3 on that tick; a 2.5 s exposed kneel (hits capped at 15 % of the new pool), then the roar (untouchable), then his first attack ≥ 1.0 s later with its full tell', () => {
    const w = fight();
    const r = breakWith(w, 10, 200);
    const tBreak = w.sim.time;
    expect(r.killed).toBe(false);
    expect(w.master.alive()).toBe(true);
    expect(priv(w).stageNow()).toBe(2);
    expect(w.master.hp()).toBe(S.pools[1]); // (nothing carried over)
    expect(cracked(w)).toBe(true);
    expect(priv(w).state).toBe('stagger');
    expect(w.master.view().exposed).toBe(true);
    // the break tick's view is consistent: on the tick the flag first reads true, the kneel's anim and progress 0
    expect(w.master.view().anim).toBe('stagger');
    expect(w.master.view().animProgress).toBe(0);
    const ph = w.events('bossPhase', (p) => p.enemyId === MASTER_ID && p.phase === 3);
    expect(ph.length).toBe(1);
    // the kneel: hits land on stage 2's pool, capped at kneelCapFrac of it in all
    for (let i = 0; i < 6; i++) {
      hit(w, { damage: 40 });
      w.step();
    }
    const dealt = S.pools[1] - w.master.hp();
    console.log(`[stages] kneel: ${dealt.toFixed(1)} HP dealt (cap ${(S.kneelCapFrac * S.pools[1]).toFixed(1)})`);
    expect(dealt).toBeLessThanOrEqual(S.kneelCapFrac * S.pools[1] + 1e-6);
    expect(dealt).toBeGreaterThan(S.kneelCapFrac * S.pools[1] - 1e-6);
    until(w, () => priv(w).state !== 'stagger', 4);
    expect(priv(w).state).toBe('roar');
    console.log(`[stages] kneel ${(w.sim.time - tBreak).toFixed(2)} s`);
    expect(w.sim.time - tBreak).toBeGreaterThanOrEqual(S.breakKneel - FIXED_DT - 1e-9);
    expect(w.sim.time - tBreak).toBeLessThanOrEqual(S.breakKneel + 2 * FIXED_DT);
    const before = w.master.hp();
    hit(w, { damage: 30 });
    expect(w.master.hp()).toBe(before); // (the roar: untouchable)
    until(w, () => priv(w).state !== 'roar', 3);
    const tRoarEnd = w.sim.time;
    const first = until(w, () => /Windup$|^levitate$|^stepVanish$|^counterStep$|^foot$/.test(priv(w).state), 6);
    console.log(`[stages] first action after the roar: ${priv(w).state} at +${first.toFixed(2)} s`);
    expect(w.sim.time - tRoarEnd).toBeGreaterThanOrEqual(S.firstAttack - FIXED_DT - 1e-9);
  });

  it('nothing of his lands during the break beat: an attack in progress, his bolts and his patches end on the break tick', () => {
    const w = setup(at(0, 0, 3.4), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    expect(priv(w).debugStartAttack('chain', w.ctx())).toBe(true);
    w.run(M.chain.telegraph - 0.1);
    breakWith(w, 5, 50);
    const tBreak = w.sim.time;
    w.run(S.breakKneel + MASTER_AI.roarTime + 0.2);
    const hits = w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id && (p.damage as number) > 0).filter((e) => e.time >= tBreak);
    expect(hits.length).toBe(0);
  });

  it(`stage 2: poise ${S.poise2}; a poise break staggers him ${R.breakStagger} s and he stays cracked and raging; two light hits still draw his counter (V14)`, () => {
    const w = fight(at(0, 0, 4.2));
    breakWith(w, 1, 10);
    until(w, () => priv(w).state === 'idle', 6);
    expect(priv(w).poise).toBe(S.poise2);
    w.run(S.firstAttack + 0.05); // (the post-roar second: nothing of his starts in it, his counter included — finalfix.test)
    priv(w).cooldown = 5;
    hit(w, { damage: 1 });
    w.step();
    hit(w, { damage: 1 });
    expect(until(w, () => priv(w).state === 'counterStep' || priv(w).state === 'counterWindup', 0.3)).toBeLessThan(0.3);
    until(w, () => priv(w).state === 'idle' || priv(w).state === 'recover', 3);
    hit(w, { damage: 1, poise: S.poise2 + 5, heavy: true });
    expect(priv(w).state).toBe('stagger');
    const len = until(w, () => priv(w).state !== 'stagger', 4);
    expect(len).toBeGreaterThanOrEqual(R.breakStagger - FIXED_DT - 1e-9);
    expect(len).toBeLessThanOrEqual(R.breakStagger + 2 * FIXED_DT);
    expect(priv(w).stageNow()).toBe(2);
    expect(cracked(w)).toBe(true);
  });

  it('stage 2: every tell at full length; a rush is followed by a second rush 0.25 s after it ends, with its own full tell', () => {
    const w = fight(at(0, 0, -6));
    breakWith(w, 1, 10);
    until(w, () => priv(w).state === 'idle', 6);
    pastPostRoar(w);
    expect(priv(w).debugStartAttack('rush', w.ctx())).toBe(true);
    const windups: { start: number; len: number }[] = [];
    let rushEnd = -1;
    let prev = priv(w).state;
    let start = w.sim.time;
    for (let i = 0; i < steps(5) && windups.length < 2; i++) {
      w.step();
      const s = priv(w).state;
      if (s === 'rushWindup' && prev !== 'rushWindup') start = w.sim.time;
      if (s !== 'rushWindup' && prev === 'rushWindup') windups.push({ start, len: w.sim.time - start });
      if (s !== 'rush' && prev === 'rush' && rushEnd < 0) rushEnd = w.sim.time;
      prev = s;
      if (s === 'recover' && windups.length === 1) w.player.pos.z = w.master.pos.z - 7;
    }
    expect(windups.length).toBe(2);
    for (const x of windups) expect(x.len).toBeGreaterThanOrEqual(M.rush.telegraph - FIXED_DT - 1e-9);
    expect(windups[1].start - rushEnd).toBeGreaterThanOrEqual(R.secondRushPause - FIXED_DT - 1e-9);
    expect(windups[1].start - rushEnd).toBeLessThanOrEqual(R.secondRushPause + 2 * FIXED_DT);
    expect(priv(w).debugStartAttack('chain', w.ctx())).toBe(true);
    expect(until(w, () => priv(w).state !== 'chainWindup', 2)).toBeGreaterThanOrEqual(M.chain.telegraph - FIXED_DT - 1e-9);
  });

  it('the published stagger progress spans the stagger actually running: the kneel 0 → 1 across its full 2.5 s (< 1 at 2.4 s, 1 on its last tick); a stage-1 stagger across 1.8 s', () => {
    const w = fight();
    breakWith(w, 1, 10);
    const prog: number[] = [];
    while (priv(w).state === 'stagger') {
      prog.push(w.master.view().animProgress ?? -1);
      w.step();
    }
    const at24 = prog[Math.round(2.4 / FIXED_DT)];
    console.log(`[stages] kneel progress: ${prog.length} ticks, at 2.4 s ${at24.toFixed(3)}, last ${prog[prog.length - 1].toFixed(3)}`);
    expect(at24).toBeLessThan(1);
    expect(prog[prog.length - 1]).toBeCloseTo(1, 1);
    const w1 = fight();
    hit(w1, { damage: 1, poise: M.poise + 5, heavy: true });
    expect(priv(w1).state).toBe('stagger');
    const p1: number[] = [];
    while (priv(w1).state === 'stagger') {
      p1.push(w1.master.view().animProgress ?? -1);
      w1.step();
    }
    expect(p1.length * FIXED_DT).toBeCloseTo(M.staggerTime, 1);
    expect(p1[Math.round((M.staggerTime - 0.1) / FIXED_DT)]).toBeLessThan(1);
  });

  it('a reset is a fresh fight: stage 1, its pool full, the armour whole', () => {
    const w = fight();
    breakWith(w, 1, 10);
    expect(cracked(w)).toBe(true);
    (w.master as unknown as { disengage(c: unknown): void }).disengage(w.ctx());
    expect(priv(w).stageNow()).toBe(1);
    expect(w.master.hp()).toBe(S.pools[0]);
    expect(w.master.maxHp()).toBe(S.pools[0]);
    expect(cracked(w)).toBe(false);
  });

  it('`debugHp` (test builds) is the TOTAL of his two pools, split in their proportion', () => {
    const spawn = { ...masterSpawn(at(0, 0, 6)), debugHp: 68 };
    const w = setup(at(0, 0, -6), spawn, templeHall());
    w.run(0.05);
    expect(w.master.maxHp()).toBeCloseTo((68 * S.pools[0]) / (S.pools[0] + S.pools[1]), 6);
    engage(w);
    breakWith(w, 1, 10);
    expect(w.master.maxHp()).toBeCloseTo((68 * S.pools[1]) / (S.pools[0] + S.pools[1]), 6);
  });

  it('one bead per stage, at half of its pool; the armour break\'s kneel is a break the player caused (a held bead can be taken there)', () => {
    const w = fight();
    expect(priv(w).inkBeads()).toBe(0);
    priv(w).health.hp = S.pools[0] * 0.49;
    expect(priv(w).inkBeads()).toBe(1);
    breakWith(w, 1, 10); // (the kneel)
    expect(priv(w).inkBeads()).toBe(1);
    expect(priv(w).takeInkBead()).toBe(true);
    expect(priv(w).inkBeads()).toBe(0);
    priv(w).health.hp = S.pools[1] * 0.49;
    expect(priv(w).inkBeads()).toBe(1);
  });
});

// THE STRING (the Lead's rule: a string is a read only if every cut in it can be answered by a player who answered the
// one before): in stage 2 his shadow step is a vanish with phantom echoes; his reappear point is chosen LATE and his own
// cut goes active MASTER_AI.stage2.hisCutAfter (= the motor's dodgeCooldown + 0.1 s) after the last echo's; below half
// his stage-2 pool there are three echoes and a step on every combo. Pinned:
//  - the gaps in ticks: 18 / 42 above half, 18 / 19 / 42 below it;
//  - every gap before HIS cut ≥ MOVE.dodgeCooldown + 0.1 s, read from the motor's tuning (a change to the roll re-fails it);
//  - the third echo and the every-combo step only below half;
//  - no echo and no cut of his inside the post-roar second;
//  - the ward and cleanup rules hold with three echoes.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3 } from '../../../core/math';
import { makeHit } from '../../shared/damage';
import { MOVE, SHOGUN_MASTER as M } from '../../shared/tuning';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, pastPostRoar, setup, templeHall, type World } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const echoes = (w: World) => w.sim.actors.filter((a) => (a.view() as { summonedBy?: number }).summonedBy === MASTER_ID);
function cracked(opts: { low?: boolean; level?: ReturnType<typeof templeHall>; player?: ReturnType<typeof at> } = {}) {
  const w = setup(opts.player ?? at(0, 0, 2), masterSpawn(), opts.level ?? templeHall());
  (w.player as B).receiveHit = () => ({ applied: true, damage: 0, killed: false });
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  const b = w.master as B;
  b.debugSetPhase(w.ctx(), 3);
  for (let i = 0; i < 400 && !(b.state === 'idle' && !b.breaking); i++) w.step();
  pastPostRoar(w);
  if (opts.low) b.health.hp = (MASTER_AI.stage2.lowBelow - 0.1) * b.health.max;
  b.cooldown = 0;
  return { w, b };
}
function string(low: boolean) {
  const { w, b } = cracked({ low });
  const t0 = w.sim.time;
  expect(b.debugStartAttack('step', w.ctx())).toBe(true);
  let most = 0;
  for (let i = 0; i < 180; i++) {
    w.step(emptyInput());
    most = Math.max(most, echoes(w).length);
  }
  const sw = w.events('swipe').filter((e) => e.time >= t0);
  const firstHis = sw.findIndex((e) => e.p.ownerId === MASTER_ID);
  const ticks = sw.slice(0, firstHis + 1).map((e) => Math.round((e.time - t0) / DT));
  return { ticks, gaps: ticks.slice(1).map((t, i) => t - ticks[i]), most, his: firstHis };
}

describe('the string (stage 2)', () => {
  it('gaps in ticks: 18 / 42 above half his stage-2 pool, 18 / 19 / 42 below it; his cut last', () => {
    const hi = string(false);
    const lo = string(true);
    console.log(`[string] above half: ${hi.most} echoes, swipes at ${hi.ticks.join(', ')} (gaps ${hi.gaps.join(' / ')}) · below half: ${lo.most} echoes, swipes at ${lo.ticks.join(', ')} (gaps ${lo.gaps.join(' / ')})`);
    expect(hi.most).toBe(MASTER_AI.stage2.echoes);
    expect(lo.most).toBe(MASTER_AI.stage2.echoesLow);
    expect(hi.gaps).toEqual([18, 42]);
    expect(lo.gaps).toEqual([18, 19, 42]);
    expect(hi.his).toBe(2);
    expect(lo.his).toBe(3);
  });

  it("every gap before HIS cut ≥ the motor's dodgeCooldown + 0.1 s (read from MOVE): a player who rolled the last echo can roll his cut", () => {
    const need = Math.ceil((MOVE.dodgeCooldown + 0.1) / DT - 1e-9);
    for (const low of [false, true]) {
      const s = string(low);
      const beforeHis = s.gaps[s.gaps.length - 1];
      expect(beforeHis, `low ${low}`).toBeGreaterThanOrEqual(need);
    }
    expect(MASTER_AI.stage2.hisCutAfter).toBeCloseTo(MOVE.dodgeCooldown + 0.1, 9);
    expect(M.step.tell).toBe(0.45); // (his step tell as tuned — the 0.5 the Lead first wrote was not the tuning)
  });

  it('the third echo and the every-combo step only below half his stage-2 pool; stage 1 keeps its cadence', () => {
    const { w, b } = cracked();
    const rows: string[] = [];
    for (const frac of [1, 0.6, MASTER_AI.stage2.lowBelow + 0.01, MASTER_AI.stage2.lowBelow, 0.2]) {
      b.health.hp = frac * b.health.max;
      rows.push(`${frac}: every ${b.stepEveryNow()}`);
      expect(b.stepEveryNow(), `stage 2 at ${frac}`).toBe(frac <= MASTER_AI.stage2.lowBelow ? MASTER_AI.stage2.stepEveryNthLow : MASTER_AI.stage2.stepEveryNth);
    }
    const s1 = setup(at(0, 0, 2), masterSpawn(), templeHall());
    s1.run(0.05);
    engage(s1);
    (s1.master as B).health.hp = 0.2 * (s1.master as B).health.max;
    expect((s1.master as B).stepEveryNow()).toBe(M.step.everyNthCombo);
    console.log(`[string] stage-2 step cadence by health fraction — ${rows.join(' · ')}; stage 1 every ${M.step.everyNthCombo}`);
    void w;
  });

  it('no echo and no cut of his inside the post-roar second, whatever asks for a step', () => {
    const w = setup(at(0, 0, 2), masterSpawn(), templeHall());
    (w.player as B).receiveHit = () => ({ applied: true, damage: 0, killed: false });
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    const b = w.master as B;
    b.health.hp = 1;
    b.receiveHit(makeHit(w.player, b, { kind: 'swipe', heavy: false, damage: 200, knockback: 0 }), w.ctx());
    for (let i = 0; i < 400 && b.breaking; i++) w.step();
    const t0 = w.sim.time;
    let most = 0;
    for (let i = 0; i < 240 && b.startsLocked(); i++) {
      b.debugStartAttack('step', w.ctx());
      w.step(emptyInput());
      most = Math.max(most, echoes(w).length);
    }
    const his = w.events('swipe').filter((e) => e.time >= t0 && e.p.ownerId === MASTER_ID).length;
    console.log(`[string] in the post-roar second: echoes at most ${most}, swipes of his ${his}`);
    expect(most).toBe(0);
    expect(his).toBe(0);
  });

  it('three echoes keep ≥ 1 m from a boss ward; a blocked portal removes all three at once (no echo swipe after it)', () => {
    const lvl = templeHall();
    const fort = lvl.forts[0];
    const wards = [box3(-3.1, 0, -10, -2.7, 14, 10)]; // (2.7 m to the player's side: it refuses that side's nearest spots, leaving three valid)
    lvl.forts[0] = { ...fort, wards } as typeof fort;
    const { w, b } = cracked({ low: true, level: lvl });
    expect(b.debugStartAttack('step', w.ctx())).toBe(true);
    let most = 0;
    let minD = Infinity;
    for (let i = 0; i < 30; i++) {
      w.step();
      most = Math.max(most, echoes(w).length);
      for (const e of echoes(w)) for (const q of wards) minD = Math.min(minD, Math.hypot(Math.max(q.min.x - e.pos.x, 0, e.pos.x - q.max.x), Math.max(q.min.z - e.pos.z, 0, e.pos.z - q.max.z)));
    }
    expect(most).toBe(3);
    expect(minD).toBeGreaterThanOrEqual(1 - 1e-6);
    // a vanish cancelled mid-string (limbo: the path a blocked portal takes) removes all three at once
    expect(echoes(w).length).toBe(3);
    const three = echoes(w);
    b.enterLimbo(w.ctx());
    const t1 = w.sim.time;
    const aliveNow = three.filter((e) => e.alive()).length; // (removed on this tick; the sim drops them on its next step)
    w.step();
    const left = echoes(w).length;
    for (let i = 0; i < 120; i++) w.step();
    const after = w.events('swipe').filter((e) => e.time > t1 - 1e-9 && e.p.ownerId !== MASTER_ID).length;
    console.log(`[string] three echoes: nearest a ward ${minD.toFixed(2)} m; cancelled to limbo → alive on that tick ${aliveNow}, left a step later ${left}, echo swipes after it ${after}`);
    expect(aliveNow).toBe(0);
    expect(left).toBe(0);
    expect(after).toBe(0);
    expect(echoes(w).length).toBe(0);
  });
});

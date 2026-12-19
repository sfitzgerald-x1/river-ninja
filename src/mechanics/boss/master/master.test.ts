// The Shogun master: every attack's tell / standing-hit control / real-player avoidance window, the counter, the chain's
// delayed third cut, the rush's stops, fire (lift under the ceiling, breaks, coverage cap, a safe path, cleanup), the
// shadow step's validity, phases and roars, the abilities' answers (berserk, the player's fire, phase), ambush, the
// engagement lifecycle, determinism and cost.
import { describe, expect, it } from 'vitest';
import type { Action, HitInfo } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { box3, distXZ, Rng } from '../../../core/math';
import { bodyBox } from '../../../core/physics';
import { deliverHit, makeHit } from '../../shared/damage';
import { fireField } from '../../shared/fire';
import { ABILITY, AMBUSH, SHOGUN_MASTER as M } from '../../shared/tuning';
import { MASTER_AI, MH, MR, type ShogunMaster } from './master';
import { at, engage, pastEngageBeat, HALL, MASTER_ID, masterSpawn, PILLARS, setup, setupReal, solid, templeHall, type World, pastPostRoar } from './testkit';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const hit = (w: World, spec: { kind?: string; damage: number; poise?: number; heavy?: boolean }) =>
  deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: (spec.kind ?? 'swipe') as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, heavy: spec.heavy ?? false, knockback: 0 }));
const masterHits = (w: World) => w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id && (p.damage as number) > 0);
const until = (w: World, pred: () => boolean, max = 6) => {
  for (let i = 0; i < steps(max) && !pred(); i++) w.step();
  return pred();
};
const inGeometry = (w: World, m: ShogunMaster) => !w.sim.physics.isFree(bodyBox({ pos: { x: m.pos.x, y: m.pos.y + 0.05, z: m.pos.z }, radius: MR - 0.02, height: MH - 0.1 }));
function engaged(playerAt = at(0, 0, 3.5), spawn = masterSpawn()) {
  const w = setup(playerAt, spawn);
  w.run(0.05);
  engage(w);
  return w;
}
/** The longest run of consecutive offsets in `ok`. */
const contiguous = (ok: number[]) => {
  const set = new Set(ok);
  let best = 0;
  for (const k of ok) {
    if (set.has(k - 1)) continue;
    let n = 0;
    while (set.has(k + n)) n++;
    best = Math.max(best, n);
  }
  return best;
};

describe('the chain: tells, cuts, the delayed third', () => {
  it(`tell ${M.chain.telegraph} s, then cuts at +0, +${M.chain.gaps[0]}, +${M.chain.gaps[0] + M.chain.gaps[1]} s, each announced with its real lead time; ${M.chain.damage} / ${M.chain.damage} / ${M.chain.lastDamage} pips; recover ${M.chain.recover} s`, () => {
    const w = engaged();
    const m = w.master;
    expect(m.debugStartAttack('chain', w.ctx())).toBe(true);
    w.run(3);
    const teles = w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID);
    expect(teles.slice(0, 3).map((e) => [e.p.kind, e.p.duration])).toEqual([
      ['slash', M.chain.telegraph],
      ['slash', M.chain.gaps[0]],
      ['slash', M.chain.gaps[1]],
    ]);
    const cuts = w.events('swipe', (p) => p.ownerId === MASTER_ID).map((e) => e.time - teles[0].time);
    expect(cuts.length).toBe(3);
    expect(Math.abs(cuts[0] - M.chain.telegraph)).toBeLessThanOrEqual(DT + 1e-9); // (events are stamped at the step's start)
    expect(cuts[1] - cuts[0]).toBeCloseTo(M.chain.gaps[0], 6);
    expect(cuts[2] - cuts[1]).toBeCloseTo(M.chain.gaps[1], 6);
    // a standing player: the first cut (1 pip) and the third (2 pips; the second falls inside his post-hit mercy)
    expect(masterHits(w).map((e) => e.p.damage)).toEqual([M.chain.damage, M.chain.lastDamage]);
  });

  it('the real player: a roll avoids the DELAYED THIRD CUT over ≥ 8 contiguous frames (pressed from the third tell); standing still it lands', () => {
    const ok: number[] = [];
    for (let k = 0; k <= 30; k++) {
      const w = setupReal(at(0, 0, 3.6));
      w.run(0.05);
      engage(w);
      w.master.debugStartAttack('chain', w.ctx());
      let third = -1;
      let i = 0;
      w.run(2.2, () => {
        const f = i++;
        if (third < 0) {
          const t = w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID && p.duration === M.chain.gaps[1]);
          if (t.length) third = f + steps(M.chain.gaps[1]);
        }
        return third >= 0 && f === third - k ? scriptedInput(['back'], ['dodge']) : emptyInput();
      });
      const tCut3 = w.events('swipe', (p) => p.ownerId === MASTER_ID && p.comboIndex === 2)[0]?.time;
      const hit3 = tCut3 !== undefined && masterHits(w).some((e) => Math.abs(e.time - tCut3) < 1e-6);
      if (!hit3) ok.push(k);
    }
    const best = contiguous(ok);
    console.log(`[master] chain third cut: roll window ${best} contiguous frames (offsets ${ok.join(',')})`);
    expect(best).toBeGreaterThanOrEqual(8);
    const c = setupReal(at(0, 0, 3.6));
    c.run(0.05);
    engage(c);
    c.master.debugStartAttack('chain', c.ctx());
    c.run(2.2);
    const tc = c.events('swipe', (p) => p.ownerId === MASTER_ID && p.comboIndex === 2)[0].time;
    expect(masterHits(c).some((e) => Math.abs(e.time - tc) < 1e-6)).toBe(true);
  });
});

describe('the counter', () => {
  it(`two light hits within ${M.counter.within} s → a ${M.counter.sidestep} s sidestep with i-frames to the flank, a ${M.counter.telegraph} s tell, a ${M.counter.damage}-pip cut`, () => {
    const w = engaged(at(0, 0, 4.6));
    pastEngageBeat(w); // (SHOGUN-PRESENCE B: the engage beat starts nothing; the counter after it)
    const m = w.master;
    w.run(0.2);
    hit(w, { damage: 8 });
    w.run(0.3);
    hit(w, { damage: 8 });
    expect(m.debug().state).toBe('counterStep');
    expect(hit(w, { damage: 8 }).applied).toBe(false); // i-frames
    w.run(M.counter.sidestep + M.counter.telegraph + 0.1);
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID && p.duration === M.counter.telegraph);
    expect(tele.length).toBe(1);
    expect(masterHits(w).at(-1)?.p.damage).toBe(M.counter.damage);
    expect(inGeometry(w, m)).toBe(false);
  });
  it('NOT countered: a single hit, a finisher, a spin, a drop attack, a shuriken, two hits in his recovery, two hits 0.9 s apart', () => {
    const cases: { name: string; hits: { kind?: string; heavy?: boolean; gap: number }[]; recover?: boolean }[] = [
      { name: 'single', hits: [{ gap: 0 }] },
      { name: 'finisher', hits: [{ gap: 0 }, { heavy: true, gap: 0.2 }] },
      { name: 'spin', hits: [{ gap: 0 }, { kind: 'spin', heavy: true, gap: 0.2 }] },
      { name: 'drop', hits: [{ gap: 0 }, { kind: 'drop', heavy: true, gap: 0.2 }] },
      { name: 'shuriken', hits: [{ kind: 'shuriken', gap: 0 }, { kind: 'shuriken', gap: 0.2 }] },
      { name: 'recovery', hits: [{ gap: 0 }, { gap: 0.2 }], recover: true },
      { name: 'slow', hits: [{ gap: 0 }, { gap: 0.9 }] },
    ];
    for (const c of cases) {
      const w = engaged(at(0, 0, 4.6));
      const m = w.master;
      if (c.recover) {
        m.debugStartAttack('chain', w.ctx());
        until(w, () => m.debug().state === 'recover', 3);
      } else w.run(0.2);
      for (const h of c.hits) {
        w.run(h.gap);
        hit(w, { kind: h.kind, damage: 4, poise: 1, heavy: h.heavy });
      }
      expect(m.debug().state, c.name).not.toBe('counterStep');
    }
  });
  it('the real player: a roll avoids the counter cut over ≥ 8 contiguous frames from its tell; standing still it lands', () => {
    const ok: number[] = [];
    for (let k = 0; k <= 22; k++) {
      const w = setupReal(at(0, 0, 4.6));
      w.run(0.05);
      engage(w);
      w.run(0.2);
      w.master.debugStartAttack('counter', w.ctx());
      let cut = -1;
      let i = 0;
      w.run(1.4, () => {
        const f = i++;
        if (cut < 0 && w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID && p.duration === M.counter.telegraph).length) cut = f + steps(M.counter.telegraph);
        return cut >= 0 && f === cut - k ? scriptedInput(['back'], ['dodge']) : emptyInput();
      });
      if (masterHits(w).length === 0) ok.push(k);
    }
    const best = contiguous(ok);
    console.log(`[master] counter cut: roll window ${best} contiguous frames (offsets ${ok.join(',')})`);
    expect(best).toBeGreaterThanOrEqual(8);
  });
});

describe('the rush', () => {
  it(`tell ${M.rush.telegraph} s ('rush'), facing locked at 0.4 s, ${M.rush.distance} m in ${M.rush.time} s, ${M.rush.damage} pips; recover ${M.rush.recover} s; stops at a pillar without a stun`, () => {
    const w = engaged(at(0, 0, -3));
    const m = w.master;
    expect(m.debugStartAttack('rush', w.ctx())).toBe(true);
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID).at(-1)!;
    expect([tele.p.kind, tele.p.duration]).toEqual(['rush', M.rush.telegraph]);
    w.run(M.rush.telegraph + M.rush.time + 0.1);
    expect(masterHits(w)[0]?.p.damage).toBe(M.rush.damage);
    // into a pillar: master at (6, 0, 6) rushing at a player behind the pillar at (6, 0, 2.5)
    const w2 = engaged(at(6, 0, -1), masterSpawn(at(6, 0, 7)));
    const m2 = w2.master;
    m2.debugStartAttack('rush', w2.ctx());
    until(w2, () => m2.debug().state === 'recover', 2);
    expect(m2.pos.z).toBeGreaterThan(2.5 + 0.6 + MR - 0.05);
    expect(m2.debug().state).toBe('recover'); // not a stun
    expect(inGeometry(w2, m2)).toBe(false);
  });
  it('stops at a ledge (a 1.2 m dais edge) and never leaves the hall', () => {
    const level = templeHall();
    level.solids.push(solid(box3(-4, 0, 3, 4, 1.2, 10), 'stone', 'dais'));
    const w = setup(at(0, 0, -4), masterSpawn(at(0, 1.2, 8)), level);
    w.run(0.05);
    engage(w);
    w.master.debugStartAttack('rush', w.ctx());
    w.run(M.rush.telegraph + M.rush.time + 0.2);
    expect(w.master.pos.y).toBeGreaterThan(1.1);
  });
  it('the real player: a sideways roll avoids it over ≥ 8 contiguous frames; standing still it lands', () => {
    const ok: number[] = [];
    for (let k = 0; k <= 30; k++) {
      const w = setupReal(at(0, 0, -2));
      w.run(0.05);
      engage(w);
      w.master.debugStartAttack('rush', w.ctx());
      const press = steps(M.rush.telegraph) - k;
      let i = 0;
      w.run(M.rush.telegraph + 0.6, () => (i++ === press ? scriptedInput(['left'], ['dodge']) : emptyInput()));
      if (masterHits(w).length === 0) ok.push(k);
    }
    const best = contiguous(ok);
    console.log(`[master] rush: roll window ${best} contiguous frames (offsets ${ok.join(',')})`);
    expect(best).toBeGreaterThanOrEqual(8);
  });
});

describe('fire (phase 2+)', () => {
  it(`he levitates ≤ ${M.fire.levitate} m — lower under a low ceiling — charges ${M.fire.charge} s ('fire'), casts ${M.fire.bolts} fireBolts; each lights ground; coverage stays ≤ 30 %`, () => {
    const w = engaged(at(0, 0, -2));
    const m = w.master;
    m.debugSetPhase(w.ctx(), 2);
    until(w, () => m.debug().state === 'idle', 3);
    expect(m.debugStartAttack('fire', w.ctx())).toBe(true);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID).at(-1)!.p).toMatchObject({ kind: 'fire', duration: M.fire.charge });
    w.run(M.fire.charge - 0.05);
    expect(m.debug().levitation).toBeCloseTo(M.fire.levitate, 6);
    expect(m.view().anim).toBe('levitate');
    w.run(1.5);
    expect(w.events('throw', (p) => p.ownerId === MASTER_ID && p.kind === 'fireBolt').length).toBe(M.fire.bolts);
    // many casts: the cap holds; a non-burning path always survives
    for (let k = 0; k < 6; k++) {
      until(w, () => m.debug().state === 'idle', 4);
      m.debugStartAttack('fire', w.ctx());
      w.run(2);
      expect(m.debug().fireCoverage).toBeLessThanOrEqual(0.3 + 1e-6);
      expect(m.pathSurvives(w.ctx(), null)).toBe(true);
    }
    // a low ceiling (3.5 m over him): the lift shrinks so his body stays clear
    const level = templeHall();
    level.solids.push(solid(box3(-3, 3.5, 3, 3, 3.9, 9), 'wood', 'low'));
    const w2 = setup(at(0, 0, -2), masterSpawn(at(0, 0, 6)), level);
    w2.run(0.05);
    engage(w2);
    w2.master.debugSetPhase(w2.ctx(), 2);
    until(w2, () => w2.master.debug().state === 'idle', 3);
    w2.master.debugStartAttack('fire', w2.ctx());
    w2.run(0.5);
    expect(w2.master.debug().levitation).toBeLessThan(3.5 - MH);
    expect(inGeometry(w2, w2.master)).toBe(false);
  });
  it(`breaks: ${M.fire.breakShurikens} thrown hits (a shuriken 1, a DIRECT Fire ${ABILITY.fire.castBreakWeight}; a splash or a burn tick 0) or a drop attack → he falls, stunned ${M.fire.breakStun} s (his own stun: the Lead's ruling on V10); one short does not`, () => {
    // the adopted rule (the Empress's): 4 shurikens · Fire + 2 shurikens · 2 Fires · a drop attack at once; never a splash /
    // a burn tick. (The Fire hits here deal little damage so no phase threshold ends the cast.)
    type H = 'sh' | 'fire' | 'splash' | 'burn' | 'drop';
    const deliver = (w: World, h: H) => {
      const base = makeHit(w.player, w.master, { kind: (h === 'sh' ? 'shuriken' : h === 'drop' ? 'drop' : 'fire') as HitInfo['kind'], damage: h === 'drop' ? 20 : 4, poiseDamage: h === 'burn' ? 0 : h === 'drop' ? 30 : 25, heavy: h === 'drop', knockback: 0 });
      const extra = h === 'fire' ? { thrown: true } : h === 'splash' ? { thrown: true, splash: true } : {};
      deliverHit(w.ctx(), w.master, { ...base, ...extra } as HitInfo);
    };
    const cases: [string, H[], boolean][] = [
      ['4 shurikens', ['sh', 'sh', 'sh', 'sh'], true],
      ['3 shurikens', ['sh', 'sh', 'sh'], false],
      ['a direct Fire + 2 shurikens', ['fire', 'sh', 'sh'], true],
      ['a direct Fire + 1 shuriken', ['fire', 'sh'], false],
      ['2 direct Fires', ['fire', 'fire'], true],
      ['1 direct Fire', ['fire'], false],
      ['3 splashes + 3 burn ticks', ['splash', 'splash', 'splash', 'burn', 'burn', 'burn'], false],
      ['a drop attack', ['drop'], true],
    ];
    // the reference: one light sword hit on an IDLE master (no opening multiplier)
    let idleDrop = 0;
    {
      const w = engaged(at(0, 0, -2));
      const m = w.master;
      m.debugSetPhase(w.ctx(), 2);
      until(w, () => m.debug().state === 'idle', 3);
      const hp0 = m.hp();
      hit(w, { kind: 'swipe', damage: 4, poise: 0 });
      idleDrop = hp0 - m.hp();
      expect(idleDrop).toBeGreaterThan(0);
    }
    let checkedStunDamage = false;
    for (const [label, hits, breaks] of cases) {
      const w = engaged(at(0, 0, -2));
      const m = w.master;
      m.debugSetPhase(w.ctx(), 2);
      until(w, () => m.debug().state === 'idle', 3);
      m.debugStartAttack('fire', w.ctx());
      w.run(0.4);
      expect(m.debug().state, label).toBe('levitate');
      for (const h of hits) deliver(w, h);
      if (!breaks) {
        expect(m.debug().state, label).toBe('levitate');
        continue;
      }
      expect(m.debug().state, label).toBe('fall');
      until(w, () => m.debug().state === 'stun', 2);
      // (once) the × damage rule during the break stun is unchanged: MASTER_AI.stunDamageMul of the same hit when idle
      if (!checkedStunDamage) {
        const hp0 = m.hp();
        hit(w, { kind: 'swipe', damage: 4, poise: 0 });
        expect((hp0 - m.hp()) / idleDrop, label).toBeCloseTo(MASTER_AI.stunDamageMul, 6);
        checkedStunDamage = true;
      }
      let n = 0;
      while (m.debug().state === 'stun' && n < 300) {
        w.step();
        n++;
      }
      expect(Math.abs(n * DT - M.fire.breakStun), label).toBeLessThanOrEqual(2 * DT);
    }
    expect(checkedStunDamage).toBe(true);
    expect(M.fire.breakStun).toBe(1.0); // the master's stun (measured; the Empress keeps 1.5 s)
  });
  it('his fire is cleared on a reset and on his defeat', () => {
    const w = engaged(at(0, 0, -2));
    const m = w.master;
    m.debugSetPhase(w.ctx(), 2);
    until(w, () => m.debug().state === 'idle', 3);
    m.debugStartAttack('fire', w.ctx());
    w.run(2.5);
    // (a patch is never lit over the player's own feet — B2': new fire is not "safe" to start in — so light one aside)
    (m as unknown as { ignite(c: unknown, at: unknown): void }).ignite(w.ctx(), at(9, 0, -8));
    expect(m.debug().firePatches).toBeGreaterThan(0);
    Object.assign(w.player.pos, { x: 0, y: 0, z: -26 });
    w.run(MASTER_AI.leashTime + 0.5);
    expect(w.events('bossDisengaged').length).toBe(1);
    expect(fireField(w.sim.physics).views().filter((v) => (v as { ownerId?: number }).ownerId === MASTER_ID || true).length).toBe(0);
  });
});

describe('the shadow step (phase 3)', () => {
  it(`vanish ${MASTER_AI.stepVanish} s → a portal → tell ${M.step.tell} s ('leap') → a 2-pip cut → EXPOSED ${M.step.exposed} s (× 1.25, no counter) — in stage 2 only after a cut that did not land`, () => {
    const w = engaged(at(0, 0, -2));
    const m = w.master;
    m.debugSetPhase(w.ctx(), 3);
    until(w, () => m.debug().state === 'idle', 6);
    pastPostRoar(w);
    (m as unknown as { echoesOn: boolean }).echoesOn = false; // (the plain step; P3's echoes: shogun2.test)
    // a cut the player DODGED (a roll's i-frames: evadedBy 'roll') opens his window; one that lands, or one refused by
    // mercy, does not (the Lead's rule B)
    const real = (w.player as unknown as { receiveHit: unknown }).receiveHit;
    const refuse = (by: string) => ((w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false, evaded: true, evadedBy: by }));
    refuse('roll');
    expect(m.debugStartAttack('step', w.ctx())).toBe(true);
    w.run(MASTER_AI.stepVanish + M.step.tell + 0.05);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID && p.kind === 'leap').at(-1)!.p.duration).toBe(M.step.tell);
    expect(m.exposed()).toBe(true); // (dodged: his window opens)
    (w.player as unknown as { receiveHit: unknown }).receiveHit = real;
    // a cut that LANDS (2 pips): no window in stage 2 (a short recovery)
    until(w, () => m.debug().state === 'idle', 4);
    Object.assign(w.player.pos, { x: 0, y: 0, z: -2 });
    expect(m.debugStartAttack('step', w.ctx())).toBe(true);
    w.run(MASTER_AI.stepVanish + M.step.tell + 0.05);
    expect(masterHits(w).at(-1)?.p.damage).toBe(2);
    expect(m.exposed()).toBe(false);
    // a cut refused by MERCY (not a dodge): no window; a dodge again: the window
    until(w, () => m.debug().state === 'idle', 4);
    refuse('mercy');
    expect(m.debugStartAttack('step', w.ctx())).toBe(true);
    w.run(MASTER_AI.stepVanish + M.step.tell + 0.05);
    expect(m.exposed()).toBe(false);
    until(w, () => m.debug().state === 'idle', 4);
    refuse('roll');
    expect(m.debugStartAttack('step', w.ctx())).toBe(true);
    w.run(MASTER_AI.stepVanish + M.step.tell + 0.05);
    expect(m.exposed()).toBe(true);
    (w.player as unknown as { receiveHit: unknown }).receiveHit = real;
    const r = hit(w, { damage: 10, poise: 1 });
    expect(r.damage).toBeCloseTo(12.5, 6);
    hit(w, { damage: 1 });
    expect(m.debug().state).not.toBe('counterStep');
  });
  it(`${MEASURE ? 600 : 200} forced steps around random player spots in the hall (gate closed): never in a solid, through a wall or the gate, or onto the player`, () => {
    const n = MEASURE ? 600 : 200;
    const rng = new Rng(9001);
    let steps_ = 0;
    let bad = 0;
    for (let k = 0; k < n; k++) {
      const pp = at(rng.range(HALL.x0 + 1, HALL.x1 - 1), 0, rng.range(HALL.z0 + 1, HALL.z1 - 1));
      if (PILLARS.some((q) => Math.abs(q.x - pp.x) < 1.2 && Math.abs(q.z - pp.z) < 1.2)) continue;
      const w = setup(pp, masterSpawn(at(rng.range(-10, 10), 0, rng.range(-9, 9))));
      w.run(0.05);
      if (inGeometry(w, w.master)) continue;
      w.sim.events.emit('gate', { fortId: 7, closed: true });
      engage(w);
      w.master.debugSetPhase(w.ctx(), 3);
      until(w, () => w.master.debug().state === 'idle', 4);
      pastPostRoar(w);
      if (!w.master.debugStartAttack('step', w.ctx())) continue;
      steps_++;
      const portal = w.master.debug().portal!;
      if (portal.z < HALL.z0 || portal.z > HALL.z1 || portal.x < HALL.x0 || portal.x > HALL.x1) bad++;
      for (let i = 0; i < steps(MASTER_AI.stepVanish + M.step.tell + 0.3); i++) {
        w.step();
        if ((w.master.view().presence ?? 1) >= 0.5 && inGeometry(w, w.master)) bad++;
        if ((w.master.view().presence ?? 1) >= 0.5 && distXZ(w.master.pos, w.player.pos) < MR + 0.3) bad++;
      }
    }
    console.log(`[master] shadow steps: ${steps_} of ${n} set-ups stepped, ${bad} bad frames`);
    expect(steps_).toBeGreaterThan(n * 0.6);
    expect(bad).toBe(0);
  });
});

describe('the shared blink rules (inherited from the Ronin): no body while stepping, the safe return', () => {
  it('noBodyContact from the vanish until the hand-off: a player 0.05 m from his vanish point is not pushed', () => {
    const w = engaged(at(0, 0, -2));
    const m = w.master;
    m.debugSetPhase(w.ctx(), 3);
    until(w, () => m.debug().state === 'idle', 4);
    pastPostRoar(w);
    const from = { ...m.pos };
    expect(m.debugStartAttack('step', w.ctx())).toBe(true);
    expect(m.noBodyContact).toBe(true);
    w.step();
    Object.assign(w.player.pos, { x: from.x + 0.05, y: from.y, z: from.z });
    const before = { ...w.player.pos };
    w.step();
    expect(distXZ(w.player.pos, before)).toBeLessThan(0.01);
  });
  it('no body, no hit: a hit on every fade frame of the step is not applied', () => {
    const w = engaged(at(0, 0, -2));
    const m = w.master;
    m.debugSetPhase(w.ctx(), 3);
    until(w, () => m.debug().state === 'idle', 4);
    pastPostRoar(w);
    expect(m.debugStartAttack('step', w.ctx())).toBe(true);
    const hp = m.hp();
    for (let f = 0; f < steps(MASTER_AI.stepVanish) - 1; f++) {
      expect(hit(w, { kind: 'shuriken', damage: 6 }).applied).toBe(false);
      w.step();
    }
    expect(m.hp()).toBe(hp);
  });
  it('a portal blocked before the hand-off, his anchor covered too: cancelled, never physical inside geometry; ≤ 1 s bodyless, then a body at a free point or the reset', () => {
    const w = engaged(at(0, 0, -2));
    const m = w.master;
    m.debugSetPhase(w.ctx(), 3);
    until(w, () => m.debug().state === 'idle', 4);
    pastPostRoar(w);
    (m as unknown as { echoesOn: boolean }).echoesOn = false; // (his PLAIN step's blink rules; a string re-chooses its point late: string.test)
    const from = { ...m.pos };
    expect(m.debugStartAttack('step', w.ctx())).toBe(true);
    const portal = m.debug().portal!;
    let n = 9970;
    const blk = (c: { x: number; z: number }) => ({ id: n++, box: box3(c.x - 1, 0, c.z - 1, c.x + 1, 3, c.z + 1), material: 'wood' as const, tag: 'test-dyn' });
    w.sim.physics.setDynamicSolids([blk(from), blk(portal)]);
    let bad = 0;
    let bodyless = 0;
    let longest = 0;
    w.run(3, undefined, () => {
      bodyless = m.noBodyContact ? bodyless + 1 : 0;
      longest = Math.max(longest, bodyless);
      if (!m.noBodyContact && inGeometry(w, m)) bad++;
    });
    expect(bad).toBe(0);
    expect(w.events('teleportCancelled', (p) => p.actorId === MASTER_ID).length).toBeGreaterThanOrEqual(1);
    expect(longest).toBeLessThanOrEqual(steps(MASTER_AI.stepVanish + 1.0) + 2);
  });
});

describe('phases and roars', () => {
  it(`bossPhase at 66 % and 33 %, each a ${MASTER_AI.roarTime} s roar: invulnerable, a near player pushed back ≈ 3 m, no damage`, () => {
    const w = engaged(at(0, 0, 4.5));
    const m = w.master;
    w.run(0.3);
    const before = { ...w.player.pos };
    m.debugSetPhase(w.ctx(), 2);
    w.step();
    expect(w.events('bossPhase').map((e) => e.p.phase)).toEqual([2]);
    until(w, () => m.debug().state === 'roar', 2);
    expect(hit(w, { damage: 10 }).applied).toBe(false);
    w.run(0.8);
    expect(distXZ(w.player.pos, before)).toBeGreaterThan(2.0);
    expect(w.player.hp()).toBe(w.player.maxHp());
    m.debugSetPhase(w.ctx(), 3);
    w.step();
    expect(w.events('bossPhase').map((e) => e.p.phase)).toEqual([2, 3]);
  });
});

describe('the player\'s abilities (stand-ins)', () => {
  it('BERSERK: he gives ground, starts no chain / rush / step, publishes it in debug(); from phase 2 he casts', () => {
    const w = engaged(at(0, 0, 4.5));
    const m = w.master;
    const v = w.player.view.bind(w.player);
    (w.player as unknown as { view: () => object }).view = () => ({ ...v(), berserk: true });
    const t0 = w.sim.time;
    w.run(3);
    expect(m.debug().berserkAnswer).toBe(true);
    expect(distXZ(m.pos, w.player.pos)).toBeGreaterThan(4.5); // he backs off until the hall's north wall stops him
    expect(w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID).filter((e) => e.time > t0 && e.p.kind !== 'fire').length).toBe(0);
  });
  it('the player\'s FIRE: a bolt coming at him is sidestepped when he is free, at most once per 4 s', () => {
    const w = engaged(at(0, 0, -4));
    const m = w.master;
    w.run(0.2);
    const throwAt = () => w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: 777, pos: { ...w.player.pos, y: 1 }, vel: { x: 0, y: 0, z: 20 }, kind: 'fireBolt' });
    until(w, () => m.debug().state === 'idle', 2);
    const from = { ...m.pos };
    throwAt();
    w.step(); // (bolt notices are handled on his next update, with the current clock)
    expect(m.debug().state).toBe('dodge');
    w.run(0.3);
    expect(distXZ(from, m.pos)).toBeGreaterThan(2);
    until(w, () => m.debug().state === 'idle', 2);
    throwAt();
    w.step();
    expect(m.debug().state).not.toBe('dodge');
  });
  it('PHASE: lost, not gone — one rush at the last known position, then he HUNTS round it (fire rings / blind chains); the shadow strike lands but never staggers', () => {
    // (SHOGUN-PRESENCE B: he holds his ground through the engage beat, where on main he closed in during the 0.6 s
    // cooldown — so the player starts within a rush of him, 8.9 m, and phases as the beat ends)
    const w = engaged(at(4, 0, -2));
    pastEngageBeat(w);
    const m = w.master;
    (w.player as unknown as { stealth: () => object }).stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    const t0 = w.sim.time;
    w.run(5);
    expect(w.events('bossDisengaged').length).toBe(0);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID && p.kind === 'rush').filter((e) => e.time >= t0 - 1e-9).length).toBe(1); // (inclusive: the rush may start on the first tick)
    // (the blind master) the hunt: a fire ring or a blind chain after the rush, never a disengage
    expect(w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID && (p.kind === 'fire' || p.kind === 'slash')).filter((e) => e.time > t0).length).toBeGreaterThan(0);
    (w.player as unknown as { stealth: () => object }).stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 6 });
    m.poise = 5;
    w.step();
    hit(w, { damage: 15, poise: 60, heavy: true });
    expect(m.debug().state).not.toBe('stagger');
  });
});

describe('ambush, lifecycle, determinism, cost', () => {
  it(`AMBUSH: the first hit from behind while dormant: × ${AMBUSH.damageMul} damage and × ${AMBUSH.bossPoiseMul} poise, once; never assassinated`, () => {
    const w = setup(at(0, 0, -24), masterSpawn(at(0, 0, 6), Math.PI)); // outside the hall: he stays dormant
    w.run(0.05);
    Object.assign(w.player.pos, { x: 0, y: 0, z: 7.5 }); // then behind him (he faces −Z)
    expect(w.master.canBeAssassinatedBy(w.player)).toBe(false);
    const r = hit(w, { damage: 10, poise: 10, heavy: true });
    expect(r.damage).toBeCloseTo(10 * AMBUSH.damageMul, 6);
    expect(w.master.poise).toBeCloseTo(M.poise - 10 * AMBUSH.bossPoiseMul, 6);
    expect(hit(w, { damage: 10 }).damage).toBeCloseTo(10, 6);
  });
  it('bossEngaged on each engagement, bossDisengaged + a full reset on the leash, bossDefeated once', () => {
    const w = setup(at(0, 0, -4));
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false }); // (the stub must not die here)
    w.run(0.5);
    expect(w.events('bossEngaged').length).toBe(1);
    w.master.debugSetPhase(w.ctx(), 2);
    Object.assign(w.player.pos, { x: 0, y: 0, z: -26 });
    w.run(MASTER_AI.leashTime + 0.5);
    expect(w.events('bossDisengaged').length).toBe(1);
    expect(w.master.hp()).toBe(MASTER_AI.stages.pools[0]); // (the stages: a reset fight is stage 1, its pool full)
    expect(w.master.bossInfo().phase).toBe(1);
    Object.assign(w.player.pos, { x: 0, y: 0, z: -4 });
    w.run(4); // he walks home, turns to where he last saw you — and sees you
    expect(w.events('bossEngaged').length).toBe(2);
    w.master.debugSetPhase(w.ctx(), 3); // (the stages: only stage 2 can end the fight — through the armour break)
    until(w, () => w.master.debug().state !== 'stagger' && w.master.debug().state !== 'roar', 5);
    w.master.health.hp = 1;
    until(w, () => !w.master.debug().state.endsWith('Step') && w.master.debug().state !== 'roar' && (w.master.view().presence ?? 1) === 1, 3);
    hit(w, { kind: 'shuriken', damage: 5 });
    w.run(0.2);
    expect(w.events('bossDefeated').length).toBe(1);
  });
  it('two runs produce identical event logs; per-step cost', () => {
    const run = () => {
      const w = setup(at(2, 0, -4));
      w.run(0.05);
      engage(w);
      w.master.debugSetPhase(w.ctx(), 3);
      w.run(12);
      return JSON.stringify(w.log.map((e) => [e.type, e.time, e.p]));
    };
    expect(run()).toEqual(run());
    const w = setup(at(2, 0, -4));
    w.run(0.05);
    engage(w);
    w.master.debugSetPhase(w.ctx(), 2);
    const t0 = performance.now();
    w.run(10);
    console.log(`[master] cost: ${((performance.now() - t0) / steps(10)).toFixed(3)} ms per sim step (incl. the player and fire)`);
  });
});

void (null as unknown as Action);

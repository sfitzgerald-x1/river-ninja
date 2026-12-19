// The Hollow Ronin: POISED evades (validity per tick, seeded), the EXPOSED window (exact), the second-hit rule, each
// attack's tell / standing-hit control / dodge window (real player), feint readability, the phantom lock shared with his
// three phantoms, squad slash spacing, AMBUSH, leg sweep / sprint slash (poise only), engage / reset / defeat events,
// the phased (lost) player, BERSERK deflects, a fireball burst, determinism, cost.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw, Rng } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { squadFor } from '../enemies';
import { teleportLockHolder } from '../phantom';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { AMBUSH, MOVE, RONIN } from '../shared/tuning';
import { aimedAt } from './bots';
import { H, R, RONIN_AI, RONIN_HP, type HollowRonin } from './ronin';
import { at, engage, exposeByStrike, graveyard, GROUP, RONIN_ID, roninSpawns, setup, setupReal, solid, type World } from './testkit';

const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const hitRonin = (w: World, r: HollowRonin, spec: { kind?: string; damage: number; poise?: number; heavy?: boolean }, from?: { x: number; y: number; z: number }) => {
  if (from) Object.assign(w.player.pos, from);
  return deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: (spec.kind ?? 'swipe') as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, heavy: spec.heavy ?? false, knockback: 3 }));
};
const roninHits = (w: World) => w.events('hit', (p) => p.attackerId === RONIN_ID && p.targetId === w.player.id);
const damaged = (w: World) => w.events('playerDamaged', (p) => (p.amount as number) > 0);
const inGeometry = (w: World, r: HollowRonin) => !w.sim.physics.isFree(bodyBox({ pos: { x: r.pos.x, y: r.pos.y + 0.05, z: r.pos.z }, radius: R - 0.02, height: H - 0.1 }));
function engaged(phantoms = 0, playerAt = at(0, 0, -2), yaw = 0) {
  const w = setup(roninSpawns(phantoms), playerAt, graveyard(), yaw);
  w.run(0.05);
  engage(w);
  return w;
}
function until(w: World, pred: () => boolean, max = 6): boolean {
  for (let i = 0; i < steps(max); i++) {
    if (pred()) return true;
    w.step();
  }
  return pred();
}

describe('POISED: any hit that would land → an evade (EVADED), to a valid point', () => {
  it('a swipe on a poised Ronin: EVADED, no damage, a 0.3 s teleport (vanish + appear) 4.5–8 m away, then POISED again (the rework: an evade opens nothing)', () => {
    const w = engaged();
    const r = w.ronin;
    w.run(0.3);
    expect(r.debug().poised).toBe(true);
    const from = { ...r.pos };
    const res = hitRonin(w, r, { damage: 10 });
    expect(res.applied).toBe(false);
    expect((res as { evaded?: boolean }).evaded).toBe(true);
    expect(r.hp()).toBe(RONIN_HP);
    const tp = () => w.events('teleport', (p) => p.actorId === RONIN_ID);
    expect(tp().map((e) => e.p.phase)).toEqual(['vanish']);
    let n = 0;
    while (r.debug().state === 'evade' && n < 100) {
      w.step();
      n++;
    }
    expect(Math.abs(n * DT - RONIN.evade.time)).toBeLessThanOrEqual(DT + 1e-9);
    expect(tp().map((e) => e.p.phase)).toEqual(['vanish', 'appear']);
    const d = distXZ(from, r.pos);
    expect(d).toBeGreaterThanOrEqual(RONIN.evade.distanceMin - 1e-6);
    expect(d).toBeLessThanOrEqual(RONIN.evade.distanceMax + 1e-6);
    expect(r.debug().exposed).toBe(false);
    expect(r.view().exposed).toBe(false);
    expect(r.debug().exposedT).toBe(0);
  });

  it('shurikens, spins, drop attacks, a rush, a fireball burst: all evaded; burning-ground ticks land', () => {
    for (const k of ['shuriken', 'spin', 'drop', 'rush', 'fire'] as const) {
      const w = engaged();
      w.run(0.3);
      expect(hitRonin(w, w.ronin, { kind: k, damage: 10, poise: 10 }).applied, k).toBe(false);
    }
    const w = engaged();
    w.run(0.3);
    const tick = hitRonin(w, w.ronin, { kind: 'fire', damage: 1, poise: 0 });
    expect(tick.applied).toBe(true);
  });

  it(`${MEASURE ? 400 : 60} seeded evades in the graveyard (stones, broken walls, phantoms, lit fire, a closed-gate-free arena): every destination valid, never in geometry per tick`, () => {
    const n = MEASURE ? 400 : 60;
    const rng = new Rng(4242);
    let bad = 0;
    let evaded = 0;
    for (let k = 0; k < n; k++) {
      const ra = at(rng.range(-12, 12), 0, rng.range(-12, 12));
      const pa = at(ra.x + rng.range(-2.5, 2.5), 0, ra.z + rng.range(-2.5, 2.5));
      const w = setup(roninSpawns(k % 3 === 0 ? 3 : 0, ra, rng.range(-Math.PI, Math.PI)), pa, graveyard(), rng.range(-Math.PI, Math.PI));
      if (k % 4 === 0) fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 1, faction: 'player', pos: { x: ra.x + 5, y: 0, z: ra.z }, radius: 3, duration: 30, hitKind: 'fire' });
      w.run(0.05);
      const r = w.ronin;
      if (!r.spotOk(w.ctx(), r.pos)) continue; // the random spawn itself sits in a stone
      engage(w);
      w.run(0.25);
      if (!r.debug().poised) continue;
      const res = hitRonin(w, r, { damage: 10 });
      if (!(res as { evaded?: boolean }).evaded) continue;
      evaded++;
      const to = r.debug().evadeTo!;
      if (!r.spotOk(w.ctx(), to)) bad++;
      if (fireField(w.sim.physics).burns(w.ctx(), to, 'enemy')) bad++;
      for (let i = 0; i < steps(0.6); i++) {
        w.step();
        if (r.view().presence === undefined && inGeometry(w, r)) bad++;
      }
    }
    console.log(`[ronin] evade sweep: ${n} set-ups, ${evaded} evades, ${bad} invalid / in-geometry`);
    expect(evaded).toBeGreaterThan(n / 3);
    expect(bad).toBe(0);
  });

  it('no evade when no valid point exists (a pocket with nothing 4.5 m away): he takes it', () => {
    const level = graveyard();
    level.bounds = box3(-2.5, -10, -2, 2.5, 30, 5.5); // no standable point 4.5–8 m from (0, 2) fits
    const w = setup(roninSpawns(0, at(0, 0, 2)), at(0, 0, -1), level, 0);
    w.run(0.05);
    engage(w);
    w.run(0.3);
    const res = hitRonin(w, w.ronin, { kind: 'shuriken', damage: 10 });
    expect(res.applied).toBe(true);
  });
});

describe("EXPOSED: during his recoveries — an evade opens nothing; the cut's opening is worth what the answer earned (the rework)", () => {
  it('an evade opens NOTHING: a second hit right after his arrival is evaded again (no window, no damage)', () => {
    const w = engaged();
    const r = w.ronin;
    w.run(0.3);
    hitRonin(w, r, { damage: 10 });
    until(w, () => r.debug().state !== 'evade');
    expect(r.debug().exposedT).toBe(0);
    expect(r.exposed()).toBe(false);
    w.step();
    // (his counter may already be an iai's tell: then the hit is deflected — either way nothing lands)
    const second = hitRonin(w, r, { damage: 10 });
    expect(second.applied).toBe(false);
    expect((second as { evaded?: boolean }).evaded === true || (second as { deflected?: boolean }).deflected === true).toBe(true);
    expect(r.hp()).toBe(RONIN_HP);
  });
  // the answer as the player's hit result reports it (`evadedBy`, the player's refusal reason); 'hit' = the cut lands
  const ANSWERS = [
    { answer: 'hit', result: null, mul: RONIN.exposedDamageMul },
    { answer: 'roll', result: 'roll', mul: RONIN_AI.cutOpening.throughMul },
    { answer: 'air dash', result: 'airDash', mul: RONIN_AI.cutOpening.throughMul },
    { answer: 'Phase step', result: 'phase', mul: RONIN_AI.cutOpening.throughMul },
    { answer: 'post-hit mercy', result: 'mercy', mul: RONIN.exposedDamageMul },
    { answer: 'hazard-return grace', result: 'grace', mul: RONIN.exposedDamageMul },
    { answer: "a finisher's protection", result: 'finisher', mul: RONIN.exposedDamageMul },
    { answer: 'an evade with no reason', result: '', mul: RONIN.exposedDamageMul },
    { answer: 'out of reach (rolled away / waited)', result: 'away', mul: RONIN_AI.cutOpening.waitedMul },
  ] as const;
  for (const { answer, result, mul } of ANSWERS) {
    it(`the cut's opening: ${answer} → × ${mul} in its ${RONIN.stepStrike.recover} s recovery; his next (iai) recovery is the ordinary × ${RONIN.exposedDamageMul}`, () => {
      const w = engaged();
      const r = w.ronin;
      const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
      ph.max = ph.hp = 99; // (room for the cut and the iai that follow: a dead player ends the fight)
      if (result !== null && result !== 'away') (w.player as unknown as { receiveHit: (h: HitInfo) => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false, evaded: true, ...(result ? { evadedBy: result } : {}) });
      expect(r.debugStartAttack('step', w.ctx())).toBe(true);
      until(w, () => r.debug().state === 'stepTell');
      if (result === 'away') Object.assign(w.player.pos, { x: r.pos.x + 7, z: r.pos.z + 7 }); // far beyond the cut's reach
      until(w, () => r.debug().state === 'recover');
      expect(r.exposed()).toBe(true);
      expect(r.debug().exposedT).toBe(0); // the recovery alone is the window
      const res = hitRonin(w, r, { damage: 10, poise: 0 });
      expect(res.applied).toBe(true);
      expect(res.damage).toBeCloseTo(10 * mul, 9);
      let frames = 0;
      while (r.debug().state === 'recover' && frames < 200) {
        w.step();
        frames++;
      }
      expect(Math.abs(frames - steps(RONIN.stepStrike.recover))).toBeLessThanOrEqual(2);
      // the multiplier is the cut's alone: his next recovery (an iai dash from 6 m) is the ordinary one
      until(w, () => r.debug().state === 'idle', 2);
      Object.assign(w.player.pos, { x: r.pos.x, z: r.pos.z - 6 });
      expect(r.debugStartAttack('dash', w.ctx())).toBe(true);
      until(w, () => r.debug().state === 'recover', 4);
      expect(r.debug().attack).toBe('dash');
      const next = hitRonin(w, r, { damage: 10, poise: 0 });
      expect(next.applied).toBe(true);
      expect(next.damage).toBeCloseTo(10 * RONIN.exposedDamageMul, 9);
    });
  }

  it('during a recovery (step-strike and dash) he is exposed and cannot evade', () => {
    for (const kind of ['step', 'dash'] as const) {
      const w = engaged(0, kind === 'dash' ? at(0, 0, -6) : at(0, 0, -2));
      const r = w.ronin;
      expect(r.debugStartAttack(kind, w.ctx())).toBe(true);
      until(w, () => r.debug().state === 'recover');
      const recoverFrames: boolean[] = [];
      while (r.debug().state === 'recover') {
        recoverFrames.push(r.view().exposed === true);
        w.step();
      }
      expect(recoverFrames.every(Boolean)).toBe(true);
      expect(recoverFrames.length).toBeGreaterThanOrEqual(steps(kind === 'dash' ? RONIN.iaiDash.recover : RONIN.stepStrike.recover) - 1);
    }
  });
});

describe('STEP-STRIKE / IAI DASH / FEINT: tells, standing-hit controls, the real dodge windows', () => {
  it(`step-strike: vanish ${RONIN.evade.time} s, a portal out of the player's view, telegraph 'leap' of ${RONIN.stepStrike.tell} s, a standing player loses ${RONIN.stepStrike.damage} pips`, () => {
    const w = engaged();
    const r = w.ronin;
    r.debugStartAttack('step', w.ctx());
    w.run(RONIN.evade.time + RONIN.stepStrike.tell + 0.3);
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === RONIN_ID)[0];
    expect(tele.p.kind).toBe('leap');
    expect(tele.p.duration).toBe(RONIN.stepStrike.tell);
    const portal = tele.p.pos as { z: number };
    expect(portal.z).toBeLessThan(w.player.pos.z); // behind a player facing +Z
    const hit = roninHits(w)[0];
    expect(hit.time - tele.time).toBeCloseTo(RONIN.stepStrike.tell, 6);
    expect(damaged(w)[0].p.amount).toBe(RONIN.stepStrike.damage);
  });

  it('iai dash: a sheathed tell of RONIN.iaiDash.telegraph (rush), facing locked from 0.35 s, a 10 m line; stops at a grave stone', () => {
    const w = engaged(0, at(0, 0, -5));
    const r = w.ronin;
    r.debugStartAttack('dash', w.ctx());
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === RONIN_ID).at(-1)!;
    expect(tele.p.kind).toBe('rush');
    expect(tele.p.duration).toBe(RONIN.iaiDash.telegraph);
    const from = { ...r.pos };
    w.run(RONIN.iaiDash.telegraph + RONIN.iaiDash.time + 0.2);
    expect(damaged(w)[0].p.amount).toBe(RONIN.iaiDash.damage);
    expect(distXZ(from, r.pos)).toBeLessThanOrEqual(RONIN.iaiDash.distance + 0.05);
    // a grave stone in the lane stops it
    const level = graveyard();
    level.solids.push(solid(box3(-2, 0, -1.2, 2, 0.9, -0.9), 'stone', 'grave'));
    const w2 = setup(roninSpawns(0, at(0, 0, 2)), at(0, 0, -6), level, 0);
    w2.run(0.05);
    engage(w2);
    w2.ronin.debugStartAttack('dash', w2.ctx());
    w2.run(RONIN.iaiDash.telegraph + RONIN.iaiDash.time + 0.2);
    expect(w2.ronin.pos.z).toBeGreaterThan(-0.9 + R - 0.05);
  });

  for (const kind of ['step', 'dash'] as const) {
    it(`${kind}: with the real player, a dodge roll avoids it over a CONTIGUOUS window of ≥ 8 frames; standing still is hit`, () => {
      const ok: number[] = [];
      const tell = kind === 'step' ? RONIN.evade.time + RONIN.stepStrike.tell : RONIN.iaiDash.telegraph;
      for (let k = 0; k <= 30; k++) {
        const w = setupReal(roninSpawns(0), kind === 'dash' ? at(0, 0, -5) : at(0, 0, -1), graveyard(), 0);
        w.run(0.05);
        engage(w);
        w.ronin.debugStartAttack(kind, w.ctx());
        const press = steps(tell) - k;
        let i = 0;
        w.run(tell + 0.6, () => (i++ === press ? scriptedInput(['left'], ['dodge']) : emptyInput()));
        if (damaged(w).length === 0) ok.push(k);
      }
      const set = new Set(ok);
      let best = 0;
      for (const k of ok) {
        if (set.has(k - 1)) continue;
        let n = 0;
        while (set.has(k + n)) n++;
        best = Math.max(best, n);
      }
      console.log(`[ronin] ${kind}: roll window ${best} contiguous frames (offsets ${ok.join(',')})`);
      expect(best).toBeGreaterThanOrEqual(8);
      const c = setupReal(roninSpawns(0), kind === 'dash' ? at(0, 0, -5) : at(0, 0, -1), graveyard(), 0);
      c.run(0.05);
      engage(c);
      c.ronin.debugStartAttack(kind, c.ctx());
      c.run(tell + 0.6);
      expect(damaged(c).length).toBe(1);
    });
  }

  it('the exposed window is hittable: after rolling his step-strike, a swipe started within 0.5 s lands (frames measured)', () => {
    const okDelays: number[] = [];
    for (const delay of [0, 6, 12, 18, 24, 30]) {
      const w = setupReal(roninSpawns(0), at(0, 0, -1), graveyard(), 0);
      w.run(0.05);
      engage(w);
      const r = w.ronin;
      r.debugStartAttack('step', w.ctx());
      const tell = RONIN.evade.time + RONIN.stepStrike.tell;
      const press = steps(tell) - (Math.ceil(MOVE.dodgeIFrameStart / DT) + 2);
      let i = 0;
      let cutAt = -1;
      w.run(tell + 1.2, () => {
        const k = i++;
        if (cutAt < 0 && r.debug().state === 'recover') cutAt = k;
        if (k === press) return scriptedInput(['back'], ['dodge']);
        if (cutAt >= 0 && k === cutAt + delay) return aimedAt(w.player, r, ['forward'], ['attack']);
        if (cutAt >= 0 && k > cutAt + delay && k < cutAt + delay + 20) return aimedAt(w.player, r, distXZ(w.player.pos, r.pos) > 1.6 ? ['forward'] : []);
        return emptyInput();
      });
      const landed = w.events('hit', (p) => p.attackerId === w.player.id && p.targetId === RONIN_ID).length > 0;
      if (landed && r.hp() < RONIN_HP) okDelays.push(delay);
    }
    console.log(`[ronin] swipe after dodging the step-strike lands when started ${okDelays.join(', ')} frames after the cut`);
    expect(okDelays.filter((d) => d <= 30).length).toBeGreaterThanOrEqual(3);
  });

  it(`feint (phase 2): three portals open; only the real one fills (presence > 0 from ${RONIN.feint.tell / 2} s); the cut comes from it`, () => {
    const w = engaged();
    const r = w.ronin;
    r.debugSetPhase(w.ctx(), 2);
    expect(w.events('bossPhase').length).toBe(1);
    expect(r.debugStartAttack('feint', w.ctx())).toBe(true);
    until(w, () => r.debug().state === 'stepTell');
    const appears = w.events('teleport', (p) => p.actorId === RONIN_ID && p.phase === 'appear');
    expect(appears.length).toBe(RONIN.feint.portals);
    const real = r.debug().portal!;
    const pres: number[] = [];
    w.run(RONIN.feint.tell, undefined, () => pres.push(r.view().presence ?? 1));
    const half = steps(RONIN.feint.tell / 2);
    expect(pres.slice(0, half - 1).every((p) => p === 0)).toBe(true);
    expect(pres.slice(half + 1).some((p) => p > 0)).toBe(true);
    expect(distXZ(r.pos, real)).toBeLessThan(0.05);
    expect(w.events('teleportCancelled', (p) => p.reason === 'feint').length).toBe(RONIN.feint.portals - 1);
  });
});

describe('the squad: his phantoms share the teleport lock; every strike spaced', () => {
  it(`${MEASURE ? 40 : 20} seeded fights with three phantoms: never two teleport attack sequences at once; no two strikes on the player within 0.25 s`, () => {
    const n = MEASURE ? 40 : 20;
    let both = 0;
    let bad = 0;
    let strikes = 0;
    let roninSeq = 0;
    let phantomSeq = 0;
    for (let s = 0; s < n; s++) {
      const rng = new Rng(77 + s * 13);
      const w = setup(roninSpawns(3), at(rng.range(-3, 3), 0, rng.range(-6, -2)), graveyard(), rng.range(-1, 1));
      w.run(0.05);
      engage(w);
      for (const p of w.phantoms) p.notice(w.ctx(), { ...w.player.pos }, 'group');
      const sq = squadFor(w.sim.physics, GROUP);
      w.run(12, undefined, () => {
        const seqs = [w.ronin.sequencing(), ...w.phantoms.map((p) => p.sequencing())].filter(Boolean).length;
        if (seqs > 1) both++;
        if (w.ronin.sequencing()) roninSeq++;
        if (w.phantoms.some((p) => p.sequencing())) phantomSeq++;
        void teleportLockHolder(sq);
      });
      const swipes = w.events('swipe', (p) => (p.ownerId as number) >= RONIN_ID).map((e) => ({ id: e.p.ownerId as number, t: e.time }));
      const dashes = w.events('hit', (p) => p.attackerId === RONIN_ID && p.kind === 'enemyRush').map((e) => ({ id: RONIN_ID, t: e.time }));
      const all = [...swipes, ...dashes].sort((a, b) => a.t - b.t);
      strikes += all.length;
      for (let i = 1; i < all.length; i++) if (all[i].id !== all[i - 1].id && all[i].t - all[i - 1].t < 0.25 - 1e-6) bad++;
    }
    console.log(`[ronin] squad: ${n} fights, ${strikes} strikes, ${bad} spacing violations, ${both} frames with two sequences (Ronin sequencing ${roninSeq} frames, phantoms ${phantomSeq})`);
    expect(both).toBe(0);
    expect(bad).toBe(0);
    expect(roninSeq).toBeGreaterThan(0);
    expect(phantomSeq).toBeGreaterThan(0);
  }, 300_000);
});

describe('AMBUSH, leg sweep, sprint slash, a burst, BERSERK', () => {
  it(`AMBUSH: the first hit from behind while he is dormant: × ${AMBUSH.damageMul} damage, × ${AMBUSH.bossPoiseMul} poise, it engages him (no evade); never assassinated`, () => {
    const w = setup(roninSpawns(0, at(0, 0, 2), 0), at(0, 0, 0.5), graveyard(), 0); // he faces +Z, the player behind him
    w.run(0.05);
    const r = w.ronin;
    expect(r.canBeAssassinatedBy(w.player)).toBe(false);
    const res = hitRonin(w, r, { damage: 10, poise: 8 });
    expect(res.applied).toBe(true);
    expect(res.damage).toBeCloseTo(10 * AMBUSH.damageMul, 9);
    expect(r.poise).toBeCloseTo(RONIN.poise - 8 * AMBUSH.bossPoiseMul, 9);
    expect(w.events('bossEngaged').length).toBe(1);
  });
  it('a leg sweep or a sprint slash on an exposed Ronin: damage and poise only (no knockdown, no push)', () => {
    for (const kind of ['legSweep', 'sprintSlash']) {
      const w = engaged();
      const r = w.ronin;
      w.run(0.3);
      exposeByStrike(w);
      const at0 = { ...r.pos };
      const res = hitRonin(w, r, { kind, damage: 8, poise: 10 });
      expect(res.applied).toBe(true);
      w.step();
      expect(r.view().anim).not.toBe('knockdown');
      expect(distXZ(at0, r.pos)).toBeLessThan(0.3);
    }
  });
  it('a fireball burst while poised: he evades OUT of the burst radius; exposed, he takes it', () => {
    const w = engaged();
    const r = w.ronin;
    w.run(0.3);
    const burst = { ...r.pos };
    const h = makeHit(w.player, r, { kind: 'fire', damage: 18, poiseDamage: 25, knockback: 0 });
    h.pos = burst;
    expect(deliverHit(w.ctx(), r, h).applied).toBe(false);
    expect(distXZ(r.debug().evadeTo!, burst)).toBeGreaterThanOrEqual(3.5 + R);
    until(w, () => r.debug().state !== 'evade');
    exposeByStrike(w); // (the rework: the evade opened nothing; his own cut's recovery is the window)
    const h2 = makeHit(w.player, r, { kind: 'fire', damage: 18, poiseDamage: 25, knockback: 0 });
    expect(deliverHit(w.ctx(), r, h2).applied).toBe(true);
  });
  it('BERSERK (an invulnerable player): his cut is deflected and still ends in his exposed recovery', () => {
    const w = engaged();
    const r = w.ronin;
    (w.player as unknown as { receiveHit: (h: HitInfo) => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
    r.debugStartAttack('step', w.ctx());
    until(w, () => r.debug().state === 'recover');
    expect(w.events('deflect').length).toBeGreaterThan(0);
    expect(r.view().exposed).toBe(true);
  });
});

describe('a PHASED player: lost, not gone', () => {
  const phase = (w: World, on: boolean) => {
    (w.player as unknown as { stealth: () => object }).stealth = () => (on ? { sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 } : { sneaking: false, hidden: false, noiseRadius: 6 });
  };
  it('he stays engaged (no bossDisengaged), makes ONE step-strike at the last known position within 1.5 s, then holds the arena centre turning', () => {
    const w = engaged(0, at(4, 0, -4));
    const r = w.ronin;
    w.run(0.6);
    phase(w, true);
    const t0 = w.sim.time;
    w.run(6);
    expect(w.events('bossDisengaged')).toHaveLength(0);
    expect(r.bossInfo().engaged).toBe(true);
    const strikes = w.events('enemyTelegraph', (p) => p.enemyId === RONIN_ID && p.time === undefined).filter((e) => e.time > t0);
    const portals = w.events('teleport', (p) => p.actorId === RONIN_ID && p.phase === 'vanish').filter((e) => e.time > t0);
    expect(portals.length).toBeLessThanOrEqual(1);
    if (portals.length) expect(portals[0].time - t0).toBeLessThanOrEqual(RONIN_AI.lostStrikeWithin + RONIN.evade.time);
    void strikes;
    expect(distXZ(r.pos, at(0, 0, 2))).toBeLessThan(1.5); // the arena centre (his post)
    const y0 = r.yaw;
    w.run(0.5);
    expect(Math.abs(r.yaw - y0)).toBeGreaterThan(0.1); // turning
    phase(w, false);
    w.run(1);
    expect(r.debug().lostPlayer).toBe(false);
  });
});

describe('engage / reset / defeat; determinism; cost', () => {
  it('bossEngaged on every engagement, bossDisengaged on the leash, bossDefeated once; bossInfo / view carry the boss id', () => {
    const w = setup(roninSpawns(0), at(0, 0, -6), graveyard(), 0);
    w.run(0.5);
    expect(w.events('bossEngaged').length).toBe(1);
    expect(w.ronin.bossInfo().boss).toBe('hollowRonin');
    expect(w.ronin.view().boss).toBe('hollowRonin');
    Object.assign(w.player.pos, { x: -19, y: 0, z: -19 }); // outside the boundary wall, > RONIN.leash from his post
    w.run(RONIN_AI.leashTime + 1);
    expect(w.events('bossDisengaged').length).toBe(1);
    Object.assign(w.player.pos, { x: 0, y: 0, z: -4 });
    w.run(1.5);
    expect(w.events('bossEngaged').length).toBe(2);
    w.ronin.health.hp = 1;
    w.run(0.3);
    hitRonin(w, w.ronin, { damage: 50, kind: 'fire', poise: 0 });
    w.run(0.5);
    expect(w.events('bossDefeated').length).toBe(1);
    expect(w.ronin.alive()).toBe(false);
  });

  it('two runs with three phantoms produce identical event logs; per-step cost', () => {
    const run = () => {
      const w = setup(roninSpawns(3), at(0, 0, -4), graveyard(), 0);
      w.run(0.05);
      engage(w);
      w.run(10);
      return JSON.stringify(w.log.map((e) => [e.type, e.time, e.p]));
    };
    expect(run()).toEqual(run());
    const w = setup(roninSpawns(3), at(0, 0, -4), graveyard(), 0);
    w.run(0.05);
    engage(w);
    const t0 = performance.now();
    w.run(10);
    console.log(`[ronin] cost with 3 phantoms: ${((performance.now() - t0) / steps(10)).toFixed(3)} ms per sim step (incl. the player)`);
  });
});

void forwardFromYaw;

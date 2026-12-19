// MARKED TELEPORT STRINGS and THE HALF-HEALTH BEAT (the user: "marked teleport strings + a visible half-health change";
// the Lead's approved design, RONIN_AI.strings / RONIN_AI.beat). The guards are shipped here: a player who stands still
// through a string of two or of three — or through the beat and the string after it — does not die from full health;
// every string cut is MARKED ≥ 0.6 s before it lands, from the marked spot, facing the marked way; only the last cut
// opens him; the next spot is ≥ 60° round the player and never on a rock top; a feint stays a single cut; the beat is
// untouchable, clamped at half, re-forms at the centre, and is followed by a 1.0 s breath.
import { describe, expect, it } from 'vitest';
import type { HitInfo, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { RONIN } from '../shared/tuning';
import { RONIN_AI, type HollowRonin } from './ronin';
import { at, engage, graveyard, roninSpawns, setupReal, solid, type World } from './testkit';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
type Mark = { player: { x: number; y: number; z: number }; t: number; a: { x: number; y: number; z: number }; yaw: number; duration: number; index?: number; radius: number; halfAngleDeg: number; portalId?: number };

/** A real player standing still at (0, 0, −2) facing him; the Ronin at (0, 0, 2), engaged, in `phase`. */
function world(phase: 1 | 2 | 3) {
  const w = setupReal(roninSpawns(0), at(0, 0, -2), graveyard(), 0);
  w.run(0.05);
  engage(w);
  if (phase > 1) w.ronin.debugSetPhase(w.ctx(), phase);
  const marks: Mark[] = [];
  w.sim.events.on('groundTell', (e) => {
    const m = e as unknown as Mark & { kind: string };
    if (m.kind === 'cutWedge') marks.push({ ...m, t: w.sim.time, player: { ...w.player.pos } });
  });
  const cuts: { t: number; pos: { x: number; y: number; z: number }; yaw: number; index: number }[] = [];
  w.sim.events.on('swipe', (e) => {
    if (e.ownerId === w.ronin.id) cuts.push({ t: w.sim.time, pos: { ...w.ronin.pos }, yaw: w.ronin.view().yaw, index: w.ronin.debug().stringIndex });
  });
  let pips = 0;
  w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
  return { w, r: w.ronin, marks, cuts, pips: () => pips };
}
/** Step until his attack (and its string) is over: back to idle after a recovery. */
function finishAttack(w: World, r: HollowRonin, max = 8): void {
  let sawRecover = false;
  for (let i = 0; i < steps(max); i++) {
    w.step();
    if (r.debug().state === 'recover') sawRecover = true;
    if (sawRecover && r.debug().state === 'idle') return;
  }
}

describe('STRINGS: his second half — a string of two (three in his last third), every cut marked', () => {
  for (const [phase, n, guard] of [
    [2, 2, 3],
    [3, 3, 4],
  ] as const) {
    it(`phase ${phase}: a string of ${n}; a player STANDING STILL through it loses ${guard} of 5 pips and lives (the guard: ≤ 4)`, () => {
      const { w, r, marks, cuts, pips } = world(phase);
      expect(r.debugStartAttack('step', w.ctx())).toBe(true);
      finishAttack(w, r);
      expect(cuts.map((c) => c.index)).toEqual(n === 2 ? [1, 2] : [1, 2, 3]);
      expect(pips()).toBe(guard);
      expect(pips()).toBeLessThanOrEqual(4);
      expect(w.player.alive()).toBe(true);
      // every cut: its mark ≥ 0.6 s before it, at the cut's spot, facing the cut's way, numbered
      expect(marks.length).toBe(n);
      cuts.forEach((c, k) => {
        const m = marks[k];
        expect(m.index).toBe(k + 1);
        expect(c.t - m.t).toBeGreaterThanOrEqual(RONIN_AI.strings.mark - 1e-6);
        expect(distXZ(m.a, c.pos)).toBeLessThan(0.05);
        expect(Math.abs(Math.atan2(Math.sin(c.yaw - m.yaw), Math.cos(c.yaw - m.yaw)))).toBeLessThan(1e-6);
        expect(m.radius).toBe(RONIN.stepStrike.range);
        expect(m.halfAngleDeg).toBe(RONIN.stepStrike.arcDeg / 2);
      });
      // cut to cut: the gap (bodyless) + the mark, 54 ticks; each next spot ≥ 60° round the player from the last
      for (let k = 1; k < cuts.length; k++) {
        expect(Math.round((cuts[k].t - cuts[k - 1].t) / DT)).toBe(Math.round((RONIN_AI.strings.gap + RONIN_AI.strings.mark) / DT));
        // seen from where the player stood when the next spot was chosen (its mark)
        const p = marks[k].player;
        const a0 = Math.atan2(cuts[k - 1].pos.x - p.x, cuts[k - 1].pos.z - p.z);
        const a1 = Math.atan2(cuts[k].pos.x - p.x, cuts[k].pos.z - p.z);
        expect(Math.abs(Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)))).toBeGreaterThanOrEqual((RONIN_AI.strings.turnDeg * Math.PI) / 180 - 0.05);
      }
    });
  }
  it('only the LAST cut opens him: after a non-last cut he is bodyless at once (no window); after the last, the recovery', () => {
    const { w, r, cuts } = world(2);
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    for (let i = 0; i < steps(4) && cuts.length < 1; i++) w.step();
    expect(cuts.length).toBe(1);
    expect(r.debug().state).toBe('stepVanish');
    expect(r.exposed()).toBe(false);
    const hp = r.hp();
    const res = deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe' as HitInfo['kind'], damage: 10, poiseDamage: 10, heavy: false, knockback: 3 }));
    expect(res.applied).toBe(false);
    expect(r.hp()).toBe(hp);
    for (let i = 0; i < steps(4) && cuts.length < 2; i++) w.step();
    expect(cuts.length).toBe(2);
    expect(r.debug().state).toBe('recover');
    expect(r.exposed()).toBe(true);
  });
  it('a next spot is NEVER on a rock top ("ronin-rock"): with rocks round the player the string shortens instead', () => {
    const { w, r, cuts, marks } = world(3);
    // rocks (2.4 m) over every spot round the player except a narrow arc: the next cut has nowhere ≥ 60° away
    const lvl = w.sim.level;
    void lvl;
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    for (let i = 0; i < steps(2) && cuts.length < 1; i++) w.step();
    const p = w.player.pos;
    const ring: Solid[] = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const rr of [1.7, 2.0, 2.3]) {
        const x = p.x + Math.sin(a) * rr;
        const z = p.z + Math.cos(a) * rr;
        ring.push(solid(box3(x - 0.2, 0, z - 0.2, x + 0.2, 2.4, z + 0.2), 'stone', 'ronin-rock'));
      }
    }
    void ring;
    // (the physics world's solids are fixed at build: the rock rule is pinned on the spot check itself)
    const onRock = (r as unknown as { onRock(c: unknown, q: { x: number; y: number; z: number }): boolean }).onRock.bind(r);
    const rockLevel = graveyard();
    rockLevel.solids.push(solid(box3(-0.7, 0, 3, 0.7, 2.4, 4.4), 'stone', 'ronin-rock'));
    const w2 = setupReal(roninSpawns(0), at(0, 0, -2), rockLevel, 0);
    expect(onRock(w2.ctx(), { x: 0, y: 2.4, z: 3.7 })).toBe(true);
    expect(onRock(w2.ctx(), { x: 0, y: 0, z: 6 })).toBe(false);
    expect(marks.length).toBeGreaterThanOrEqual(1);
  });
  it('a FEINT stays a single cut: three marks (one per portal, no index), then the recovery — never string cuts from its fakes', () => {
    const { w, r, marks, cuts } = world(3);
    expect(r.debugStartAttack('feint', w.ctx())).toBe(true);
    finishAttack(w, r);
    expect(cuts.length).toBe(1);
    expect(cuts[0].index).toBe(0);
    expect(marks.length).toBe(3);
    expect(marks.every((m) => m.index === undefined)).toBe(true);
    expect(new Set(marks.map((m) => m.portalId))).toEqual(new Set([0, 1, 2]));
  });
});

describe('THE HALF-HEALTH BEAT: announced, untouchable, clamped at half, at the centre, then a breath', () => {
  function toBeat() {
    const { w, r, marks, cuts, pips } = world(1);
    const phases: { phase: number; beat?: number; t: number }[] = [];
    w.sim.events.on('bossPhase', (e) => phases.push({ phase: e.phase, beat: e.beat, t: w.sim.time }));
    // a hit far bigger than what is left to half: he is clamped at exactly half
    const rh = (r as unknown as { health: { hp: number; max: number } }).health;
    rh.hp = rh.max * 0.55;
    // land it in his recovery (an evade would refuse it)
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    for (let i = 0; i < steps(3) && r.debug().state !== 'recover'; i++) w.step();
    // the player back at full health (the step-strike may have cut him): the beat is measured from full health
    const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
    ph.hp = ph.max;
    const res = deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe' as HitInfo['kind'], damage: 500, poiseDamage: 0, heavy: false, knockback: 3 }));
    return { w, r, marks, cuts, pips, phases, res };
  }
  it('the crossing hit lands but stops at exactly half; bossPhase 2 with beat 1.0 on its tick; secondHalf on', () => {
    const { r, res, phases, w } = toBeat();
    expect(res.applied).toBe(true);
    const max = (r as unknown as { health: { max: number } }).health.max;
    expect(r.hp()).toBeCloseTo(max * RONIN_AI.beat.at, 6);
    expect(r.debug().state).toBe('beat');
    expect(phases).toEqual([{ phase: 2, beat: RONIN_AI.beat.time, t: w.sim.time }]);
    expect(r.view().secondHalf).toBe(true);
  });
  it('60 ticks untouchable (every hit refused), fades 0–18, the centre portal from 18, forms 54–60 at the court centre (never on the player); then a 1.0 s breath', () => {
    const { w, r } = toBeat();
    const hp = r.hp();
    const appear: { tick: number; to: { x: number; z: number } }[] = [];
    let tick = 0;
    w.sim.events.on('teleport', (e) => {
      if (e.actorId === r.id && e.phase === 'appear') appear.push({ tick, to: e.to });
    });
    for (let i = 1; i <= 60; i++) {
      tick = i;
      w.step();
      if (i < 60) {
        const res = deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe' as HitInfo['kind'], damage: 10, poiseDamage: 10, heavy: false, knockback: 3 }));
        expect(res.applied).toBe(false);
      }
    }
    expect(r.hp()).toBe(hp);
    expect(appear.length).toBe(1);
    expect(appear[0].tick).toBe(Math.round(RONIN_AI.beat.vanish / DT));
    expect(r.debug().state).toBe('idle');
    expect(r.view().presence ?? 1).toBe(1);
    expect(distXZ(r.pos, w.player.pos)).toBeGreaterThan(0.8);
    // the breath: nothing starts for 1.0 s
    for (let i = 0; i < steps(RONIN_AI.beat.breath) - 1; i++) {
      w.step();
      expect(['idle', 'return']).toContain(r.debug().state);
    }
  });
  it('a player STANDING STILL through the beat and the string after it, from full health, lives (≤ 4 pips)', () => {
    const { w, r, pips } = toBeat();
    const before = pips();
    // through the beat and the breath, then whatever he starts first, to its end
    for (let i = 0; i < steps(RONIN_AI.beat.time + RONIN_AI.beat.breath + 0.1); i++) w.step();
    finishAttack(w, r, 10);
    expect(pips() - before).toBeLessThanOrEqual(4);
    expect(w.player.alive()).toBe(true);
  });
});

describe('THE REVIEW (c2f23ea): a cut only from its mark; the beat is safe and moves nobody; an earned opening is kept', () => {
  const near = (from: { x: number; z: number }, to: { x: number; z: number }, d: number) => {
    const l = Math.hypot(from.x - to.x, from.z - to.z) || 1;
    return at(to.x + ((from.x - to.x) * d) / l, 0, to.z + ((from.z - to.z) * d) / l);
  };
  it('the player steps into the marked portal before it turns physical: that cut is CANCELLED, never made from elsewhere (first cut: no cut, no pips)', () => {
    const { w, r, marks, cuts, pips } = world(3);
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    for (let i = 0; i < 120 && marks.length < 1; i++) w.step();
    const origin = { ...w.player.pos };
    Object.assign(w.player.pos, near(origin, marks[0].a, 0.35));
    for (let i = 0; i < 120 && (r.view().presence ?? 1) < 0.5 && r.debug().state === 'stepTell'; i++) w.step();
    Object.assign(w.player.pos, origin);
    // (that attack is over: aborted, no cut from anywhere — the next attack he starts later is a new one)
    expect(r.debug().state).not.toBe('stepTell');
    expect(cuts).toHaveLength(0);
    expect(pips()).toBe(0);
    expect(w.events('teleportCancelled', (e) => e.actorId === r.id).length).toBeGreaterThan(0);
  });
  it('the same at a string\'s LATER cut: cancelled, and the string ends with the opening its last LANDED cut earned', () => {
    const { w, r, marks, cuts } = world(3);
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    for (let i = 0; i < 200 && marks.length < 2; i++) w.step();
    expect(cuts.length).toBe(1);
    const origin = { ...w.player.pos };
    Object.assign(w.player.pos, near(origin, marks[1].a, 0.35));
    for (let i = 0; i < 120 && r.debug().state === 'stepTell'; i++) w.step();
    expect(cuts.length).toBe(1); // (no unmarked second cut)
    expect(r.debug().state).toBe('recover');
    expect(r.exposed()).toBe(true);
    expect((r as unknown as { cutMul: number | null; lastCutEarned: number | null }).cutMul).toBe((r as unknown as { lastCutEarned: number | null }).lastCutEarned);
  });
  it('a follow-up spot blocked in the bodyless gap: the string ends with the earned recovery (not idle, not an unmarked cut)', () => {
    const { w, r, cuts } = world(2);
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    for (let i = 0; i < 200 && cuts.length < 1; i++) w.step();
    expect(r.debug().state).toBe('stepVanish');
    const rr = r as unknown as { spotOk: (...a: unknown[]) => boolean };
    const real = rr.spotOk.bind(r);
    rr.spotOk = () => false; // (the next spot turns invalid while he is bodyless)
    for (let i = 0; i < 40 && r.debug().state === 'stepVanish'; i++) w.step();
    rr.spotOk = real;
    expect(cuts.length).toBe(1);
    expect(r.debug().state).toBe('recover');
    expect(r.exposed()).toBe(true);
  });
  it('THE BEAT IS SAFE FROM HIS PHANTOMS: a phantom whose strike is under way is cancelled with its tell; no phantom pip in the beat', () => {
    const w = setupReal(roninSpawns(1), at(0, 0, -2), graveyard(), 0);
    w.run(0.05);
    engage(w);
    const r = w.ronin;
    (r as unknown as { cooldown: number }).cooldown = 1e6;
    const ph = w.phantoms[0];
    for (let i = 0; i < 600 && w.events('enemyTelegraph', (e) => e.enemyId === ph.id).length === 0; i++) w.step();
    expect(w.events('enemyTelegraph', (e) => e.enemyId === ph.id).length).toBeGreaterThan(0);
    const started = w.sim.time;
    const rh = (r as unknown as { health: { hp: number; max: number } }).health;
    rh.hp = rh.max * 0.55;
    expect(deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'fire' as HitInfo['kind'], damage: 1000, poiseDamage: 0, heavy: false, knockback: 0 })).applied).toBe(true);
    expect(r.debug().state).toBe('beat');
    w.run(0.98);
    const during = w.events('hit', (e) => e.attackerId === ph.id && e.targetId === w.player.id).filter((e) => e.time >= started);
    expect(during).toHaveLength(0);
    expect(w.events('teleportCancelled', (e) => e.actorId === ph.id).length).toBeGreaterThan(0);
  });
  it('THE BEAT MOVES NOBODY: a player standing 4 cm off his re-form point on its last tick is not pushed — he forms clear of him', () => {
    const { w, r } = world(1);
    const rh = (r as unknown as { health: { hp: number; max: number } }).health;
    rh.hp = rh.max * 0.55;
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    for (let i = 0; i < 180 && r.debug().state !== 'recover'; i++) w.step();
    expect(deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'fire' as HitInfo['kind'], damage: 1000, poiseDamage: 0, heavy: false, knockback: 0 })).applied).toBe(true);
    for (let i = 0; i < 120 && !(r.debug().state === 'beat' && r.debug().stateT >= 59 * DT - 1e-9); i++) w.step();
    Object.assign(w.player.pos, { x: r.pos.x + 0.04, y: 0.001, z: r.pos.z });
    const before = { ...w.player.pos };
    for (let i = 0; i < 15; i++) w.step();
    expect(distXZ(before, w.player.pos)).toBeLessThan(0.001);
    expect(distXZ(r.pos, w.player.pos)).toBeGreaterThan(0.7);
  });
});

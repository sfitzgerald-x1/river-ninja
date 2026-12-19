// K-FINISH — the fodder-kill reward on the bandit and the Bandit King (shared REWARD; the receiver rule every class
// follows): a 'finisher' is LETHAL only from the LIVING PLAYER while the bandit is finishable ON THAT TICK (staggered,
// knocked down or getting up), or with the streak's tier-3 marker on a wounded bandit not lying in wait, rising or dead;
// otherwise it lands as an ordinary non-heavy swipe with its stated damage, never `executed`. The King is never
// finishable; he bleeds ink beads (2/3, 1/3) that a sword hit takes only inside a break the player caused.
import { describe, expect, it, vi } from 'vitest';
import { KING_TEST } from './king';
import type { Actor, HitKind } from '../../core/contract';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { KNOCKDOWN, NINJA, REWARD } from '../shared/tuning';
import { CAMP, campLevel, kingSpawn } from './arena';
import type { BanditActor } from './bandit';
import { at, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

type W = ReturnType<typeof setupReal>;
const FIN = 'finisher' as HitKind;
const road = () => setupReal([spawn(901, at(0, 0, 3), Math.PI, { groupId: 91 }), spawn(902, at(3, 0, 3), Math.PI, { groupId: 91 })], at(0, 0, 0), campLevel(), 0, { autoRespawn: false });
const bandit = (w: W, id = 901) => w.bandits().find((b) => b.id === id)! as BanditActor;
const finisher = (w: W, t: Actor, from: Actor = w.player, extra: object = {}) => deliverHit(w.ctx(), t, { ...makeHit(from, t, { kind: FIN, damage: 5, knockback: 0 }), ...extra });
const stagger = (w: W, b: BanditActor) => deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 1, heavy: true, knockback: 0 }));
const sweep = (w: W, b: BanditActor) => deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'legSweep' as HitKind, damage: 1, knockback: 0 }));
const lastHit = (w: W, id: number) => w.events('hit', (p) => p.targetId === id).at(-1)!.p;

describe('K-FINISH: the bandit is finishable while open — staggered, knocked down or getting up', () => {
  it(`windows: stagger ${NINJA.staggerTime} s, down ${KNOCKDOWN.down} s + getting up ${KNOCKDOWN.getUp} s — finishable on every tick of each, and not after`, () => {
    for (const open of ['stagger', 'sweep'] as const) {
      const w = road();
      w.run(0.2);
      const b = bandit(w);
      expect(b.finishable()).toBe(false);
      (open === 'stagger' ? stagger : sweep)(w, b);
      let ticks = 0;
      while (b.finishable() && ticks < 200) {
        expect((b.view() as { finishable?: boolean }).finishable).toBe(true);
        w.step();
        ticks++;
      }
      const want = open === 'stagger' ? NINJA.staggerTime : KNOCKDOWN.down + KNOCKDOWN.getUp;
      expect(ticks / 60).toBeGreaterThan(want - 0.05);
      expect(ticks / 60).toBeLessThan(want + 0.05);
    }
  });

  it('an EXECUTION: the living player on a finishable bandit → lethal whatever its health, `executed`, the event says finisher; tokens released that tick; the corpse holds the finished pose IN PLACE for 0.6 s facing him, then drops', () => {
    const w = road();
    w.run(0.2);
    const b = bandit(w);
    stagger(w, b);
    const r = finisher(w, b) as HitResultEx;
    expect(r).toMatchObject({ applied: true, killed: true, executed: true });
    expect(lastHit(w, b.id)).toMatchObject({ kind: 'finisher', killed: true });
    expect(b.alive()).toBe(false);
    expect(b.view().anim as string).toBe('finished');
    const sq = (b as unknown as { squad: { melee: Set<number> } }).squad;
    expect(sq.melee.has(b.id)).toBe(false);
    const pos = { ...b.pos };
    let held = 0;
    while ((b.view().anim as string) === 'finished' && held < 100) {
      expect(b.pos).toEqual(pos);
      w.step();
      held++;
    }
    expect(held / 60).toBeCloseTo(REWARD.finisher.duration, 1);
    expect(b.view().anim).toBe('dead');
  });

  it('an AIRBORNE executed bandit (knocked off its feet) is held in place for the pose, then falls', () => {
    const w = road();
    w.run(0.2);
    const b = bandit(w);
    stagger(w, b);
    Object.assign(b.pos, { y: 2 });
    expect(finisher(w, b).executed).toBe(true);
    for (let n = 0; n < 30; n++) {
      w.step();
      expect(b.pos.y).toBe(2);
    }
    w.run(1.5);
    expect(b.pos.y).toBeLessThan(0.1);
  });

  it('NOT finishable (unhurt, not open) → an ordinary non-heavy swipe with its stated damage: event kind swipe, heavy false, never executed — even when that damage kills', () => {
    const w = road();
    w.run(0.2);
    const b = bandit(w);
    const r = finisher(w, b) as HitResultEx;
    expect(r.executed).toBeUndefined();
    expect(r).toMatchObject({ applied: true, damage: 5, killed: false });
    expect(lastHit(w, b.id)).toMatchObject({ kind: 'swipe', heavy: false });
    expect(b.alive()).toBe(true);
    // the same degraded finisher that happens to kill is still not an execution
    const w2 = road();
    w2.run(0.2);
    const b2 = bandit(w2);
    const r2 = deliverHit(w2.ctx(), b2, makeHit(w2.player, b2, { kind: FIN, damage: 999, knockback: 0 }));
    expect(r2.killed).toBe(true);
    expect(r2.executed).toBeUndefined();
    expect(lastHit(w2, b2.id)).toMatchObject({ kind: 'swipe', heavy: false });
  });

  it('from anyone but the LIVING player (a mate, a dead player) a finisher is never lethal', () => {
    const w = road();
    w.run(0.2);
    const b = bandit(w);
    const mate = bandit(w, 902);
    stagger(w, b);
    expect(finisher(w, b, mate).executed).toBeUndefined();
    expect(b.alive()).toBe(true);
    for (let i = 0; i < 120 && w.player.alive(); i++) {
      deliverHit(w.ctx(), w.player, makeHit(mate, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
      w.step();
    }
    expect(w.player.alive()).toBe(false);
    const b2 = bandit(w, 902);
    stagger(w, b2);
    expect(finisher(w, b2).executed).toBeUndefined();
  });

  it("the streak's TIER-3 marker: a wounded bandit (≤ half health) is executed open or not; an unwounded one is not; never one lying in wait", () => {
    const w = road();
    w.run(0.2);
    const b = bandit(w);
    expect(finisher(w, b, w.player, { finisherTier3: true }).executed).toBeUndefined(); // 5 of its health: not wounded
    deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: b.maxHp() * 0.5, knockback: 0 }));
    w.run(1);
    expect(b.wounded()).toBe(true);
    expect(b.finishable()).toBe(false);
    expect(finisher(w, b, w.player, { finisherTier3: true }).executed).toBe(true);
    // a wounded lurker is not finishable even at tier 3
    const goal = at(-40, 0, -40);
    const w3 = setupReal([spawn(910, at(-45, 0, -36), 0, { groupId: 92, ambush: { at: goal, radius: 2.5 } })], at(-45, 0, -50), campLevel(), 0, { autoRespawn: false });
    w3.step();
    const l = bandit(w3, 910);
    (l as unknown as { health: { hp: number } }).health.hp = 10;
    expect(l.isLurking()).toBe(true);
    expect(l.wounded()).toBe(false);
    expect(l.finishable()).toBe(false);
  });
});

describe("K-FINISH: the King's henchmen are fodder; the King is never finishable and bleeds two beads", () => {
  const sitters = () => [0, 1, 2].map((i) => spawn(650 + i, at(CAMP.fire.x - 1.5 + i * 1.5, 0, CAMP.fire.z + 1.6), Math.PI, { groupId: CAMP.groupId, rest: 'sit' }));
  it('a henchman staggered INSIDE the King\'s opening is executed; the hold keeps his mates from starting a wind-up meanwhile, but does not stop the King once his opening ends', () => {
    const w = setupReal([kingSpawn(), ...sitters()], at(CAMP.fire.x, 0, CAMP.fire.z - 1.5), campLevel(), 0, { autoRespawn: false });
    const k = w.king();
    w.run(0.3);
    k.notice(w.ctx(), w.player.pos, 'hit');
    w.run(0.5);
    // a poise break: his opening (the hold)
    for (let i = 0; i < 40 && !k.inOpening(); i++) deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 1, poiseDamage: 40, knockback: 0 }));
    expect(k.inOpening()).toBe(true);
    const h = w.bandits().find((b) => b.alive() && b.groupId === CAMP.groupId)!;
    stagger(w, h);
    expect(h.finishable()).toBe(true);
    expect(finisher(w, h).executed).toBe(true);
    const others = w.bandits().filter((b) => b.alive() && b !== h);
    while (k.inOpening()) {
      const before = new Map(others.map((o) => [o, o.debug().action]));
      w.step();
      // a wind-up STARTED on a tick that ended with him still in his opening would break the hold (one started on the
      // tick his opening ended is the hold ending on time)
      if (k.inOpening()) for (const o of others) expect(before.get(o) !== 'windup' && o.debug().action === 'windup').toBe(false);
    }
  });

  it('the King: a finisher lands as an ordinary non-heavy swipe (his armour applies), never executed; finishable() false', () => {
    const w = setupReal([kingSpawn()], at(4, 0, 3.5), campLevel(), 0, { henchmen: false, autoRespawn: false });
    const k = w.king();
    w.run(0.2);
    expect(k.finishable()).toBe(false);
    expect((k.view() as { finishable?: boolean }).finishable).toBe(false);
    const r = finisher(w, k);
    expect(r.executed).toBeUndefined();
    expect(k.alive()).toBe(true);
    expect(lastHit(w, k.id)).toMatchObject({ kind: 'swipe', heavy: false });
  });

  it('beads: 0 → 1 below 2/3 → 2 below 1/3, kept until taken; takeInkBead only in a stun or a poise break (never in a recovery); a reset fight starts with none', () => {
    const w = setupReal([kingSpawn()], at(4, 0, 3.5), campLevel(), 0, { henchmen: false, autoRespawn: false });
    const k = w.king();
    w.run(0.2);
    k.notice(w.ctx(), w.player.pos, 'hit');
    const health = (k as unknown as { health: { hp: number } }).health;
    const beads = () => (k.view() as { inkBeads?: number }).inkBeads;
    expect(beads()).toBe(0);
    expect(k.takeInkBead()).toBe(false);
    const cut = (to: number) => deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: Math.max(0, health.hp - to) / 0.5 + 1e-6, poiseDamage: 0, knockback: 0 }));
    health.hp = k.maxHp() * (2 / 3) + 0.5;
    cut(k.maxHp() * (2 / 3) - 1);
    expect(beads()).toBe(1);
    health.hp = k.maxHp() * (1 / 3) + 0.5;
    cut(k.maxHp() * (1 / 3) - 1);
    expect(beads()).toBe(2);
    // a recovery is not a break the player caused
    const st = k as unknown as { state: string };
    st.state = 'recover';
    expect(k.takeInkBead()).toBe(false);
    st.state = 'stun';
    expect(k.takeInkBead()).toBe(true);
    expect(beads()).toBe(1);
    st.state = 'stagger';
    expect(k.takeInkBead()).toBe(true);
    expect(beads()).toBe(0);
    expect(k.takeInkBead()).toBe(false);
    // the reset (the player backs out beyond the leash): a fresh fight bleeds afresh
    st.state = 'approach';
    // (the camp before the open-arena ruling: today only the player's death resets him)
    KING_TEST.legacyCamp = true;
    try {
      Object.assign(w.player.pos, at(0, 0, -60));
      w.run(1);
    } finally {
      KING_TEST.legacyCamp = false;
    }
    expect(k.bossInfo().engaged).toBe(false);
    expect(k.hp()).toBe(k.maxHp());
    expect(beads()).toBe(0);
  });
});

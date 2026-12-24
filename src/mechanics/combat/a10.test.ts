// A10 — THE FODDER-KILL REWARD (shared REWARD): the finisher (kills, heals whole pips, protection), the ink spill,
// the kill streak (ends only when hit), the bleeding boss. Real Player and kit.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { buildHudView } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { ABILITY, REWARD } from '../shared/tuning';
import { CUE_FINISH, FINISHER_OPENERS } from './playerCombat';
import { finishable } from './reward';
import { TrainingDummy } from '../shared/testing/stubs';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const ALERT = { awareness: 'alert' as const };

/**
 * The receivers' FINISHER RULE (the enemies' E-FINISH.1, emulated on the test dummies): a hit of kind 'finisher' from
 * the living player is lethal only if the target is finishable on that tick by its own flag, or the hit carries the
 * tier-3 marker and the target is wounded; otherwise it is an ordinary light hit with the hit's own damage.
 */
const validateFinishers = (d: TrainingDummy) => {
  const own = d.receiveHit.bind(d);
  d.receiveHit = (hit, ctx) => {
    if ((hit.kind as string) === 'finisher') {
      const pl = ctx.player;
      const byPlayer = !!pl && pl.alive() && hit.attackerId === pl.id;
      const wounded = d.hp() <= d.maxHp() * REWARD.streak.tier3FinishHpFrac + 1e-9;
      const lethal = byPlayer && (finishable(d) || ((hit as { finisherTier3?: boolean }).finisherTier3 === true && wounded));
      if (lethal) {
        const res = own({ ...hit, damage: d.hp() + 1, pierce: true } as typeof hit, ctx);
        return res.killed ? { ...res, executed: true } : res;
      }
      hit = { ...hit, kind: 'swipe', heavy: false } as typeof hit; // (degraded: an ordinary non-heavy light hit)
    }
    return own(hit, ctx);
  };
};
const arena = (dummies: Parameters<typeof makeArena>[3] = []) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies);
  for (const d of w.ds) validateFinishers(d);
  w.settle();
  for (const id of ['berserk', 'fire', 'phase'] as const) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
const view = (w: Arena, pressed: string[] = [], down: string[] = []): InputState => {
  const i = w.input(down as never, pressed as never);
  const c = chestOf(w.p);
  i.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z - 3 };
  i.aimDir = { x: 0, y: 0, z: 1 };
  i.cameraYaw = 0;
  return i;
};
const ev = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
const hud = (w: Arena) => w.kit.combat.hud() as unknown as { prompt: string | null; affordances: string[]; streak: { count: number; tier: number; best: number } };
/** Mark `a` finishable (its own flag) and — with `w` — record it as OPENED by one of the player's openers (a hit event
 *  of `kind` from him; the finisher needs both). */
const markFinishable = (a: Actor, w?: Arena, kind = 'heavy') => {
  Object.assign(a, { finishable: true });
  if (w) w.sim.events.emit('hit', { attackerId: w.p.id, targetId: a.id, pos: { ...a.pos }, damage: 0, kind: kind as never, dir: { x: 0, y: 0, z: 1 }, killed: false, heavy: true });
  return a;
};
/** Cost the player `pips` (an enemy slash from 1 m ahead). */
const hurt = (w: Arena, pips = 1) => {
  const ctx = w.sim.context(emptyInput(), FIXED_DT);
  const from = { id: 999, pos: { x: w.p.pos.x, y: 0, z: w.p.pos.z + 1 } };
  deliverHit(ctx, w.p, makeHit(from, w.p, { kind: 'enemySlash', damage: pips, knockback: 1, heavy: false }));
  w.step(view(w), stepAt(1.2)); // the hurt plays out
};
const finish = (w: Arena) => {
  w.step(view(w), 1);
  w.step(view(w, ['attack']));
  w.step(view(w), stepAt(REWARD.finisher.duration) + 2);
};

describe('A10 THE FINISHER', () => {
  useDepth(ALL_ON);
  it('an enemy that comes back at a death (forgetKills) is finished again: the finisher heals him both times; without the rewind it does not', () => {
    const w = arena();
    const attempt = () => {
      hurt(w, 2);
      const d = new TrainingDummy(dummy(50, { x: w.p.pos.x, y: w.p.pos.y, z: w.p.pos.z + 1.6 }, { hp: 80, ...ALERT }));
      validateFinishers(d);
      w.sim.add(d);
      markFinishable(d, w);
      w.clear();
      finish(w);
      expect(d.alive()).toBe(false);
      return ev(w, 'heal');
    };
    const dieAndResume = (rewind: boolean) => {
      deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit({ id: 999, pos: { x: w.p.pos.x, y: 0, z: w.p.pos.z + 1 } }, w.p, { kind: 'enemySlash', damage: 99, knockback: 1, heavy: false }));
      w.step(view(w));
      expect(w.p.alive()).toBe(false);
      w.sim.actors = w.sim.actors.filter((x) => x.id !== 50);
      if (rewind) w.kit.combat.forgetKills([50]);
      const ctx = w.sim.context(emptyInput(), FIXED_DT);
      w.p.respawn(AT(-20, 0), ctx);
      w.p.restore!(ctx);
      w.step(view(w), stepAt(1.5));
    };
    const healed = [{ amount: REWARD.streak.finisherHeal[0], source: 'finisher' }];
    expect(attempt()).toEqual(healed);
    dieAndResume(true);
    expect(attempt()).toEqual(healed);
    dieAndResume(false);
    expect(attempt()).toEqual([]);
  });
  it('the `Finish` prompt never outlives its enemy: gone at once when forgetKills names it (another id leaves it), and with the player\'s death', () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 80, ...ALERT })]);
    markFinishable(w.ds[0], w);
    w.step(view(w), 2);
    expect(hud(w).prompt).toBe('Finish');
    // no update between the call and the look: what the HUD would show during the spawn-in
    w.kit.combat.forgetKills([51]);
    expect(hud(w).prompt).toBe('Finish');
    w.kit.combat.forgetKills([50]);
    expect(hud(w).prompt).toBeNull();
    // and by the death alone
    markFinishable(w.ds[0], w);
    w.step(view(w), 2);
    expect(hud(w).prompt).toBe('Finish');
    deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit({ id: 999, pos: { x: w.p.pos.x, y: 0, z: w.p.pos.z + 1 } }, w.p, { kind: 'enemySlash', damage: 99, knockback: 1, heavy: false }));
    w.step(view(w));
    expect(w.p.alive()).toBe(false);
    expect(hud(w).prompt).toBeNull();
  });
  it("the prompt shows on a finishable enemy in front within range; the attack button executes it (kind 'finisher', lethal) and heals a whole pip", () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 80, ...ALERT })]);
    hurt(w, 2);
    const hp0 = w.p.hp();
    markFinishable(w.ds[0], w);
    w.step(view(w), 2);
    expect(hud(w).prompt).toBe('Finish');
    expect(hud(w).affordances).toContain(CUE_FINISH);
    finish(w);
    expect(ev(w, 'finisher')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
    expect(ev(w, 'playerKill')[0].how).toBe('finisher'); // (the hit's kind is 'finisher' once shared FEEL has its entry)
    expect(w.p.hp()).toBe(hp0 + REWARD.streak.finisherHeal[0]);
    expect(ev(w, 'heal')).toEqual([{ amount: REWARD.streak.finisherHeal[0], source: 'finisher' }]);
  });
  it('THE OPENER RULE: a finishable target is a finisher only when one of HIS openers opened it (launcher, leg sweep, heavy stroke) — never a light hit, incl. the combo\'s third; the record expires with the opener\'s window', () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 999, ...ALERT })]);
    markFinishable(w.ds[0]); // finishable by its own flag, opened by nobody
    w.step(view(w), 2);
    expect(hud(w).prompt).toBeNull();
    markFinishable(w.ds[0], w, 'swipe'); // a LIGHT hit (the combo's third is kind 'swipe'): still no finisher
    w.step(view(w), 2);
    expect(hud(w).prompt).toBeNull();
    for (const [kind, ticks] of Object.entries(FINISHER_OPENERS)) {
      markFinishable(w.ds[0], w, kind);
      w.step(view(w), 1);
      expect(hud(w).prompt, kind).toBe('Finish');
      w.step(view(w), ticks + 1); // past the opener's window
      expect(hud(w).prompt, `${kind} after ${ticks} ticks`).toBeNull();
    }
    // a record ends when the target LEAVES the finishable state (a new state needs a new opener)
    markFinishable(w.ds[0], w, 'launcher');
    w.step(view(w), 1);
    Object.assign(w.ds[0], { finishable: false });
    w.step(view(w), 2);
    Object.assign(w.ds[0], { finishable: true });
    w.step(view(w), 1);
    expect(hud(w).prompt).toBeNull();
  });
  it('no prompt on a non-finishable enemy, beyond range, or outside the soft cone; an ordinary kill heals nothing', () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 1, ...ALERT }), dummy(51, AT(-20, 3.5), ALERT), dummy(52, AT(-18, -0.3), ALERT)]);
    markFinishable(w.ds[1], w);
    markFinishable(w.ds[2], w);
    w.step(view(w), 2);
    expect(hud(w).prompt).toBeNull();
    hurt(w, 1);
    const hp0 = w.p.hp();
    w.step(view(w, ['attack']));
    w.step(view(w), 30);
    expect(w.ds[0].alive()).toBe(false);
    expect(w.p.hp()).toBe(hp0);
    expect(ev(w, 'heal')).toHaveLength(0);
  });
  it(`PROTECTED for ${REWARD.finisher.protect} s then exposed; a second finisher inside protectGap still kills, unprotected`, () => {
    const w = arena([dummy(50, AT(-20, 1.6), ALERT), dummy(51, AT(-20.4, 1.7), ALERT)]);
    markFinishable(w.ds[0], w);
    w.step(view(w), 2);
    w.step(view(w, ['attack']));
    const prot: boolean[] = [];
    for (let k = 0; k < stepAt(REWARD.finisher.duration); k++) {
      prot.push(!!w.directives.at(-1)!.invulnerable);
      w.step(view(w));
    }
    expect(prot.filter(Boolean).length).toBe(stepAt(REWARD.finisher.protect));
    expect(prot.at(-1)).toBe(false);
    markFinishable(w.ds[1], w);
    w.step(view(w), 2);
    w.step(view(w, ['attack']));
    expect(w.directives.at(-1)!.invulnerable).toBeFalsy();
    w.step(view(w), stepAt(REWARD.finisher.duration) + 1);
    expect(w.ds[1].alive()).toBe(false);
  });
});

describe('A10 THE STREAK, THE INK SPILL, THE BLEEDING BOSS', () => {
  useDepth(ALL_ON);
  /** A 1-HP dummy 1.6 m in front, killed by one swipe. */
  const swipeKill = (w: Arena, id: number) => {
    const d = new TrainingDummy(dummy(id, { x: w.p.pos.x, y: w.p.pos.y, z: w.p.pos.z + 1.6 }, { hp: 1, ...ALERT }));
    w.sim.add(d);
    w.step(view(w), 1);
    w.step(view(w, ['attack']));
    w.step(view(w), 40);
    expect(d.alive()).toBe(false);
    return d;
  };
  it('consecutive kills climb the tiers; playerKill weight = the tier BEFORE the kill; an actor counts once; damage ends it (streakEnd hit), a Berserk-refused hit does not; best is kept', () => {
    const w = arena();
    for (let k = 0; k < 4; k++) swipeKill(w, 60 + k);
    const kills = ev(w, 'playerKill');
    expect(kills.map((e) => e.weight)).toEqual([1, 1, 1, REWARD.streak.weight[1]]);
    expect(kills.map((e) => e.how)).toEqual(['hit', 'hit', 'hit', 'hit']);
    expect(hud(w).streak).toEqual({ count: 4, tier: 1, best: 4 });
    // the same body reported killed again scores nothing
    w.sim.events.emit('hit', { attackerId: w.p.id, targetId: 63, pos: { x: 0, y: 0, z: 0 }, damage: 1, kind: 'swipe', dir: { x: 0, y: 0, z: 1 }, killed: true, heavy: false });
    w.step(view(w), 2);
    expect(hud(w).streak.count).toBe(4);
    // Berserk turns a hit away: not damage
    w.step(view(w, ['ability1' as Action]));
    hurt(w, 1);
    expect(ev(w, 'streakEnd')).toHaveLength(0);
    w.step(view(w), stepAt(ABILITY.berserk.duration) + 2);
    hurt(w, 1);
    expect(ev(w, 'streakEnd')).toEqual([{ count: 4, reason: 'hit' }]);
    expect(hud(w).streak).toEqual({ count: 0, tier: 0, best: 4 });
  });
  it('ink spill: a finisher kill adds 2 s × finisherMul toward the Fire charge in progress and takes 1.5 s × 2 off Berserk\'s cooldown (never while it is active)', () => {
    const w = arena();
    // a Berserk, run out: its cooldown starts
    w.step(view(w, ['ability1' as Action]));
    w.step(view(w), stepAt(ABILITY.berserk.duration) + 2);
    // spend a Fire charge (a tap; spent at the release — free-aimed: nobody in front yet)
    w.step(view(w, ['ability2' as Action]));
    w.step(view(w), stepAt(ABILITY.fire.startup) + 2);
    const v0 = w.kit.combat.hud().abilities!;
    const fire0 = v0.find((v) => v.id === 'fire')!.cooldown;
    const bers0 = v0.find((v) => v.id === 'berserk')!.cooldown;
    w.clear();
    const d = new TrainingDummy(dummy(50, { x: w.p.pos.x, y: w.p.pos.y, z: w.p.pos.z + 1.6 }, ALERT));
    validateFinishers(d);
    w.sim.add(d);
    markFinishable(d, w);
    finish(w);
    const sp = ev(w, 'inkSpill')[0] as { fire: number; berserk: number; tier: number };
    const mul = REWARD.spill.finisherMul;
    expect(sp.fire).toBeCloseTo(REWARD.spill.fire * mul, 6);
    expect(sp.berserk).toBeCloseTo(REWARD.spill.berserk * mul, 6);
    const v1 = w.kit.combat.hud().abilities!;
    const el = (stepAt(REWARD.finisher.duration) + 3) * FIXED_DT;
    expect(v1.find((v) => v.id === 'fire')!.cooldown).toBeCloseTo(fire0 - el - REWARD.spill.fire * mul, 1);
    expect(v1.find((v) => v.id === 'berserk')!.cooldown).toBeCloseTo(bers0 - el - REWARD.spill.berserk * mul, 1);
  });
  it('the Phase invisibility\'s spill is paid only by a kill that took an OPENING: an ORDINARY kill adds REWARD.spill.phaseOrdinary (nothing); a FINISHER adds spill.phase × finisherMul', () => {
    const w = arena();
    w.step(view(w, ['ability3' as Action]));
    w.step(view(w), 3);
    swipeKill(w, 70); // the swipe ends the invisibility: its refill runs
    const ph = () => w.kit.combat.hud().abilities!.find((v) => v.id === 'phase')!;
    expect(ev(w, 'inkSpill')[0].phase).toBe((REWARD.spill as { phaseOrdinary?: number }).phaseOrdinary ?? 0);
    const cd0 = ph().cooldown;
    const d = new TrainingDummy(dummy(71, { x: w.p.pos.x, y: w.p.pos.y, z: w.p.pos.z + 1.6 }, { hp: 50, ...ALERT }));
    validateFinishers(d);
    w.sim.add(d);
    markFinishable(d, w);
    finish(w);
    expect(d.alive()).toBe(false);
    const sp = ev(w, 'inkSpill').at(-1)! as { phase: number };
    expect(sp.phase).toBeCloseTo(REWARD.spill.phase * REWARD.spill.finisherMul, 6);
    const el = (stepAt(REWARD.finisher.duration) + 4) * FIXED_DT;
    expect(ph().cooldown).toBeCloseTo(cd0 - el - REWARD.spill.phase * REWARD.spill.finisherMul, 1);
  });
  it(`the BLEEDING BOSS: a sword hit on a boss that yields a bead heals ${REWARD.boss.heal} pip (heal source boss); at full health the bead is not asked for`, () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 999, ...ALERT })]);
    let beads = 2;
    Object.assign(w.ds[0], { takeInkBead: () => (beads > 0 ? (beads--, true) : false) });
    w.step(view(w, ['attack']));
    w.step(view(w), 30);
    expect(beads).toBe(2); // full health: not taken
    hurt(w, 2);
    const hp0 = w.p.hp();
    w.step(view(w, ['attack']));
    w.step(view(w), 30);
    expect(beads).toBe(1);
    expect(w.p.hp()).toBe(hp0 + REWARD.boss.heal);
    expect(ev(w, 'heal').at(-1)).toEqual({ amount: REWARD.boss.heal, source: 'boss' });
  });
});

describe('A10 finishable (the fallback until the receivers publish it)', () => {
  const stub = (view: Record<string, unknown>, hp = 10, maxHp = 40): Actor =>
    ({ alive: () => true, hp: () => hp, maxHp: () => maxHp, view: () => ({ anim: 'idle', ...view }) }) as unknown as Actor;
  it('fodder while staggered / knocked down / launched; a heavy staggered at ≤ half health; never a boss; tier 3: any fodder at ≤ half', () => {
    expect(finishable(stub({ anim: 'stagger' }))).toBe(true);
    expect(finishable(stub({ anim: 'knockdown', ninjaClass: 'bandit' }))).toBe(true);
    expect(finishable(stub({ anim: 'launched', ninjaClass: 'archer' }))).toBe(true);
    expect(finishable(stub({ anim: 'idle' }))).toBe(false);
    expect(finishable(stub({ anim: 'stagger', ninjaClass: 'phantom' }))).toBe(false);
    expect(finishable(stub({ anim: 'stagger', ninjaClass: 'heavy' }, 20, 40))).toBe(true);
    expect(finishable(stub({ anim: 'stagger', ninjaClass: 'heavy' }, 30, 40))).toBe(false);
    expect(finishable(stub({ anim: 'stagger', boss: 'hollowRonin' }))).toBe(false);
    expect(finishable(stub({ anim: 'idle' }, 20, 40), true)).toBe(true);
    expect(finishable(stub({ anim: 'idle' }, 30, 40), true)).toBe(false);
    expect(finishable(stub({ anim: 'idle', finishable: true }))).toBe(true); // the receiver's own flag wins
  });
});

describe('A10 rulings: recovery-cancel finishers, Berserk spill from tier 2, launched range', () => {
  useDepth(ALL_ON);
  const act = (w: Arena) => (w.kit.combat as unknown as { action: { kind: string; t: number; spec: { startup: number; active: number } } | null }).action;
  it('cancelsRecovery: a finisher starts out of the RECOVERY of a swing that hit — never during its start-up or active frames', () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 999, ...ALERT })]);
    w.step(view(w, ['attack']));
    markFinishable(w.ds[0], w);
    // start-up / active: no prompt
    let a = act(w);
    while (a && a.t < a.spec.startup + a.spec.active - 1e-9) {
      expect(hud(w).prompt).toBeNull();
      w.step(view(w));
      a = act(w);
    }
    w.step(view(w));
    expect(act(w)?.kind).toBe('swipe'); // still in its recovery
    expect(hud(w).prompt).toBe('Finish');
    w.step(view(w, ['attack']));
    expect(ev(w, 'finisher')).toHaveLength(1);
    w.step(view(w), stepAt(REWARD.finisher.duration) + 1);
    expect(w.ds[0].alive()).toBe(false);
  });
  it(`Berserk spill: an ORDINARY kill below tier ${REWARD.spill.berserkFromTier} gives none; a FINISHER always does`, () => {
    const w = arena();
    w.step(view(w, ['ability1' as Action]));
    w.step(view(w), stepAt(ABILITY.berserk.duration) + 2); // Berserk ran out: its cooldown runs
    const d1 = new TrainingDummy(dummy(61, { x: w.p.pos.x, y: w.p.pos.y, z: w.p.pos.z + 1.6 }, { hp: 1, ...ALERT }));
    w.sim.add(d1);
    w.step(view(w, ['attack']));
    w.step(view(w), 40);
    expect((ev(w, 'inkSpill')[0] as { berserk: number }).berserk).toBe(0);
    const d2 = new TrainingDummy(dummy(62, { x: w.p.pos.x, y: w.p.pos.y, z: w.p.pos.z + 1.6 }, { hp: 50, ...ALERT }));
    validateFinishers(d2);
    w.sim.add(d2);
    markFinishable(d2, w);
    finish(w);
    expect((ev(w, 'inkSpill')[1] as { berserk: number }).berserk).toBeGreaterThan(0);
  });
  it('IN PLAN with a height tolerance: a target is finishable while its feet are ≤ 2.2 m above and ≤ 1.0 m below the player\'s', () => {
    class Hover extends TrainingDummy {
      override update(): void {}
    }
    for (const [h, want] of [
      [2.1, 'Finish'],
      [2.4, null],
      [-0.9, 'Finish'],
      [-1.2, null],
    ] as const) {
      const w = arena();
      const d = new Hover(dummy(70, { x: w.p.pos.x, y: w.p.pos.y + h, z: w.p.pos.z + 1.6 }, ALERT));
      w.sim.add(d);
      markFinishable(d, w);
      w.step(view(w), 2);
      expect(hud(w).prompt, `${h} m`).toBe(want);
    }
  });
  it(`THE LUNGE: an opened target up to lungeRange (${(REWARD.finisher as { lungeRange?: number }).lungeRange} m in plan) away shows the prompt; the press glides the player to range (${REWARD.finisher.range} m) within lungeTime, protected from its first tick`, () => {
    class Still extends TrainingDummy {
      override update(): void {}
    }
    const F = REWARD.finisher as typeof REWARD.finisher & { lungeRange: number; lungeTime: number };
    const w = arena();
    const z0 = w.p.pos.z;
    const d = new Still(dummy(70, { x: w.p.pos.x, y: w.p.pos.y, z: z0 + 3.4 }, { hp: 50, ...ALERT }));
    validateFinishers(d);
    w.sim.add(d);
    markFinishable(d, w, 'launcher');
    w.step(view(w), 2);
    expect(hud(w).prompt).toBe('Finish');
    w.clear();
    w.step(view(w, ['attack']));
    expect(ev(w, 'finisher')).toHaveLength(1);
    expect(w.directives.at(-1)!.invulnerable).toBe(true); // (protected from the lunge's first tick)
    w.step(view(w), Math.ceil(F.lungeTime / FIXED_DT) + 2);
    expect(Math.hypot(d.pos.x - w.p.pos.x, d.pos.z - w.p.pos.z)).toBeLessThan(F.range + 0.15);
    // beyond lungeRange: no prompt
    const v = arena();
    const e = new Still(dummy(71, { x: v.p.pos.x, y: v.p.pos.y, z: v.p.pos.z + F.lungeRange + 0.4 }, ALERT));
    v.sim.add(e);
    markFinishable(e, v, 'launcher');
    v.step(view(v), 2);
    expect(hud(v).prompt).toBeNull();
  });
  it('THE LUNGE refuses a blocked path (another body on the line → no prompt; a wall across the glide → the press is an ordinary attack)', () => {
    class Still extends TrainingDummy {
      override update(): void {}
    }
    const w = arena();
    const z0 = w.p.pos.z;
    const d = new Still(dummy(70, { x: w.p.pos.x, y: w.p.pos.y, z: z0 + 3.4 }, { hp: 50, ...ALERT }));
    const between = new Still(dummy(72, { x: w.p.pos.x, y: w.p.pos.y, z: z0 + 2.0 }, { hp: 999, ...ALERT }));
    w.sim.add(d);
    w.sim.add(between);
    markFinishable(d, w, 'launcher');
    w.step(view(w), 2);
    expect(hud(w).prompt).toBeNull();
    // a knee-high block across the glide (the chest line clears it): the prompt shows, the press is an ordinary attack
    const v = arena();
    const vz = v.p.pos.z;
    const e = new Still(dummy(73, { x: v.p.pos.x, y: v.p.pos.y, z: vz + 3.4 }, { hp: 50, ...ALERT }));
    validateFinishers(e);
    v.sim.add(e);
    v.sim.physics.setDynamicSolids([wall(9950, v.p.pos.x - 1.5, 0, vz + 1.0, v.p.pos.x + 1.5, 0.6, vz + 1.2) as never]);
    markFinishable(e, v, 'launcher');
    v.step(view(v), 2);
    expect(hud(v).prompt).toBe('Finish');
    v.clear();
    v.step(view(v, ['attack']));
    v.step(view(v), 20);
    expect(ev(v, 'finisher')).toHaveLength(0);
    expect(ev(v, 'swipe').length).toBeGreaterThanOrEqual(1);
    expect(e.alive()).toBe(true);
  });
  it('buildHudView forwards streak (count and best >= 1 after a kill)', () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 10, ...ALERT })]);
    expect(buildHudView(w.sim.actors, w.p).streak).toEqual({ count: 0, tier: 0, best: 0 });
    w.step(view(w, ['attack']));
    w.step(view(w), 25);
    expect(w.ds[0].alive()).toBe(false);
    const s = buildHudView(w.sim.actors, w.p).streak;
    expect(s?.best).toBeGreaterThanOrEqual(1);
    expect(s?.count).toBe(1);
  });
});

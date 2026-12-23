// A10 — STEALTH KILLS HEAL (user: "healing over time should be very slow, as to encourage killing stealthily for
// health") and the FINISHER graded on the receiver's answer (HitResultEx.executed). Real Player and kit.
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, REWARD } from '../shared/tuning';
import { SLIDE_HIT } from './playerCombat';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const ev = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
type Kc = { streak: { count: number }; phase(): string };
const kc = (w: Arena) => w.kit.combat as unknown as Kc;

/** Cost the player `pips` (an enemy slash), then let the hurt and its invulnerability play out. */
const hurt = (w: Arena, pips: number) => {
  const ctx = w.sim.context(emptyInput(), FIXED_DT);
  const from = { id: 999, pos: { x: w.p.pos.x + 5, y: 0, z: w.p.pos.z - 5 } };
  deliverHit(ctx, w.p, makeHit(from, w.p, { kind: 'enemySlash', damage: pips, knockback: 0, heavy: false }));
  w.step(emptyInput(), stepAt(1.2));
};
/** Behind an unaware (or `awareness`) dummy facing away, crouched; the kill from behind. */
const behind = (awareness: 'unaware' | 'alert' = 'unaware', hp = 30) => {
  const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { awareness, yaw: 0, hp })]);
  w.settle();
  for (const id of ['berserk', 'fire', 'phase'] as const) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
const assassinateBehind = (w: Arena, sneak = true) => {
  const held: Action[] = sneak ? ['sneak'] : [];
  w.step(w.input(held), 15);
  w.step(w.input(held, ['attack']));
  let n = 0;
  while (kc(w).phase() !== 'idle' && n++ < 120) w.step(w.input(held));
};

describe('A10 STEALTH KILLS HEAL', () => {
  useDepth(ALL_ON);
  it(`behind an UNAWARE blade at 3 HP, streak tier 0 → +${REWARD.stealth.heal[0]} (one heal event, source 'assassination')`, () => {
    const w = behind();
    hurt(w, 2);
    expect(w.p.hp()).toBe(3);
    w.clear();
    assassinateBehind(w);
    expect(ev(w, 'assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
    expect(ev(w, 'heal')).toEqual([{ amount: REWARD.stealth.heal[0], source: 'assassination' }]);
    expect(w.p.hp()).toBe(3 + REWARD.stealth.heal[0]);
    expect(ev(w, 'playerKill')[0]).toMatchObject({ how: 'assassination', tier: 0, streak: 1 });
  });
  it(`at streak tier 1 → +${REWARD.stealth.heal[1]} (the tier BEFORE the kill)`, () => {
    const w = behind();
    hurt(w, 3);
    kc(w).streak.count = REWARD.streak.tiers[0];
    w.clear();
    assassinateBehind(w);
    expect(ev(w, 'heal')).toEqual([{ amount: REWARD.stealth.heal[1], source: 'assassination' }]);
    expect(w.p.hp()).toBe(2 + REWARD.stealth.heal[1]);
  });
  it('at full health (5 HP): the kill counts, no heal event (no overheal)', () => {
    const w = behind();
    expect(w.p.hp()).toBe(w.p.maxHp());
    assassinateBehind(w);
    expect(w.ds[0].alive()).toBe(false);
    expect(ev(w, 'playerKill')).toHaveLength(1);
    expect(ev(w, 'heal')).toHaveLength(0);
  });
  for (const tier of [0, 1] as const) {
    it(`out of the Phase invisibility on an ALERT real blade (back turned), tier ${tier} → the FINISHER's row (+${REWARD.streak.finisherHeal[tier]})`, () => {
      const w = makeArena(real, AT(-20, 0), 0, []);
      w.settle();
      w.kit.combat.grantAbility!('phase');
      const n = createNinja({ id: 900, kind: 'ninja', pos: { x: -20, y: 0, z: w.p.pos.z + 1.8 }, yaw: 0, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
      w.sim.add(n);
      hurt(w, 3);
      n.notice(w.sim.context(emptyInput(), FIXED_DT), { x: -20, y: 0, z: 40 }, 'group'); // alerted elsewhere: his back stays turned
      if (tier) kc(w).streak.count = REWARD.streak.tiers[0];
      w.step(w.input([], ['ability3' as Action])); // standing still: the invisibility
      w.step(w.input([]), 2);
      expect(n.awareness()).not.toBe('unaware');
      const pr = w.kit.combat.hud().prompt;
      console.log(`[A10 phased behind] prompt ${pr}, blade ${n.awareness()}, yaw ${n.yaw.toFixed(2)}`);
      expect(pr).toBe('Assassinate');
      w.clear();
      w.step(w.input([], ['attack']));
      let k = 0;
      while (kc(w).phase() !== 'idle' && k++ < 120) w.step(w.input([]));
      expect(ev(w, 'assassinate')).toHaveLength(1);
      expect(n.alive()).toBe(false);
      expect(ev(w, 'heal')).toEqual([{ amount: REWARD.streak.finisherHeal[tier], source: 'assassination' }]);
    });
  }
  it('a PLUNGE from the 6.4 m ledge onto an unaware blade heals like one from behind', () => {
    const w = makeArena(real, AT(0, 79.05, 6.45), Math.PI, [dummy(50, AT(0, 77.3), { awareness: 'unaware', yaw: Math.PI, hp: 30 })]);
    w.settle();
    hurt(w, 1);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input([], ['attack']));
    let n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    w.step(emptyInput(), 2);
    expect(ev(w, 'assassinate')).toHaveLength(1);
    expect(ev(w, 'heal')).toEqual([{ amount: REWARD.stealth.heal[0], source: 'assassination' }]);
  });
  it('a MAJOR (heavy / boss) behind him is never assassinated: no assassination, no heal', () => {
    const w = behind();
    Object.assign(w.ds[0], { major: true });
    hurt(w, 2);
    w.clear();
    assassinateBehind(w);
    expect(ev(w, 'assassinate')).toHaveLength(0);
    expect(ev(w, 'heal')).toHaveLength(0);
  });
  it('ONCE PER LIFE: the same id assassinated again without a rewind (forgetKills, killagain.test.ts) heals, scores and streaks once', () => {
    const w = behind();
    hurt(w, 3);
    w.clear();
    assassinateBehind(w);
    expect(ev(w, 'heal')).toHaveLength(1);
    const again = new TrainingDummy(dummy(50, AT(-20, w.p.pos.z + 1.8), { awareness: 'unaware', yaw: 0, hp: 30 }));
    w.sim.add(again);
    (w as unknown as { ds: TrainingDummy[] }).ds.push(again);
    w.clear();
    assassinateBehind(w);
    expect(ev(w, 'assassinate')).toHaveLength(1);
    expect(again.alive()).toBe(false);
    expect(ev(w, 'heal')).toHaveLength(0);
    expect(ev(w, 'playerKill')).toHaveLength(0);
    expect(kc(w).streak.count).toBe(1);
  });
  it('a sneak-damage SHURIKEN kill is an ordinary kill: no heal', () => {
    const w = behind('unaware', 1);
    hurt(w, 2);
    w.clear();
    const i = (p: Action[] = []): InputState => {
      const v = w.input([], p);
      v.cameraPos = { x: -20, y: 1.4, z: w.p.pos.z - 3 };
      v.aimDir = { x: 0, y: 0, z: 1 };
      return v;
    };
    w.step(i(), 2);
    w.step(i(['throw']));
    w.step(i(), 60);
    expect(w.ds[0].alive()).toBe(false);
    expect(ev(w, 'playerKill')[0]).toMatchObject({ how: 'thrown' });
    expect(ev(w, 'heal')).toHaveLength(0);
  });
});

describe('A10 THE FINISHER is graded on the RECEIVER\'s answer (HitResultEx.executed)', () => {
  useDepth(ALL_ON);
  /** A REAL blade 1.6 m ahead, knocked down by a leg sweep; how many ticks the Finish prompt shows. */
  const scene = () => {
    const w = makeArena(real, AT(-20, 0), 0, []);
    w.settle();
    const n = createNinja({ id: 900, kind: 'ninja', pos: { x: -20, y: 0, z: w.p.pos.z + 1.6 }, yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    w.sim.add(n);
    w.step(w.input([]), 2);
    hurt(w, 2);
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    deliverHit(ctx, n, makeHit(w.p, n, { kind: SLIDE_HIT, damage: 1, knockback: 0, heavy: true }));
    return { w, n };
  };
  it('pressed on the LAST tick the prompt shows (the closing tick): combat follows the answer — executed → the execution, its event and the heal; not executed → a light\'s recovery, unprotected, no event, no reward', () => {
    // find the prompt's last tick (the sim is deterministic: rebuild and press there)
    const probe = scene();
    let last = -1;
    for (let k = 0; k < 120; k++) {
      probe.w.step(probe.w.input([]));
      if (probe.w.kit.combat.hud().prompt === 'Finish') last = k;
    }
    expect(last, 'the knocked-down blade is finishable for a while').toBeGreaterThan(0);
    const { w, n } = scene();
    for (let k = 0; k < last; k++) w.step(w.input([]));
    expect(w.kit.combat.hud().prompt).toBe('Finish');
    const hp0 = w.p.hp();
    w.clear();
    w.step(w.input([], ['attack']));
    const hit = w.events('hit').find((h) => h.targetId === n.id);
    expect(hit, 'the press struck the blade').toBeDefined();
    const executed = hit!.kind === 'finisher';
    const d0 = w.directives.length - 1;
    let k = 0;
    while (kc(w).phase() !== 'idle' && k++ < 120) w.step(w.input([]));
    if (executed) {
      expect(n.alive()).toBe(false);
      expect(ev(w, 'finisher')).toHaveLength(1);
      expect(ev(w, 'heal')).toEqual([{ amount: REWARD.streak.finisherHeal[0], source: 'finisher' }]);
      expect(k + 1).toBeGreaterThanOrEqual(stepAt(REWARD.finisher.duration) - 1);
    } else {
      expect(hit!.kind).toBe('swipe');
      expect(ev(w, 'finisher')).toHaveLength(0);
      expect(ev(w, 'heal')).toHaveLength(0);
      expect(w.p.hp()).toBe(hp0);
      expect(k + 1).toBeLessThanOrEqual(stepAt(COMBAT.swipes[0].recovery) + 1);
      expect(w.directives.slice(d0).some((d) => d.invulnerable === true)).toBe(false);
    }
    console.log(`[A10 closing tick] prompt shown ${last + 1} ticks; the press on its last tick → ${executed ? 'EXECUTED' : 'not executed (light hit)'}`);
  });
});

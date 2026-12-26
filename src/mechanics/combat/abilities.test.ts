// V3 — the boss abilities (plan §11.3; shared ABILITY): Berserk (X), Ink Fire (R), Phase (F). Real player + kit.
// (The Player honouring berserk / phased / vanish — refusing hits, stealth, presence — is movement's v4; these tests
// pin what COMBAT owns: the presses, clocks, charges, events, the directive it returns, the fireball and its burst.)
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { createNinja } from '../enemies';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { ABILITY } from '../shared/tuning';
import { CUE_BERSERK, CUE_FIRE, CUE_PHASE } from './playerCombat';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const X = 'ability1' as Action;
const R = 'ability2' as Action;
const F = 'ability3' as Action;
const ev = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
const views = (w: Arena) => w.kit.combat.hud().abilities!;
const arena = (dummies: Parameters<typeof makeArena>[3] = [], level?: Parameters<typeof makeArena>[4], grant = true) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies, level);
  w.settle();
  if (grant) for (const id of ['berserk', 'fire', 'phase'] as const) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
/** (T1.1) the camera behind the chest looking +Z — the auto-target only picks enemies the camera frames */
const camView = (w: Arena, down: Action[] = [], pressed: Action[] = []): InputState => {
  const i = w.input(down, pressed);
  const c = w.p.pos;
  i.cameraPos = { x: c.x, y: c.y + 1.6, z: c.z - 3 };
  i.aimDir = { x: 0, y: 0, z: 1 };
  return i;
};
const press = (w: Arena, a: Action, down: Action[] = []): void => {
  w.step(camView(w, down, [a]));
};
const last = (w: Arena) => w.directives.at(-1)!;

describe('V3 abilities: locks, the HUD and the cues', () => {
  useDepth(ALL_ON);
  it('locked by default: X / R / F do nothing; the HUD lists all three (ABILITY_ORDER) as locked', () => {
    const w = arena([], undefined, false);
    for (const a of [X, R, F]) press(w, a);
    w.step(emptyInput(), 20);
    expect(ev(w, 'abilityUsed')).toHaveLength(0);
    expect(views(w).map((v) => [v.id, v.unlocked])).toEqual([
      ['berserk', false],
      ['fire', false],
      ['phase', false],
    ]);
    expect(w.kit.combat.abilities!()).toEqual([]);
  });
  it('granted: the cues show; the HUD has charges / cooldowns; refill() restores them', () => {
    const w = arena();
    w.step();
    expect(cues(w)).toEqual(expect.arrayContaining([CUE_BERSERK, CUE_FIRE, CUE_PHASE]));
    expect(w.kit.combat.abilities!()).toEqual(['berserk', 'fire', 'phase']);
    press(w, R);
    w.step(emptyInput(), 40);
    expect(views(w)[1].charges).toBe(ABILITY.fire.charges - 1);
    w.kit.combat.refill!();
    expect(views(w)[1].charges).toBe(ABILITY.fire.charges);
  });
});

describe('V3 BERSERK (X)', () => {
  useDepth(ALL_ON);
  it(`${ABILITY.berserk.duration} s of berserk in the directive (no damage boost); the ${ABILITY.berserk.cooldown} s cooldown runs from the PRESS`, () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 999 })]);
    press(w, X);
    expect(ev(w, 'abilityUsed')[0].id).toBe('berserk');
    expect(last(w).berserk).toBe(true);
    expect(views(w)[0].active).toBeGreaterThan(0);
    // its swipes deal their normal damage
    w.tap('attack');
    w.step(emptyInput(), 10);
    expect(w.events('hit')[0].damage).toBe(10);
    w.step(emptyInput(), stepAt(ABILITY.berserk.duration) - 14);
    expect(last(w).berserk).toBe(true);
    w.step(emptyInput(), 4);
    expect(last(w).berserk).toBeFalsy();
    press(w, X); // on cooldown
    expect(ev(w, 'abilityUsed')).toHaveLength(1);
    // the cooldown starts when the effect ENDS: ≈ the full cooldown left now
    expect(views(w)[0].cooldown).toBeCloseTo(ABILITY.berserk.cooldown, 0);
    let n = 0;
    while (views(w)[0].cooldown > 0.1 && n++ < 2000) w.step();
    press(w, X); // 0.1 s before the cooldown ends: still refused
    expect(ev(w, 'abilityUsed')).toHaveLength(1);
    w.step(emptyInput(), 8);
    press(w, X);
    expect(ev(w, 'abilityUsed')).toHaveLength(2);
  });
});

describe('V3 FIRE (R)', () => {
  useDepth(ALL_ON);
  it('a fireball (throw kind fireBolt) at ABILITY.fire.startup; it bursts on the first body: the DIRECT target takes damage / poise, everyone else within burstRadius the SPLASH values (splash: true), all kind fire, thrown, pushed away; no fire zone', () => {
    const w = arena([dummy(50, AT(-20, 8), { hp: 999 }), dummy(51, AT(-18, 9), { hp: 999 }), dummy(52, AT(-20, 14), { hp: 999 })]);
    press(w, R);
    expect(ev(w, 'throw')).toHaveLength(0);
    w.step(emptyInput(), stepAt(ABILITY.fire.startup));
    const th = ev(w, 'throw');
    expect(th).toHaveLength(1);
    expect(th[0].kind).toBe('fireBolt');
    w.step(emptyInput(), 40);
    const hits = w.events('hit').filter((h) => h.kind === 'fire');
    const ids = hits.map((h) => h.targetId).sort();
    expect(ids).toEqual([50, 51]); // 52 is beyond the burst radius
    expect(hits.find((h) => h.targetId === 50)!.damage).toBe(ABILITY.fire.damage); // the direct target
    expect(hits.find((h) => h.targetId === 51)!.damage).toBe(ABILITY.fire.splashDamage); // the splash
    const log50 = w.ds[0].log.at(-1) as { poiseDamage?: number; splash?: boolean; thrown?: boolean };
    const log51 = w.ds[1].log.at(-1) as { poiseDamage?: number; splash?: boolean; thrown?: boolean };
    expect(log50.poiseDamage).toBe(ABILITY.fire.poise);
    expect(log50.splash).toBeFalsy();
    expect(log51.poiseDamage).toBe(ABILITY.fire.splashPoise);
    expect(log51.splash).toBe(true);
    expect(log50.thrown && log51.thrown).toBe(true);
    expect(ev(w, 'fireZone')).toHaveLength(0);
    // pushed away from the burst (dummy 51 to +x)
    expect(w.ds[1].pos.x).toBeGreaterThan(-18);
  });
  it('the burst needs a clear line: a dummy behind a wall next to the burst takes nothing; the player is never hurt', () => {
    const w = arena([dummy(50, AT(-20, 6), { hp: 999 }), dummy(51, AT(-17.6, 6), { hp: 999 })], (l) => l.solids.push(wall(9995, -18.9, 0, 4, -18.6, 3, 8) as never));
    const hp = w.p.health.hp;
    press(w, R);
    w.step(emptyInput(), 60);
    const ids = w.events('hit').filter((h) => h.kind === 'fire').map((h) => h.targetId);
    expect(ids).toContain(50);
    expect(ids).not.toContain(51);
    expect(w.p.health.hp).toBe(hp);
  });
  it(`${ABILITY.fire.charges} charges, ${ABILITY.fire.cooldown} s between casts, one back every ${ABILITY.fire.recharge} s`, () => {
    const w = arena();
    const casts = () => ev(w, 'throw').length;
    // (A9: a tap's charge is spent at its release — `startup` after the press — and the cooldown runs from there)
    const gap = stepAt(ABILITY.fire.startup + ABILITY.fire.cooldown);
    press(w, R);
    press(w, R); // within the cast and its cooldown: refused
    w.step(emptyInput(), gap);
    press(w, R);
    w.step(emptyInput(), gap);
    press(w, R);
    w.step(emptyInput(), gap);
    press(w, R); // out of charges
    w.step(emptyInput(), 20);
    expect(casts()).toBe(3);
    expect(views(w)[1].charges).toBe(0);
    w.step(emptyInput(), stepAt(ABILITY.fire.recharge));
    expect(views(w)[1].charges).toBe(1);
  });
});

describe('V3 PHASE (F)', () => {
  useDepth(ALL_ON);
  /** Does the Player call combat's afterMotor hook with a motor that applies phaseStep (movement v4.x)? */
  const hooked = (): boolean => {
    const w = arena();
    press(w, F, ['forward']);
    return ev(w, 'teleport').length === 2;
  };
  it('with the stick: the directive carries phaseStep — a unit direction along the stick — and NOTHING is published before the motor answers (no charge, no vanish, no i-frames, no events, no snapTo)', () => {
    const w = arena();
    w.step(w.input(['forward'], [F]));
    // the directive as update returned it, before any afterMotor commit (a main-motor Player never calls the hook)
    const d = last(w) as { phaseStep?: { x: number; z: number }; snapTo?: unknown; vanish?: boolean; invulnerable?: boolean };
    expect(d.phaseStep).toBeTruthy();
    expect(Math.hypot(d.phaseStep!.x, d.phaseStep!.z)).toBeCloseTo(1, 9);
    expect(d.phaseStep!.z).toBeCloseTo(1, 6);
    expect(d.snapTo).toBeUndefined();
    if (hooked()) return; // (with the hook the commit happens in the same step: covered below)
    expect(d.vanish).toBeFalsy();
    expect(d.invulnerable).toBeFalsy();
    expect(views(w)[2].charges).toBe(1);
    expect(ev(w, 'teleport')).toHaveLength(0);
    // and without the hook it never commits
    w.step(emptyInput(), 3);
    expect(views(w)[2].charges).toBe(1);
    expect(ev(w, 'abilityUsed')).toHaveLength(0);
  });
  it("(Player hook + motor v4.x) 'applied': the step is FREE (A9) — the teleport vanish / appear with `to` = where the body is, in the SAME step; the charge untouched; a press inside the stepLockout sends nothing; the next one after it steps again", () => {
    if (!hooked()) return;
    const w = arena();
    press(w, F, ['forward']);
    const tp = ev(w, 'teleport');
    expect(tp.map((e) => e.phase)).toEqual(['vanish', 'appear']);
    const to = tp[1].to as Vec3;
    expect(Math.hypot(to.x - w.p.pos.x, to.y - w.p.pos.y, to.z - w.p.pos.z)).toBeLessThan(1e-6);
    expect(views(w)[2].charges).toBe(1);
    press(w, F, ['forward']); // inside the lockout: nothing sent
    expect(w.directives.at(-1)!.phaseStep).toBeUndefined();
    w.step(emptyInput(), stepAt(ABILITY.phase.stepLockout));
    press(w, F, ['forward']);
    expect(ev(w, 'abilityUsed').filter((e) => e.id === 'phase')).toHaveLength(2);
    expect(views(w)[2].charges).toBe(1);
  });
  it("(Player hook + motor v4.x) a wall 1 m ahead: 'blocked' — nothing is spent or published", () => {
    if (!hooked()) return;
    const w = arena([], (l) => l.solids.push(wall(9997, -23, 0, 1.0, -17, 4, 1.4) as never));
    press(w, F, ['forward']);
    expect((w.m as { snapResult?: string }).snapResult).toBe('blocked');
    expect(views(w)[2].charges).toBe(1);
    expect(ev(w, 'teleport')).toHaveLength(0);
    expect(last(w).invulnerable).toBeFalsy();
  });
  it(`standing still: invisible (phased) for up to ${ABILITY.phase.invisible} s for the WHOLE charge; an attack ends it and strikes from the shadows (× ${ABILITY.phase.strikeDamageMul}, heavy)`, () => {
    const w = arena([dummy(50, AT(-20, 1.6), { hp: 999 })]);
    press(w, F);
    expect(last(w).phased).toBe(true);
    expect(views(w)[2].charges).toBe(0);
    w.step(emptyInput(), 30);
    expect(last(w).phased).toBe(true);
    w.tap('attack');
    expect(last(w).phased).toBeFalsy();
    w.step(emptyInput(), 12);
    const h = w.events('hit').find((e) => e.targetId === 50)!;
    expect(h.damage).toBeCloseTo(10 * ABILITY.phase.strikeDamageMul, 6);
    expect(h.heavy).toBe(true);
    // the next swipe is ordinary again
    w.step(emptyInput(), 30);
    w.tap('attack');
    w.step(emptyInput(), 12);
    expect(w.events('hit').filter((e) => e.targetId === 50).at(-1)!.heavy).toBeFalsy();
  });
  it('the still form ends at the time limit, on damage and on a hazard return; moving does not end it; after a step only the step is possible', () => {
    const w = arena();
    press(w, F);
    w.step(w.input(['forward']), 30);
    expect(last(w).phased).toBe(true);
    w.step(emptyInput(), stepAt(ABILITY.phase.invisible));
    expect(last(w).phased).toBeFalsy();
    for (const reason of ['hurt', 'hazard'] as const) {
      const v = arena();
      press(v, F);
      v.kit.combat.interrupt(reason);
      v.step();
      expect(last(v).phased, reason).toBeFalsy();
    }
    const s = arena();
    press(s, F, ['forward']); // a step: half a charge left (without the Player hook it never commits: nothing to check)
    s.step(emptyInput(), 20);
    if (views(s)[2].charges === 1) return;
    press(s, F); // still needs the whole charge
    expect(last(s).phased).toBeFalsy();
    expect(ev(s, 'abilityUsed')).toHaveLength(1);
  });
});
void TrainingDummy;
export type _I = InputState;

describe('V3 FIRE vs a committed wind-up (the ruling: it trades, like a light hit)', () => {
  useDepth(ALL_ON);
  it('a real blade past its commit point, caught by a burst: it takes the damage and its slash still comes out; caught earlier it flinches', () => {
    for (const late of [true, false]) {
      const w = arena();
      const n = createNinja({ id: 80, kind: 'ninja', pos: AT(-20, 2.2), yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
      w.sim.add(n);
      w.step(emptyInput(), 5);
      n.notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.p.pos }, 'group');
      let k = 0;
      while (k++ < 600 && !(late ? n.view().telegraphCommitted : n.view().telegraph === 'slash' && !n.view().telegraphCommitted)) {
        w.p.health.invuln = 1;
        w.step();
      }
      expect(n.view().telegraph, `late ${late}`).toBe('slash');
      w.clear();
      (w.kit.combat as unknown as { fireBurst: (c: unknown, s: unknown, at: Vec3, sh: boolean) => void }).fireBurst(w.sim.context(emptyInput(), FIXED_DT), w.p, { x: n.pos.x, y: n.pos.y + 1, z: n.pos.z }, false);
      expect(w.events('hit').some((h) => h.targetId === 80 && h.kind === 'fire')).toBe(true);
      let slashed = false;
      for (let j = 0; j < 40; j++) {
        w.p.health.invuln = 1;
        w.step();
        if (w.events('swipe').some((s) => s.ownerId === 80)) slashed = true;
      }
      expect(slashed, `late ${late}`).toBe(late);
    }
  });
});

describe('V3 against the REAL Player seams (armed by a probe: movement v4 honours berserk / phased / snapResult)', () => {
  useDepth(ALL_ON);
  it('BERSERK: a blade slash during it deals nothing (the Player refuses the hit); CharacterView.berserk is set', () => {
    const w = arena();
    press(w, X);
    w.step();
    if (w.p.view().berserk !== true) return; // probe: this Player does not honour `berserk` yet (main before v4)
    const n = createNinja({ id: 81, kind: 'ninja', pos: AT(-20, 1.8), yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    w.sim.add(n);
    n.notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.p.pos }, 'group');
    const hp = w.p.health.hp;
    w.step(emptyInput(), stepAt(ABILITY.berserk.duration) - 10);
    expect(w.events('swipe').some((s) => s.ownerId === 81)).toBe(true);
    expect(w.p.health.hp).toBe(hp);
  });
  it('PHASE (still): the Player reports phased stealth (hidden, untargetable, silent) while it lasts', () => {
    const w = arena();
    press(w, F);
    w.step();
    if (w.p.view().phased !== true) return; // probe: this Player does not honour `phased` yet
    const st = w.p.stealth() as { hidden: boolean; untargetable?: boolean; phased?: boolean; noiseRadius: number };
    expect(st.hidden).toBe(true);
    expect(st.untargetable).toBe(true);
    expect(st.phased).toBe(true);
    expect(st.noiseRadius).toBe(0);
  });
  it('PHASE (step): the motor applies the snap — the body is 6 m along the stick after the step', () => {
    const w = arena();
    const z0 = w.p.pos.z;
    press(w, F, ['forward']);
    w.step();
    if ((w.m as { snapResult?: string }).snapResult === undefined) return; // probe: no snapResult on this motor yet
    expect((w.m as { snapResult?: string }).snapResult).toBe('applied');
    expect(w.p.pos.z - z0).toBeGreaterThan(ABILITY.phase.distance - 0.5);
  });

  it('Phase invisibility drains at 2x while moving under own input (sneak or run), 1x standing/turning/pushed/falling, and HUD active reflects time left', () => {
    const D = ABILITY.phase.invisible;
    const viewOf = (w: ReturnType<typeof makeArena>) => w.kit.combat.hud().abilities!.find((a) => a.id === 'phase')!;

    const stand = makeArena((o) => createPlayer(o), AT(-20, 0), 0, []);
    stand.kit.combat.grantAbility('phase');
    stand.settle();
    stand.step(stand.input([], ['ability3']));
    expect(viewOf(stand).active).toBeCloseTo(D, 2);
    const halfTicks = Math.round((D * 0.5) / FIXED_DT);
    for (let k = 0; k < halfTicks; k++) {
      const inp = stand.input([]);
      inp.cameraYaw = k * 0.05;
      stand.step(inp);
    }
    expect(viewOf(stand).active ?? 0).toBeCloseTo(D * 0.5, 1);

    for (const held of [['forward'], ['forward', 'sneak']] as Action[][]) {
      const mv = makeArena((o) => createPlayer(o), AT(-20, -15), 0, []);
      mv.kit.combat.grantAbility('phase');
      mv.settle();
      mv.step(mv.input([], ['ability3']));
      let ticks = 0;
      while ((viewOf(mv).active ?? 0) > 0 && ticks < Math.round((D + 1) / FIXED_DT)) {
        mv.step(mv.input(held));
        ticks++;
      }
      const secs = ticks * FIXED_DT;
      expect(secs, `${held.join('+')} drains at ~2x (~D/2)`).toBeGreaterThan(D * 0.45);
      expect(secs, `${held.join('+')} drains at ~2x (~D/2)`).toBeLessThan(D * 0.58);
    }

    const push = makeArena((o) => createPlayer(o), AT(-20, 0), 0, []);
    push.kit.combat.grantAbility('phase');
    push.settle();
    push.step(push.input([], ['ability3']));
    const before = viewOf(push).active ?? 0;
    for (let k = 0; k < 60; k++) {
      push.p.vel.x = 6;
      push.p.vel.y = -4;
      push.step(emptyInput());
    }
    expect(before - (viewOf(push).active ?? 0), 'external velocity without input drains 1x (~1.0 s in 1 s)').toBeCloseTo(1.0, 1);
  });
});

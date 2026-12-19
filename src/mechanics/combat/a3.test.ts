// A3 — the A2 review: a Phase step commits nothing before the motor has answered (the shared afterMotor hook), Fire's
// evaded bodies and guards (one deflect, from deliverHit), Fire never takes the sword's downed bonus, the release
// re-aims only at a target still there and visible, the Fire mark describes a READY shot, the clocks (tickClocks is
// idempotent per step and clears the cues; a still Phase's refill runs from its press). The hook is driven by hand here
// (main's Player does not call it yet): `commit` plays the Player's afterMotor call with the motor's answer.
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createNinja } from '../enemies';
import { createHollowRonin } from '../ronin';
import { createPhantom } from '../phantom';
import { createPlayer } from '../player';
import { deliverHit, EVADED, makeHit } from '../shared/damage';
import type { MotorView, PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { ABILITY, COMBAT } from '../shared/tuning';
import { CUE_FIRE, FINISHER } from './playerCombat';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const R = 'ability2' as Action;
const F = 'ability3' as Action;
const ev = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
const views = (w: Arena) => w.kit.combat.hud().abilities!;
const last = (w: Arena) => w.directives.at(-1)!;
const throwTarget = (w: Arena) => (w.kit.combat.hud() as { throwTarget?: Vec3 | null }).throwTarget ?? null;
const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
const arena = (dummies: Parameters<typeof makeArena>[3] = [], level?: Parameters<typeof makeArena>[4]) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies, level);
  w.settle();
  for (const id of ['berserk', 'fire', 'phase'] as const) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
const view = (w: Arena, yaw: number, down: string[] = [], pressed: string[] = []): InputState => {
  const i = w.input(down as never, pressed as never);
  const c = chestOf(w.p);
  const d = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - d.x * 3, y: c.y + 0.4, z: c.z - d.z * 3 };
  i.aimDir = d;
  i.cameraYaw = yaw;
  return i;
};
type Hooks = { afterMotor: (ctx: unknown, self: unknown, motor: MotorView) => void; tickClocks: (ctx: unknown) => void };
const hooks = (w: Arena) => w.kit.combat as unknown as Hooks;
/** Play the Player's afterMotor call with the motor's answer: `moved` m along +Z, `result` (main's motor does neither). */
const commit = (w: Arena, result: 'applied' | 'blocked' | undefined, moved: number, sameStep = true) => {
  const m = w.m as MotorView;
  // (the real view with the answer overridden: its methods — center() — still work)
  const fake = Object.create(m) as MotorView;
  Object.defineProperty(fake, 'pos', { value: { ...m.pos, z: m.pos.z + moved } });
  Object.defineProperty(fake, 'snapResult', { value: result });
  // (the Player calls the hook inside the step: the context of THAT step — the attempt's own time stamp)
  const pend = (w.kit.combat as unknown as { phasePending: { time: number } | null }).phasePending;
  const ctx = w.sim.context(emptyInput(), FIXED_DT);
  if (pend) ctx.time = sameStep ? pend.time : pend.time + FIXED_DT;
  hooks(w).afterMotor(ctx, w.p, fake);
};
/** A Phase step pressed this step, with the motor's answer played through the hook in the same step. */
const stepWith = (w: Arena, result: 'applied' | 'blocked' | undefined, moved: number) => {
  w.step(w.input(['forward'], [F]));
  commit(w, result, moved);
};
/** Does the Player call the hook itself (movement v4.3)? Then these hand-driven cases are covered by the real ones. */
const realHook = (): boolean => {
  const w = arena();
  w.step(w.input(['forward'], [F]));
  return ev(w, 'teleport').length === 2;
};

describe('A3 · 1: nothing a Phase step grants is published before the motor answers (afterMotor)', () => {
  useDepth(ALL_ON);
  it("'applied' with real displacement: the half charge, vanish + i-frames on THIS step's directive, 12 protected ticks, events with the real `to`", () => {
    if (realHook()) return; // (the Player drives the hook: the independent / abilities tests cover it)
    const w = arena();
    stepWith(w, 'applied', 6);
    expect(views(w)[2].charges).toBeCloseTo(0.5, 6);
    expect(last(w).invulnerable).toBe(true);
    expect(last(w).vanish).toBe(true);
    const tp = ev(w, 'teleport');
    expect(tp.map((e) => e.phase)).toEqual(['vanish', 'appear']);
    expect((tp[1].to as Vec3).z).toBeCloseTo(w.p.pos.z + 6, 6);
    let n = 1;
    for (let k = 0; k < 30; k++) {
      w.step();
      if (last(w).invulnerable) n++;
    }
    expect(n).toBe(Math.round(ABILITY.phase.iframes / FIXED_DT));
  });
  it("'blocked', no answer, or an 'applied' with too little displacement: NOTHING is spent or published (a same-step hit lands)", () => {
    if (realHook()) return; // (the Player drives the hook: the independent / abilities tests cover it)
    for (const [result, moved] of [['blocked', 0], [undefined, 0], ['applied', 0], ['applied', ABILITY.phase.minDistance - 0.1]] as const) {
      const w = arena();
      stepWith(w, result, moved);
      expect(views(w)[2].charges, `${result} ${moved}`).toBe(1);
      expect(last(w).invulnerable, `${result} ${moved}`).toBeFalsy();
      expect(last(w).vanish, `${result} ${moved}`).toBeFalsy();
      expect(ev(w, 'teleport'), `${result} ${moved}`).toHaveLength(0);
      expect(ev(w, 'abilityUsed'), `${result} ${moved}`).toHaveLength(0);
      const r = deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit({ id: 901, pos: AT(-20, -1) }, w.p, { kind: 'swipe', damage: 1, knockback: 0, heavy: true, poiseDamage: 80 }));
      expect(r.applied, `${result} ${moved}: the hit lands`).toBe(true);
    }
  });
  it('a refused follow-up keeps the first step\'s 12 protected ticks and its refill deadline; a very late refused attempt does not postpone the refill', () => {
    if (realHook()) return; // (the Player drives the hook: the independent / abilities tests cover it)
    const w = arena();
    stepWith(w, 'applied', 6);
    let n = 1;
    w.step();
    if (last(w).invulnerable) n++;
    const before = views(w)[2].cooldown;
    stepWith(w, 'blocked', 0);
    if (last(w).invulnerable) n++;
    for (let k = 0; k < 20; k++) {
      w.step();
      if (last(w).invulnerable) n++;
    }
    expect(n).toBe(12);
    expect(views(w)[2].cooldown).toBeCloseTo(before - 21 * FIXED_DT, 6);
    // late: 0.2 s before the refill, a refused attempt
    w.step(emptyInput(), stepAt(ABILITY.phase.recharge) - 22 - 12);
    stepWith(w, 'blocked', 0);
    w.step(emptyInput(), 15);
    expect(views(w)[2].charges).toBe(1);
  });
});

describe('A3 · 2–3: Fire — passed bodies, one deflect, no downed bonus', () => {
  useDepth(ALL_ON);
  it('a body that evaded the bolt takes nothing from its later splash; the next body takes the direct hit', () => {
    const w = arena([dummy(50, AT(-20, 7), { hp: 999 }), dummy(51, AT(-20, 8.5), { hp: 999 })]);
    const a = w.ds[0];
    a.receiveHit = () => EVADED;
    w.step(view(w, 0, [], [R]));
    w.step(view(w, 0), 65);
    const hits = w.events('hit').filter((e) => e.kind === 'fire').map((e) => [e.targetId, e.damage]);
    expect(hits).toEqual([[51, ABILITY.fire.damage]]);
  });
  it('Fire through ordinary delivery: a knocked-down real blade takes 18 from Fire, and the next sword hit still gets the downed bonus', () => {
    FINISHER.on = false; // (A10: with the finisher on, the button on a downed blade executes it instead of swinging)
    try {
    const w = arena();
    const n = createNinja({ id: 950, kind: 'ninja', pos: AT(-20, 2.1), yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    (n as unknown as { health: { hp: number; max: number } }).health.hp = (n as unknown as { health: { hp: number; max: number } }).health.max = 999;
    w.sim.add(n);
    w.step(emptyInput(), 5);
    deliverHit(w.sim.context(emptyInput(), FIXED_DT), n, makeHit(w.p, n, { kind: 'legSweep', damage: 1, knockback: 0 }));
    w.step(view(w, 0));
    expect(n.view().anim).toBe('knockdown');
    w.step(view(w, 0, [], [R]));
    w.step(view(w, 0), 14);
    w.step(view(w, 0, [], ['attack']));
    w.step(view(w, 0), 11);
    const dmg = w.events('hit').filter((e) => e.targetId === n.id).map((e) => [e.kind, e.damage]);
    expect(dmg).toContainEqual(['fire', ABILITY.fire.damage]);
    expect(dmg).toContainEqual(['swipe', COMBAT.swipes[0].damage * 1.25]);
    } finally {
      FINISHER.on = true;
    }
  });
});

describe('A3 · 5–6: Fire release aim and the mark', () => {
  useDepth(ALL_ON);
  it('the release re-aims only at a target still present, alive and visible: dead, hidden behind cover or removed → the press direction', () => {
    for (const status of ['dead', 'hidden', 'missing'] as const) {
      const w = arena([dummy(50, AT(-20, 10), { hp: 999 })]);
      w.step(view(w, 0, [], [R]));
      const n = w.ds[0];
      if (status === 'dead') (n as unknown as { health: { hp: number } }).health.hp = 0;
      else if (status === 'hidden') w.sim.physics.addSolid(wall(910, -19, 0, 4, -16, 3, 4.1));
      else w.sim.actors.splice(w.sim.actors.indexOf(n), 1);
      n.pos.x = -15;
      w.step(view(w, 0), 35);
      const b = w.events('throw').find((e) => e.kind === 'fireBolt')!;
      expect(Math.abs(b.vel.x), status).toBeLessThan(0.05);
    }
  });
  it('the mark: blank while a swipe blocks the cast; the Fire pick while the shuriken is on cooldown (ammo left); the FIRST body along the bolt path', () => {
    const busy = arena([dummy(50, AT(-20, 10), { hp: 999 })]);
    (busy.kit.combat as unknown as { ammo: number }).ammo = 0;
    busy.step(view(busy, 0, [], ['attack']));
    busy.step(view(busy, 0));
    expect(throwTarget(busy)).toBeNull();
    const cd = arena([dummy(50, AT(-20, 11), { hp: 999 })]);
    cd.step(view(cd, 0, [], ['throw']));
    cd.step(view(cd, 0));
    expect(cues(cd)).toContain(CUE_FIRE);
    expect(throwTarget(cd)?.z).toBeCloseTo(chestOf(cd.ds[0]).z, 6);
    const icpt = arena([dummy(50, AT(-20, 11), { hp: 999 }), dummy(51, AT(-20, 6), { hp: 999 })]);
    (icpt.kit.combat as unknown as { ammo: number }).ammo = 0;
    icpt.step(view(icpt, 0, [], ['lockOn' as never]));
    icpt.step(view(icpt, 0));
    expect(throwTarget(icpt)?.z).toBeCloseTo(6, 6);
  });
});

describe('A3 · 4: the clocks', () => {
  useDepth(ALL_ON);
  it('tickClocks advances the clocks once per step (idempotent with update) and clears the cues; a still Phase is full again 10 s after its invisibility ENDS (A9)', () => {
    const w = arena();
    w.step(w.input([], ['ability1' as Action]));
    const ctx = w.sim.context(emptyInput(), FIXED_DT); // (the next step's time: one tick on)
    hooks(w).tickClocks(ctx);
    const c1 = views(w)[0].cooldown;
    hooks(w).tickClocks(ctx); // the same step again: nothing more
    expect(views(w)[0].cooldown).toBeCloseTo(c1, 9);
    expect(c1).toBeLessThan(ABILITY.berserk.cooldown);
    expect(cues(w)).toEqual([]);
    const s = arena();
    s.step(s.input([], [F]));
    expect(s.directives.at(-1)!.phased).toBe(true);
    s.step(emptyInput(), stepAt(ABILITY.phase.invisible + ABILITY.phase.recharge) - 3);
    expect(views(s)[2].charges).toBe(0); // (ABILITY.phase.invisible — 10 s — invisible, then 10 s of refill)
    s.step(emptyInput(), 5);
    expect(views(s)[2].charges).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------- A4
describe('A4: one Fire picker for the mark and the press; truthful cues after a commit; a pending step commits only in its own step', () => {
  useDepth(ALL_ON);
  const noAmmo = (w: Arena) => {
    (w.kit.combat as unknown as { ammo: number }).ammo = 0;
  };
  const who = (w: Arena, p: Vec3 | null) => (p ? (w.ds.find((d) => Math.hypot(chestOf(d).x - p.x, chestOf(d).z - p.z) < 1e-6)?.id ?? null) : null);
  it('the marked enemy is the one the bolt hits: two targets, the camera turning from −8.6° to +2.3° (the STICKY pick for both)', () => {
    const D = Math.PI / 180;
    const w = arena([dummy(50, AT(-21.7, 10), { hp: 999 }), dummy(51, AT(-18.3, 10), { hp: 999 })]);
    noAmmo(w);
    const n = 12;
    for (let k = 0; k <= n; k++) w.step(view(w, (-8.6 + (10.9 * k) / n) * D));
    const marked = who(w, throwTarget(w));
    expect(marked).not.toBeNull();
    w.step(view(w, 2.3 * D, [], [R]));
    w.step(view(w, 2.3 * D), 50);
    const direct = w.events('hit').filter((e) => e.kind === 'fire' && !(e as { splash?: boolean }).splash);
    const first = w.events('hit').find((e) => e.kind === 'fire')!;
    expect(first.targetId).toBe(marked);
    void direct;
  });
  it("the preview uses the bolt's own cover-aware contact: a body at 7 m behind 6 cm of cover is not the mark; the lock at 11 m is", () => {
    const w = arena([dummy(50, AT(-20, 11), { hp: 999 }), dummy(51, AT(-19.25, 7), { hp: 999 })]);
    // cover just beside the bolt's line, hiding the 7 m body's near edge
    w.sim.physics.addSolid(wall(920, -19.62, 0, 6, -19.56, 3, 8));
    noAmmo(w);
    w.step(view(w, 0, [], ['lock' as never]));
    w.step(view(w, 0));
    expect(w.events('lockOn').at(-1)?.targetId).toBe(50);
    expect(who(w, throwTarget(w))).toBe(50);
  });
  it('after a committed Phase step the cues and the mark are refreshed in the same step (two steps: 1 → 0.5 → 0, no Phase cue)', () => {
    if (realHook()) return; // (the Player drives the hook: the reviewer's probes cover it)
    const w = arena();
    stepWith(w, 'applied', 6);
    w.step(emptyInput(), 3);
    stepWith(w, 'applied', 6);
    expect(views(w)[2].charges).toBe(0);
    expect(cues(w)).not.toContain('phase');
  });
  it('a pending step commits ONLY from the afterMotor of its own step; every interrupt drops it (parkour, dodge too)', () => {
    if (realHook()) return;
    const late = arena();
    late.step(late.input(['forward'], [F]));
    commit(late, 'applied', 6, false); // an 'applied' from ANOTHER step must not commit this attempt
    expect(views(late)[2].charges).toBe(1);
    expect(ev(late, 'teleport')).toHaveLength(0);
    for (const reason of ['parkour', 'dodge'] as const) {
      const w = arena();
      w.step(w.input(['forward'], [F]));
      w.kit.combat.interrupt(reason);
      commit(w, 'applied', 6);
      expect(views(w)[2].charges, reason).toBe(1);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------- A5
describe('A5: Berserk\'s 30 s cooldown starts when the effect ENDS (a 35 s cycle)', () => {
  useDepth(ALL_ON);
  const X = 'ability1' as Action;
  it('during the effect the HUD shows `active` and no cooldown; at its end the full cooldown starts; ready again 30 s later', () => {
    const w = arena();
    w.step(w.input([], [X]));
    expect(views(w)[0].active).toBeGreaterThan(0);
    expect(views(w)[0].cooldown).toBe(0);
    w.step(emptyInput(), stepAt(ABILITY.berserk.duration) + 1);
    expect(views(w)[0].active).toBeUndefined();
    expect(views(w)[0].cooldown).toBeGreaterThan(ABILITY.berserk.cooldown - 0.05);
    w.step(emptyInput(), stepAt(ABILITY.berserk.cooldown) - 6);
    w.step(w.input([], [X]));
    expect(ev(w, 'abilityUsed').filter((e) => e.id === 'berserk')).toHaveLength(1); // 0.1 s early: refused
    w.step(emptyInput(), 8);
    w.step(w.input([], [X]));
    expect(ev(w, 'abilityUsed').filter((e) => e.id === 'berserk')).toHaveLength(2);
  });
  it('cut short by death / respawn: the cooldown starts then', () => {
    for (const reason of ['dead', 'respawn'] as const) {
      const w = arena();
      w.step(w.input([], [X]));
      w.step(emptyInput(), 60);
      w.kit.combat.interrupt(reason);
      expect(views(w)[0].active, reason).toBeUndefined();
      expect(views(w)[0].cooldown, reason).toBeCloseTo(ABILITY.berserk.cooldown, 6);
    }
  });
  it('the cooldown keeps running while the player is hurt (the Player calls tickClocks on the steps combat sits out)', () => {
    const w = arena();
    w.step(w.input([], [X]));
    w.step(emptyInput(), stepAt(ABILITY.berserk.duration) + 2);
    const before = views(w)[0].cooldown;
    deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit({ id: 999, pos: AT(-20, 1) }, w.p, { kind: 'swipe', damage: 1, knockback: 4, heavy: true, poiseDamage: 50 }));
    let hurtSteps = 0;
    for (let k = 0; k < 20; k++) {
      w.step();
      if (w.m.mode === 'hurt') {
        hurtSteps++;
        // published DURING the hurt (not only caught up afterwards)
        expect(views(w)[0].cooldown).toBeCloseTo(before - (k + 1) * FIXED_DT, 6);
      }
    }
    expect(hurtSteps).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------- A6
describe('A6: Berserk never skips its cooldown; a bodyless target never shadows a valid alternate', () => {
  useDepth(ALL_ON);
  const X = 'ability1' as Action;
  const used = (w: Arena) => ev(w, 'abilityUsed').filter((e) => e.id === 'berserk').length;
  /** Press X at offset `off`, then every step: the step the effect ends, its cooldown there, the first re-accepted step. */
  const cycle = (off: number, dt: number) => {
    const w = arena();
    w.step(emptyInput(), off, dt);
    w.step(w.input([], [X]), 1, dt);
    expect(used(w)).toBe(1);
    let activeSteps = 1;
    let endStep = -1;
    let cdAtEnd = NaN;
    let reStep = -1;
    const limit = Math.ceil((ABILITY.berserk.duration + ABILITY.berserk.cooldown + 1) / dt);
    for (let k = 1; k <= limit && reStep < 0; k++) {
      w.step(w.input([], [X]), 1, dt);
      const v = views(w)[0];
      if (endStep < 0) {
        if (v.active) activeSteps++;
        else {
          endStep = k;
          cdAtEnd = v.cooldown;
        }
      } else if (used(w) > 1) reStep = k;
    }
    return { activeSteps, endStep, cdAtEnd, reStep };
  };
  it('every start offset 0–59 (and the reviewer\'s 300–305) at 60 Hz: active exactly 5 s, 30.000 s shown on the expiry frame, refused until exactly 1,800 ticks after it, accepted on the next', () => {
    for (const off of [...Array.from({ length: 60 }, (_, k) => k), 300, 301, 302, 303, 304, 305]) {
      const r = cycle(off, FIXED_DT);
      expect(r.activeSteps, `offset ${off}`).toBe(Math.round(ABILITY.berserk.duration / FIXED_DT));
      expect(r.cdAtEnd, `offset ${off}`).toBeCloseTo(ABILITY.berserk.cooldown, 6);
      expect(r.reStep - r.endStep, `offset ${off}`).toBe(Math.round(ABILITY.berserk.cooldown / FIXED_DT));
    }
  });
  /** The real Hollow Ronin 7 m ahead (frozen), optionally an alert blade 2.6 m right and 10 m ahead. */
  const roninScene = (alt: boolean) => {
    const w = arena(alt ? [dummy(51, AT(-17.4, 10), { hp: 999 })] : []);
    const ronin = createHollowRonin({ id: 951, kind: 'shogun', boss: 'hollowRonin', pos: AT(-20, 7), yaw: Math.PI, groupId: 99 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    ronin.update = () => {};
    Object.assign(ronin, { state: 'idle', presence: 1 });
    w.sim.add(ronin);
    return { w, ronin };
  };
  it('Fire: the bodyless (evading) real Ronin does not shadow the blade beside him — the mark moves to the blade on the press frame, the blade takes the direct hit', () => {
    const { w, ronin } = roninScene(true);
    (w.kit.combat as unknown as { ammo: number }).ammo = 0;
    w.step(view(w, 0));
    expect(throwTarget(w)?.z).toBeCloseTo(chestOf(ronin).z, 3);
    Object.assign(ronin, { state: 'evade', presence: 0 });
    w.step(view(w, 0));
    expect(throwTarget(w)?.z).toBeCloseTo(10, 3);
    w.step(view(w, 0, [], [R]));
    w.step(view(w, 0), 80);
    const fire = w.events('hit').filter((e) => e.kind === 'fire').map((e) => e.targetId);
    expect(fire[0]).toBe(51);
    expect(fire).not.toContain(951);
  });
  it('the shuriken likewise goes to the blade, not the bodyless Ronin', () => {
    const { w, ronin } = roninScene(true);
    w.step(view(w, 0));
    Object.assign(ronin, { state: 'evade', presence: 0 });
    w.step(view(w, 0), 2);
    w.step(view(w, 0, [], ['throw']));
    w.step(view(w, 0), 60);
    const hits = w.events('hit').filter((e) => e.kind === 'shuriken').map((e) => e.targetId);
    expect(hits).toEqual([51]);
  });
  it('with NO alternate the bolt flies where the Ronin was (straight along the aim) and spends its charge as today', () => {
    const { w, ronin } = roninScene(false);
    (w.kit.combat as unknown as { ammo: number }).ammo = 0;
    w.step(view(w, 0));
    Object.assign(ronin, { state: 'evade', presence: 0 });
    w.step(view(w, 0, [], [R]));
    w.step(view(w, 0), 30);
    const b = w.events('throw').find((e) => e.kind === 'fireBolt')!;
    expect(Math.abs(b.vel.x)).toBeLessThan(0.05);
    expect(b.vel.z).toBeGreaterThan(0);
  });
  it('hit-stopped steps (dt × 0.25 — sim time is what counts): the same cycle in sim time', () => {
    const dt = FIXED_DT * 0.25;
    for (const off of [0, 7, 23, 41, 59]) {
      const r = cycle(off, dt);
      expect(r.activeSteps * dt, `offset ${off}`).toBeCloseTo(ABILITY.berserk.duration, 6);
      expect(r.cdAtEnd, `offset ${off}`).toBeCloseTo(ABILITY.berserk.cooldown, 6);
      expect((r.reStep - r.endStep) * dt, `offset ${off}`).toBeCloseTo(ABILITY.berserk.cooldown, 6);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------- A7
describe('A7: the shuriken never considers a vanished (bodyless) Ronin / phantom', () => {
  useDepth(ALL_ON);
  type Bodyless = { update: unknown; alive(): boolean; pos: Vec3; view(): { presence?: number } };
  const ronin = (w: Arena, at: Vec3) => {
    const r = createHollowRonin({ id: 951, kind: 'shogun', boss: 'hollowRonin', pos: at, yaw: Math.PI, groupId: 99 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    r.update = () => {};
    Object.assign(r, { state: 'idle', presence: 1 });
    w.sim.add(r);
    return { actor: r as unknown as Bodyless, vanish: () => Object.assign(r, { state: 'evade', presence: 0 }) };
  };
  const phantom = (w: Arena, at: Vec3) => {
    const p = createPhantom({ id: 952, kind: 'ninja', class: 'phantom', pos: at, yaw: Math.PI, groupId: 98 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    p.update = () => {};
    w.sim.add(p);
    return { actor: p as unknown as Bodyless, vanish: () => Object.assign(p, { presence: 0 }) };
  };
  for (const [name, make] of [['Ronin', ronin], ['phantom', phantom]] as const) {
    it(`(b) ${name}: vanished at 7 m in front of a blade at 10 m — the mark names the blade and the shuriken hits it`, () => {
      const w = arena([dummy(51, AT(-20, 10), { hp: 999 })]);
      const b = make(w, AT(-20, 7));
      b.vanish();
      w.step(view(w, 0), 2);
      expect(throwTarget(w)?.z).toBeCloseTo(chestOf(w.ds[0]).z, 3);
      w.step(view(w, 0, [], ['throw']));
      w.step(view(w, 0), 60);
      expect(w.events('hit').filter((e) => e.kind === 'shuriken').map((e) => e.targetId)).toEqual([51]);
    });
    it(`(c) ${name}: thrown at the visible target, which vanishes and moves right before the release — the shuriken keeps the press ray and hits the blade behind`, () => {
      const w = arena([dummy(51, AT(-20, 10), { hp: 999 })]);
      const b = make(w, AT(-20, 7));
      w.step(view(w, 0), 2);
      w.step(view(w, 0, [], ['throw']));
      b.vanish();
      b.actor.pos.x += 2;
      w.step(view(w, 0), 60);
      const t = w.events('throw').find((e) => e.kind !== 'fireBolt')!;
      expect(Math.abs(t.vel.x)).toBeLessThan(0.05);
      expect(w.events('hit').filter((e) => e.kind === 'shuriken').map((e) => e.targetId)).toEqual([51]);
    });
  }
  it('(a) after a Phase step the post-motor picker ignores the vanished Ronin: the blade beside him stays marked', () => {
    const w = arena([dummy(51, AT(-17.4, 10), { hp: 999 })]);
    const b = ronin(w, AT(-20, 10));
    b.vanish();
    w.step(view(w, 0), 2);
    expect(throwTarget(w)?.x).toBeCloseTo(chestOf(w.ds[0]).x, 3);
    w.step(view(w, 0, ['forward'], [F]));
    if (ev(w, 'teleport').length !== 2) return; // (needs the Player's afterMotor hook — on main)
    expect(throwTarget(w)?.x).toBeCloseTo(chestOf(w.ds[0]).x, 3);
  });
});

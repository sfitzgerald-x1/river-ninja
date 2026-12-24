// A9 — THE USER'S ABILITY CHANGES (17:08 / 17:09 / 17:29): Fire held to charge (levels 1–3, charges spent on release),
// Berserk doubles the rate of every attack (melee, throws and Fire), Phase's step is free (the invisibility is the
// only charge: ABILITY.phase.invisible — 10 s since the user's 17:08 ruling — refilled 10 s after it ends). Real Player and kit.
import { describe, expect, it } from 'vitest';
import type { Action, HitInfo, InputState } from '../../core/contract';
import { castBreakOf } from '../shared/damage';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import { buildHudView } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { ABILITY, COMBAT, MOVE } from '../shared/tuning';
import { CUE_FIRE_CHARGE } from './playerCombat';
import { BURST_RAYS } from './shuriken';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const X = 'ability1' as Action;
const R = 'ability2' as Action;
const ALERT = { hp: 999, awareness: 'alert' as const };
const F = ABILITY.fire;

const arena = (dummies: Parameters<typeof makeArena>[3] = [], level?: Parameters<typeof makeArena>[4]) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies, level);
  w.settle();
  for (const id of ['berserk', 'fire', 'phase'] as const) w.kit.combat.grantAbility!(id);
  (w.kit.combat as unknown as { ammo: number }).ammo = 0; // (Fire's mark shows)
  w.clear();
  return w;
};
const view = (w: Arena, down: string[] = [], pressed: string[] = []): InputState => {
  const i = w.input(down as never, pressed as never);
  const c = chestOf(w.p);
  i.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z - 3 };
  i.aimDir = { x: 0, y: 0, z: 1 };
  i.cameraYaw = 0;
  return i;
};
const ev = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
const fireView = (w: Arena) => w.kit.combat.hud().abilities!.find((v) => v.id === 'fire')!;
const hud = (w: Arena) => w.kit.combat.hud() as unknown as { fireCharge?: { level: number; progress: number; holding: boolean }; affordances: string[]; throwTarget?: Vec3 | null };
const rate = (w: Arena) => (w.kit.combat as unknown as { attackRate(): number }).attackRate();
/** Hold R for `secs` of sim time (press on the first step), then release and let the bolt fly. */
const hold = (w: Arena, secs: number, during?: (k: number) => void) => {
  w.step(view(w, [R], [R]));
  const n = Math.round(secs / FIXED_DT) - 1;
  for (let k = 0; k < n; k++) {
    w.step(view(w, [R]));
    during?.(k);
  }
  w.step(view(w));
  w.step(view(w), 70);
};
const fireHits = (w: Arena) => w.events('hit').filter((h) => h.kind === 'fire');

describe('A9 FIRE: hold to charge', () => {
  useDepth(ALL_ON);
  for (const [secs, level] of [[0.3, 1], [F.levelTimes[0] + 0.05, 2], [F.levelTimes[1] + 0.05, 3]] as const) {
    it(`held ${secs.toFixed(2)} s → level ${level}: its charges spent on release, its burst radius / damage / poise / castBreakWeight; the bolt and its impact carry the level`, () => {
      const L = F.levels[level - 1];
      // 50 the direct target at 10 m; 51 just inside this level's radius from the burst, 52 just outside it
      const w = arena([dummy(50, AT(-20, 10), ALERT), dummy(51, AT(-20 + L.burstRadius - 0.6, 10), ALERT), dummy(52, AT(-20 - L.burstRadius - 0.6, 10), ALERT)]);
      const before = fireView(w).charges!;
      let lvSeen: number | undefined;
      hold(w, secs, () => {
        const p = w.kit.projectiles().find((q) => (q.view() as { kind: string }).kind === 'fireBolt');
        if (p && lvSeen === undefined) lvSeen = (p.view() as { level?: number }).level;
      });
      expect(fireView(w).charges).toBe(before - L.charges);
      const hits = fireHits(w);
      expect(hits.map((h) => h.targetId).sort()).toEqual([50, 51]);
      expect(hits.find((h) => h.targetId === 50)!.damage).toBe(L.damage);
      expect(hits.find((h) => h.targetId === 51)!.damage).toBe(L.splashDamage);
      const d50 = w.ds[0].log.at(-1) as HitInfo;
      const d51 = w.ds[1].log.at(-1) as HitInfo;
      expect((d50 as { poiseDamage?: number }).poiseDamage).toBe(L.poise);
      expect((d50 as { level?: number }).level).toBe(level);
      expect((d51 as { level?: number }).level).toBe(level); // (the splash carries it too)
      expect(castBreakOf(d50)).toBe(L.castBreakWeight); // the receivers' one source of truth
      expect(castBreakOf(d51)).toBe(0);
      const im = ev(w, 'projectileImpact') as { level?: number; radius?: number; reach?: number[] }[];
      expect(im).toHaveLength(1);
      expect(im[0].level).toBe(level);
      expect(im[0].radius).toBe(L.burstRadius);
      expect(im[0].reach).toHaveLength(BURST_RAYS);
      expect(lvSeen ?? level).toBe(level);
    });
  }
  it('the level never passes the charges owned: with 2 charges a 2 s hold casts level 2', () => {
    const w = arena([dummy(50, AT(-20, 10), ALERT)]);
    hold(w, 0.3); // a tap: 3 → 2
    w.step(view(w), stepAt(F.cooldown) + 1);
    expect(fireView(w).charges).toBe(2);
    hold(w, 2);
    expect(fireView(w).charges).toBe(0);
    expect(fireHits(w).at(-1)!.damage).toBe(F.levels[1].damage);
  });
  it('a DODGE during the hold cancels it and spends nothing; so does a hurt', () => {
    const w = arena([dummy(50, AT(-20, 10), ALERT)]);
    w.step(view(w, [R], [R]));
    w.step(view(w, [R]), 30);
    w.step(view(w, [R, 'forward' as never], ['dodge']));
    w.step(view(w), 60);
    expect(ev(w, 'throw')).toHaveLength(0);
    expect(fireView(w).charges).toBe(F.charges);
    const h = arena([dummy(50, AT(-20, 10), ALERT)]);
    h.step(view(h, [R], [R]));
    h.step(view(h, [R]), 30);
    h.kit.combat.interrupt('hurt');
    h.step(view(h), 60);
    expect(ev(h, 'throw')).toHaveLength(0);
    expect(fireView(h).charges).toBe(F.charges);
  });
  it('while holding: upper body only — the run is capped at holdSpeedMul × run speed; the HUD shows fireCharge, the cue fireCharge, and the mark is Fire\'s', () => {
    const w = arena([dummy(50, AT(-20, 10), ALERT)]);
    w.step(view(w, [R], [R]));
    w.step(view(w, [R]), Math.round(F.levelTimes[0] / FIXED_DT) + 2);
    const d = w.directives.at(-1)!;
    expect(d.maxSpeed).toBeCloseTo(F.holdSpeedMul * MOVE.runSpeed, 6);
    expect((d.anim as { anim: string; charge?: number }).anim).toBe('cast');
    expect((d.anim as { charge?: number }).charge).toBeGreaterThan(0.5);
    const fc = hud(w).fireCharge!;
    expect(fc).toMatchObject({ level: 2, holding: true });
    expect(hud(w).affordances).toContain(CUE_FIRE_CHARGE);
    expect(hud(w).throwTarget?.z).toBeCloseTo(chestOf(w.ds[0]).z, 6);
  });
  it('buildHudView forwards fireCharge while R is held and omits it when not held', () => {
    const w = arena([dummy(50, AT(-20, 10), ALERT)]);
    expect(buildHudView(w.sim.actors, w.p).fireCharge).toBeUndefined();
    w.step(view(w, [R], [R]));
    w.step(view(w, [R]), Math.round(F.levelTimes[0] / FIXED_DT) + 2);
    const held = buildHudView(w.sim.actors, w.p).fireCharge;
    expect(held?.holding).toBe(true);
    expect(held?.level).toBe(2);
    // release R: field disappears once no longer holding
    w.step(view(w));
    w.step(view(w), 5);
    expect(buildHudView(w.sim.actors, w.p).fireCharge).toBeUndefined();
  });
  it("a burst's reach is clipped by a wall (projectileImpact.reach < radius toward it)", () => {
    const w = arena([dummy(50, AT(-20, 10), ALERT)], (l) => l.solids.push(wall(9993, -18.6, 0, 7, -18.2, 4, 13) as never));
    hold(w, 0.3);
    const im = ev(w, 'projectileImpact')[0] as { reach: number[]; radius: number };
    expect(im.reach[0]).toBeLessThan(im.radius - 0.5); // ray 0 points +X: the wall ~1.4 m away
    expect(Math.max(...im.reach)).toBeCloseTo(im.radius, 6);
  });
});

describe('A9 BERSERK: ×2 attack rate (melee, throws, Fire)', () => {
  useDepth(ALL_ON);
  const swipeHitTick = (berserk: boolean) => {
    const w = arena([dummy(50, AT(-20, 1.6), ALERT)]);
    if (berserk) w.step(view(w, [], [X]));
    w.clear();
    w.step(view(w, [], ['attack']));
    for (let k = 1; k < 60; k++) {
      if (w.events('hit').some((h) => h.targetId === 50)) return k;
      w.step(view(w));
    }
    return Infinity;
  };
  it('a light swipe connects in about half the time; damage per hit unchanged', () => {
    const plain = swipeHitTick(false);
    const fast = swipeHitTick(true);
    expect(fast).toBeLessThanOrEqual(Math.ceil(plain / 2) + 1);
    expect(fast).toBeLessThan(plain);
  });
  it('Fire: the hold reaches level 2 at levelTimes[0] / 2; combat reports attackRate 2 (for CharacterView.attackRate)', () => {
    const w = arena([dummy(50, AT(-20, 10), ALERT)]);
    expect(rate(w)).toBe(1);
    w.step(view(w, [], [X]));
    expect(rate(w)).toBe(ABILITY.berserk.attackRate);
    hold(w, F.levelTimes[0] / ABILITY.berserk.attackRate + 0.05);
    expect(fireHits(w).at(-1)!.damage).toBe(F.levels[1].damage);
  });
  it('throws: the throw cooldown runs ×2 (two shurikens leave twice as fast)', () => {
    const throwsIn = (berserk: boolean, secs: number) => {
      const w = makeArena(real, AT(-20, 0), 0, []);
      w.settle();
      w.kit.combat.grantAbility!('berserk');
      if (berserk) w.step(view(w, [], [X]));
      w.clear();
      for (let k = 0; k < Math.round(secs / FIXED_DT); k++) w.step(view(w, [], ['throw']));
      return ev(w, 'throw').length;
    };
    const span = COMBAT.throwCooldown * 2.5;
    expect(throwsIn(true, span)).toBeGreaterThan(throwsIn(false, span));
  });
});

describe(`A9 PHASE: the invisibility is the only charge (${ABILITY.phase.invisible} s; refilled ${ABILITY.phase.recharge} s after it ends)`, () => {
  useDepth(ALL_ON);
  it(`still Phase lasts ${ABILITY.phase.invisible} s; an attack ends it early and the refill runs from then`, () => {
    const w = arena([dummy(50, AT(-20, 1.6), ALERT)]);
    w.step(view(w, [], ['ability3']));
    w.step(view(w), stepAt(5));
    expect(w.directives.at(-1)!.phased).toBe(true);
    w.step(view(w, [], ['attack'])); // breaks it
    w.step(view(w));
    expect(w.directives.at(-1)!.phased).toBeFalsy();
    w.step(emptyInput(), stepAt(ABILITY.phase.recharge) - 4);
    expect(w.kit.combat.hud().abilities!.find((v) => v.id === 'phase')!.charges).toBe(0);
    w.step(emptyInput(), 6);
    expect(w.kit.combat.hud().abilities!.find((v) => v.id === 'phase')!.charges).toBe(1);
  });
});

describe('A9: Fire follows a lock that changes during the cast (one rule with the shuriken)', () => {
  useDepth(ALL_ON);
  it('lock #51, start a tap, switch the lock to #50 before the release: the bolt goes to #50', () => {
    const w = arena([dummy(50, AT(-23, 10), ALERT), dummy(51, AT(-17, 10), ALERT)]);
    const look = (x: number) => {
      const i = view(w);
      const c = chestOf(w.p);
      const dx = x - c.x;
      const dz = 10 - c.z;
      const l = Math.hypot(dx, dz);
      i.aimDir = { x: dx / l, y: 0, z: dz / l };
      i.cameraPos = { x: c.x - (dx / l) * 3, y: c.y + 0.4, z: c.z - (dz / l) * 3 };
      i.cameraYaw = Math.atan2(dx, dz);
      return i;
    };
    const at = (x: number, pressed: string[]) => {
      const i = look(x);
      for (const p of pressed) (i.pressed as Record<string, boolean>)[p] = true;
      return i;
    };
    w.step(look(-17), 2);
    w.step(at(-17, ['lock']));
    w.step(look(-17));
    expect(w.events('lockOn').at(-1)?.targetId).toBe(51);
    w.step(at(-17, ['ability2'])); // the tap: picked #51 (the lock)
    w.step(at(-23, ['lock'])); // (Q again with another enemy framed: switch)
    w.step(look(-23));
    expect(w.events('lockOn').at(-1)?.targetId).toBe(50);
    w.step(look(-23), 70);
    expect(fireHits(w).find((h) => (h.damage as number) === F.damage)?.targetId).toBe(50);
  });
});

describe('A9: R (and F) pressed while busy are BUFFERED like an attack press (real time), and fire once', () => {
  useDepth(ALL_ON);
  type Scn = { name: string; script: (w: Arena, k: number) => string[]; berserk?: boolean };
  const busy = (w: Arena) => (w.kit.combat as unknown as { action: unknown }).action !== null || w.m.mode === 'dodge';
  const SCN: Scn[] = [
    { name: 'light one', script: (_w, k) => (k === 0 ? ['attack'] : []) },
    { name: 'light two', script: (_w, k) => (k === 0 || k === 14 ? ['attack'] : []) },
    { name: 'light three', script: (_w, k) => (k === 0 || k === 14 || k === 28 ? ['attack'] : []) },
    { name: "a heavy's recovery", script: (_w, k) => (k === 0 ? ['heavy'] : []) },
    { name: 'a dodge', script: (_w, k) => (k === 0 ? ['dodge'] : []) },
    { name: 'light one in Berserk', script: (_w, k) => (k === 0 ? ['attack'] : []), berserk: true },
  ];
  /** Run the scenario; R pressed at step `rAt` (or never), held for `holdFor` steps; returns the step the first
   *  legal frame fell on (busy → not busy), the bolts thrown, and the Fire damage dealt. */
  const run = (sc: Scn, rAt: number | null, holdFor = 0) => {
    const w = arena([dummy(50, AT(-20, 9), { hp: 999, awareness: 'alert' })]);
    if (sc.berserk) w.step(view(w, [], [X]));
    w.clear();
    let legal = -1;
    let wasBusy = false;
    for (let k = 0; k < 160; k++) {
      const pressed = [...sc.script(w, k)];
      const down: string[] = [];
      if (rAt !== null && k === rAt) pressed.push(R);
      if (rAt !== null && k >= rAt && k < rAt + Math.max(1, holdFor)) down.push(R);
      if (sc.name === 'a dodge' && k === 0) down.push('forward');
      w.step(view(w, down, pressed));
      const b = busy(w);
      if (wasBusy && !b && legal < 0) legal = k;
      wasBusy = b;
    }
    return { legal, bolts: ev(w, 'throw').filter((e) => e.kind === 'fireBolt').length, castAt: -1, w };
  };
  const BUF = stepAt(COMBAT.attackBuffer);
  for (const sc of SCN) {
    it(`${sc.name}: an R press ${BUF - 3} steps before the first legal frame casts exactly once; ${BUF + 3} steps before (0.05 s outside the window) nothing`, () => {
      const probe = run(sc, null);
      expect(probe.legal).toBeGreaterThan(BUF + 3);
      const inside = run(sc, probe.legal - (BUF - 3));
      expect(inside.bolts).toBe(1);
      const outside = run(sc, probe.legal - (BUF + 3));
      expect(outside.bolts).toBe(0);
      expect(fireView(outside.w).charges).toBe(F.charges); // nothing spent
    });
  }
  it('during a throw R casts at once (a throw does not block a cast): exactly one bolt', () => {
    const w = arena([dummy(50, AT(-20, 9), { hp: 999, awareness: 'alert' })]);
    (w.kit.combat as unknown as { ammo: number }).ammo = 1; // (one to throw)
    w.step(view(w, [], ['throw']));
    w.step(view(w, [], [R]));
    w.step(view(w), 60);
    expect(ev(w, 'throw').filter((e) => e.kind === 'fireBolt')).toHaveLength(1);
  });
  it('R HELD through a swing\'s recovery: the hold starts at the first legal frame — level 2 one second after it, not one second after the press', () => {
    const sc = SCN[0];
    const probe = run(sc, null);
    const pressAt = probe.legal - (BUF - 3);
    const toLegal = probe.legal - pressAt; // steps held before the cast could start
    const L2 = Math.round(F.levelTimes[0] / FIXED_DT);
    const early = run(sc, pressAt, toLegal + L2 - 4); // released just before level 2 (counted from the legal frame)
    expect(fireHits(early.w).find((h) => h.targetId === 50)?.damage).toBe(F.levels[0].damage);
    const late = run(sc, pressAt, toLegal + L2 + 4);
    expect(fireHits(late.w).find((h) => h.targetId === 50)?.damage).toBe(F.levels[1].damage);
  });
  it('a hurt clears a buffered R (nothing is cast later)', () => {
    const sc = SCN[0];
    const probe = run(sc, null);
    const w = arena([dummy(50, AT(-20, 9), { hp: 999, awareness: 'alert' })]);
    w.clear();
    for (let k = 0; k < 160; k++) {
      const pressed = [...sc.script(w, k)];
      if (k === probe.legal - (BUF - 3)) pressed.push(R);
      w.step(view(w, [], pressed));
      if (k === probe.legal - (BUF - 3)) w.kit.combat.interrupt('hurt');
    }
    expect(ev(w, 'throw').filter((e) => e.kind === 'fireBolt')).toHaveLength(0);
  });
});

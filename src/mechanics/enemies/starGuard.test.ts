// STRUCK BY A STAR, THE RED MOVES (docs/mechanics/star-guard.md): the red blade under the shared rule (shared/starGuard.ts, ./starRed.ts). Real player,
// real throw and real reds wherever a throw's rhythm or flight matters; where only the moment of the hit does, the star is given to him as the
// shuriken gives it (thrownFrom), so that every run has it. Lines start with [star red]. GUARDS says what each row is red without.
import { afterEach, describe, expect, it } from 'vitest';
import type { InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { box3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { arena, at, bladeSpawn, flatLevel, solid, type Arena } from '../archer/testkit';
import { onGround } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { STAR_RULE_OFF } from '../shared/starGuard';
import { chestOf } from '../shared/targeting';
import { SharedTurn } from '../shared/turn';
import { COMBAT, NINJA, STAR } from '../shared/tuning';
import type { NinjaActor } from './index';
import { squadFor } from './squad';
import { starFree } from './starRed';
import { playerReach, TACTICS } from './tactics';
import { flatLevel as landLevel } from './testkit';

const PI = Math.PI;
const R = BODY_SIZE.ninja.radius, H = BODY_SIZE.ninja.height;
const T = { timeout: 600_000 };
const say = (s: string): void => console.log(`[star red] ${s}`);
const ONE = COMBAT.shurikenDamage;
const twenty = Array.from({ length: 20 }, (_, k) => k);

afterEach(() => STAR_RULE_OFF.clear());
function ruleOff<X>(play: () => X): X {
  STAR_RULE_OFF.add('blade');
  try {
    return play();
  } finally {
    STAR_RULE_OFF.delete('blade');
  }
}

// ---------------------------------------------------------------- the bench
type Inner = { starLast: number; throwCooldown: number; startThrow(ctx: unknown, p: unknown): void };
const inner = (a: NinjaActor): Inner => a as unknown as Inner;
const action = (a: NinjaActor): string => a.debug().action;
const evades = (a: NinjaActor): boolean => action(a) === 'starRoll' || action(a) === 'starParry';
const warns = (s: string): boolean => s === 'windup' || s === 'throwWindup';
const heal = (w: Arena): void => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(99);

/** Over all runs of this file: warnings that turned into an evasion, warnings whose blow came at another time than its own, and warnings begun in the
 *  middle of an evasion. */
const TALLY = { steps: 0, warnings: 0, evasions: 0, cancelled: 0, moved: 0, together: 0 };
const was = new WeakMap<NinjaActor, { action: string; since: number }>();
function step(w: Arena, i?: InputState): void {
  const before = w.blades.map(action);
  w.step(i);
  heal(w);
  TALLY.steps++;
  w.blades.forEach((a, k) => {
    const now = action(a), old = was.get(a);
    if (warns(before[k]) && evades(a)) TALLY.cancelled++;
    if (warns(now) && (before[k] === 'starRoll' || before[k] === 'starParry')) TALLY.together++;
    if (now === old?.action) return;
    if (old && (now === 'strike' || now === 'throwRelease')) {
      const own = now === 'strike' ? NINJA.slashTelegraph : NINJA.throwTelegraph;
      if (warns(old.action) && Math.abs(w.sim.time - old.since - own) > 1.5 * FIXED_DT) TALLY.moved++;
    }
    if (warns(now)) TALLY.warnings++;
    if (evades(a)) TALLY.evasions++;
    was.set(a, { action: now, since: w.sim.time });
  });
}
const pass = (w: Arena, seconds: number, i?: () => InputState): void => {
  for (let k = Math.round(seconds / FIXED_DT); k > 0; k--) step(w, i?.());
};
const until = (w: Arena, ok: () => boolean, max = 10): boolean => {
  for (let k = Math.round(max / FIXED_DT); k > 0 && !ok(); k--) step(w);
  return ok();
};

/** An input that looks at him (combat's own aim leads him within its range). */
function look(w: Arena, a: NinjaActor, down: Parameters<Arena['input']>[0] = [], pressed: Parameters<Arena['input']>[1] = []): InputState {
  const c = w.player.motor.center(), g = chestOf(a);
  const v = { x: g.x - c.x, y: g.y - c.y, z: g.z - c.z }, l = Math.hypot(v.x, v.y, v.z) || 1;
  w.setCamera(yawOf(v));
  const i = w.input(down, pressed);
  i.cameraPos = { ...c };
  i.aimDir = { x: v.x / l, y: v.y / l, z: v.z / l };
  return i;
}
const thrown = (w: Arena): number => w.events('throw', (p) => p.ownerId === w.player.id).length;
const starHits = (w: Arena, a: NinjaActor) => w.events('hit', (p) => p.targetId === a.id && p.kind === 'shuriken');
const sparks = (w: Arena, a: NinjaActor) => w.events('deflect', (p) => p.targetId === a.id && p.kind === 'shuriken' && p.guard === true);
/** A star given to him now, thrown from `from` (default: the player's chest). */
function star(w: Arena, a: NinjaActor, from: Vec3 = w.player.motor.center()): HitResultEx {
  const before = action(a);
  const r = deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'shuriken', damage: ONE, knockback: 2.5, lift: 0.2, poiseDamage: COMBAT.shurikenPoise, from }), thrownFrom: { ...from } });
  if (warns(before) && evades(a)) TALLY.cancelled++; // (given between two steps: step() cannot see it)
  return r;
}
const cut = (w: Arena, a: NinjaActor, damage = 1): HitResultEx => deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage, knockback: 3 }));
/** On guard from now, as after a star. */
const guard = (w: Arena, a: NinjaActor): void => void (a.starGuard.until = w.sim.time + STAR.guard);
/** One alert red `d` m in front of the player, who does not throw of his own accord. */
function alerted(id: number, d: number, level: Level = flatLevel()): { w: Arena; a: NinjaActor } {
  const w = arena([bladeSpawn(id, at(0, 0, d), PI)], at(0, 0, 0), { level });
  pass(w, 0.1);
  w.alertAll();
  inner(w.blades[0]).throwCooldown = 9;
  return { w, a: w.blades[0] };
}
/** m he has moved across the line of a throw from `from` to `p0`. */
const across = (from: Vec3, p0: Vec3, p: Vec3): number => {
  const x = p0.x - from.x, z = p0.z - from.z, l = Math.hypot(x, z);
  return Math.abs((p.x - p0.x) * z - (p.z - p0.z) * x) / l;
};

// ---------------------------------------------------------------- spam
/** What rule 4 calls busy: his own attack, and what the sword did to him. */
const OWN_DOING = new Set(['windup', 'strike', 'recover', 'throwWindup', 'throwRelease', 'stagger', 'down', 'getUp', 'launched']);
/** `n` stars as fast as the game lets him, beginning at moment `k`. */
function spam(n: number, d: number, k: number, unaware = false) {
  const w = arena([bladeSpawn(6000 + k, at(0, 0, d), unaware ? 0 : PI)], at(0, 0, 0)), a = w.blades[0];
  w.kit.combat.setShurikenMax(n, false);
  pass(w, 0.1);
  if (!unaware) w.alertAll();
  pass(w, k * 0.02);
  const free: boolean[] = [];
  const real = a.receiveHit.bind(a);
  a.receiveHit = (hit, ctx) => {
    // (by the rule's own list, not by starBusy, which is what is tested here)
    if (hit.kind === 'shuriken') free.push(!OWN_DOING.has(action(a)));
    return real(hit, ctx);
  };
  let seen = 0, unseen = 0;
  const watch = (): void => {
    if (a.starGuard.n === seen) return;
    seen = a.starGuard.n;
    const v = a.view();
    // (past the 0.5 s of a volley's evasions he goes on, and the star only glances off: kind 'guard', no pose)
    if (!v.starEvade || v.starEvade.n !== seen || (v.starEvade.kind !== 'guard' && v.anim !== 'dodge' && v.anim !== 'recoil')) unseen++;
  };
  for (let s = 0; s < 8 / FIXED_DT && thrown(w) < n; s++) {
    step(w, look(w, a, [], ['throw']));
    watch();
  }
  for (let s = 0; s < 1.2 / FIXED_DT; s++) {
    step(w, look(w, a));
    watch();
  }
  const hits = starHits(w, a);
  // (a later star that found him in the middle of an attack: the rule's own opening, counted apart)
  const open = hits.filter((_, i) => i > 0 && !free[i]).reduce((s, h) => s + (h.p.damage as number), 0);
  return { thrown: thrown(w), damage: hits.reduce((s, h) => s + (h.p.damage as number), 0) - open, open, evaded: a.starGuard.n, sparks: sparks(w, a).length, unseen, lives: a.alive() };
}

describe('spam', () => {
  // GUARDS: his flinch is not busy (starRed.ts FREE without 'hurt'). The game's own throws are 0.3 s apart and hardly ever meet it, so it is asked here
  it('a star in the flinch of the one before is evaded', T, () => {
    for (const k of twenty) {
      const { w, a } = alerted(6040 + k, 10);
      pass(w, k * FIXED_DT);
      expect(star(w, a).applied).toBe(true);
      pass(w, 0.1);
      expect(action(a), 'the premise').toBe('hurt');
      expect(star(w, a), `red ${k}`).toMatchObject({ applied: false, deflected: true });
    }
  });
  // GUARDS: the class takes the rule at all (starGuard / starBusy / evadeStar)
  for (const unaware of [false, true])
    it(`${unaware ? "from hiding: two stars' worth" : "alert: one star's worth"}, with 3 and with 7, at 10 and 20 m; each evaded star sparks and shows`, T, () => {
      const want = unaware ? ONE * COMBAT.shurikenSneakMul : ONE;
      for (const n of [3, 7]) for (const d of [10, 20]) {
        const runs = twenty.map((k) => spam(n, d, k, unaware)), right = runs.filter((r) => r.damage === want).length;
        say(`${unaware ? 'from hiding' : 'alert'}, ${n} at ${d} m: damage ${runs.map((r) => r.damage).join(' ')} (${want} in ${right} of 20); into an attack of his ${runs.map((r) => r.open).join(' ')}; evaded ${runs.map((r) => r.evaded).join(' ')}`);
        expect(runs.every((r) => r.thrown === n), 'all were thrown').toBe(true);
        // (the most it can be from hiding, on one rising from his ambush: the double and two more, 16 + 8 + 8 = 32 of his 40)
        expect(runs.filter((r) => r.lives).length, `${n} at ${d} m: he lives`).toBe(20);
        expect(right, `${n} at ${d} m`).toBeGreaterThanOrEqual(19);
        expect(runs.reduce((s, r) => s + r.open, 0), 'none is booked as an opening of his: he waits the volley out').toBe(0);
        // GUARDS: the pose set in beginEvasion on the very step, view().starEvade, and the event
        expect(runs.reduce((s, r) => s + r.evaded, 0)).toBeGreaterThan(0);
        for (const r of runs) expect([r.sparks, r.unseen], 'sparks = evaded, none unseen').toEqual([r.evaded, 0]);
      }
    });
  // GUARDS: the bench itself (it can tell), and the switch
  it('with the rule off the same throws do more', T, () => {
    const runs = ruleOff(() => twenty.map((k) => spam(3, 10, k)));
    say(`rule off, 3 at 10 m: damage ${runs.map((r) => r.damage + r.open).join(' ')}`);
    expect(runs.filter((r) => r.damage + r.open > ONE).length).toBeGreaterThanOrEqual(16);
    expect(runs.every((r) => r.evaded === 0)).toBe(true);
  });
});

// ---------------------------------------------------------------- busy
describe('busy, he is hit', () => {
  // GUARDS: starFree: 'windup', 'throwWindup', 'recover' are not in it
  for (const what of ['windup', 'throwWindup', 'recover'])
    it(`a star into his ${what} lands, 20 moments of 20`, T, () => {
      const rows = twenty.map((k) => {
        const { w, a } = alerted(6100 + k, what === 'throwWindup' ? 12 : 3);
        if (what === 'throwWindup') {
          pass(w, 0.5);
          inner(a).startThrow(w.ctx(), w.player);
        } else until(w, () => action(a) === what);
        for (let s = Math.floor(k * 1.2); s > 0; s--) step(w);
        const found = action(a);
        guard(w, a);
        return { found, applied: star(w, a).applied };
      });
      say(`into his ${what}: ${rows.filter((r) => r.applied).length} of 20 land`);
      for (const r of rows) expect(r).toEqual({ found: what, applied: true });
    });
  // GUARDS: starRed.ts FREE holds these five and nothing else, and starBusy's line about the air
  it('every other action of his is busy; thrown into the air or in the air by himself, a star lands', () => {
    for (const s of ['none', 'hurt', 'backstep', 'starRoll', 'starParry']) expect(starFree(s), s).toBe(true);
    for (const s of [...OWN_DOING, 'climbJump', 'climb', 'hang', 'mantle', 'hop', 'dropOut', 'fall', 'standUp']) expect(starFree(s), s).toBe(false);
    for (const lift of [3, 0]) {
      const { w, a } = alerted(6190 + lift, 10);
      a.pos.y += 2.5;
      Object.assign(a, { grounded: false });
      a.vel.y = lift;
      guard(w, a);
      expect(star(w, a).applied, `2.5 m up, ${lift} m/s`).toBe(true);
    }
  });
  // GUARDS: that a cut reaches the shared part's clock (swordAt), and that nothing of the red's own answers in its stead
  it('0.1 to 0.5 s after a cut it lands, 20 of 20; after 0.7 s it is evaded', T, () => {
    const after = (steps: number, id: number): HitResultEx => {
      const { w, a } = alerted(id, 35);
      pass(w, 0.5);
      guard(w, a);
      expect(cut(w, a).applied).toBe(true);
      for (let s = 0; s < steps; s++) step(w);
      return star(w, a);
    };
    const lands = twenty.map((k) => after(6 + Math.round((k * 24) / 19), 6200 + k)), late = twenty.map((k) => after(42, 6230 + k));
    say(`after a cut: ${lands.filter((r) => r.applied).length} of 20 land; after 0.7 s ${late.filter((r) => r.deflected).length} of 20 are evaded`);
    expect(lands.every((r) => r.applied)).toBe(true);
    expect(late.every((r) => r.deflected && !r.applied)).toBe(true);
  });
});

// ---------------------------------------------------------------- mixing, pacing, and his own attacks
describe('what pays', () => {
  // GUARDS: no invulnerability and no step out of reach in the evasion
  it('throw, close, cut: the first cut lands as often as with the rule off, at least 18 of 20', T, () => {
    const play = (k: number): boolean => {
      const { w, a } = alerted(6300 + k, 9 + k * 0.15);
      pass(w, 0.3);
      for (let s = 0; s < 120 && thrown(w) === 0; s++) step(w, look(w, a, [], ['throw']));
      for (let s = 0; s < 240 && distXZ(w.player.pos, a.pos) > 2.4; s++) step(w, look(w, a, ['forward']));
      step(w, look(w, a, [], ['attack']));
      pass(w, 0.35, () => look(w, a));
      return w.events('hit', (p) => p.targetId === a.id && p.attackerId === w.player.id && p.kind !== 'shuriken').length > 0;
    };
    const on = twenty.map(play).filter(Boolean).length, off = ruleOff(() => twenty.map(play)).filter(Boolean).length;
    say(`throw, close, cut: ${on} of 20 first cuts land, rule off ${off}`);
    expect(on).toBeGreaterThanOrEqual(18);
    expect(on).toBeGreaterThanOrEqual(off);
  });
  // GUARDS: receiveHit ends an evasion ("struck by anything in the middle of an evasion")
  it('a cut in the middle of a roll or a parry lands and ends it', () => {
    for (const d of [15, 3]) {
      const { w, a } = alerted(6330 + d, 15);
      pass(w, 0.5);
      guard(w, a);
      star(w, a, { x: a.pos.x, y: 1, z: a.pos.z - d });
      expect(action(a)).toBe(d > STAR.near ? 'starRoll' : 'starParry');
      pass(w, 0.1);
      // (he shrugs this cut off, no flinch and no hop-back: only receiveHit's own line ends the evasion)
      Object.assign(a, { flinchImmunity: 0.5, backstepCd: 9 });
      expect(cut(w, a, 10)).toMatchObject({ applied: true, damage: 10 });
      expect(evades(a)).toBe(false);
      expect(a.view().starEvade).toBeUndefined();
    }
  });
  // GUARDS: nothing of the red's prolongs the 3 s
  it('one star every 3.2 s lands each time, 20 of 20', T, () => {
    const { w, a } = alerted(6340, 15);
    let landed = 0;
    for (let k = 0; k < 20; k++) {
      if (star(w, a).applied) landed++;
      pass(w, 3.2);
      a.health.heal(99);
    }
    say(`one star every 3.2 s: ${landed} of 20 land, ${a.starGuard.n} evaded`);
    expect(landed).toBe(20);
  });
  // GUARDS: the length of an evasion (a longer one, or one that begins anew for ever, costs him his attacks) and its tokens
  it('under stars, as many as the game gives him, he attacks at least 80 % as often as with the rule off and no stars', T, () => {
    const minute = (k: number, stars: boolean): number => {
      const { w, a } = alerted(6350 + k, 10);
      inner(a).throwCooldown = 1;
      for (let s = 0; s < 60 / FIXED_DT; s++) {
        step(w, look(w, a, [], stars ? ['throw'] : []));
        a.health.heal(99);
      }
      return w.events('enemyTelegraph', (p) => p.enemyId === a.id).length;
    };
    const ks = twenty.slice(0, 6), on = ks.map((k) => minute(k, true)), off = ruleOff(() => ks.map((k) => minute(k, false)));
    const sum = (l: number[]): number => l.reduce((s, n) => s + n, 0);
    say(`attacks a minute under stars ${on.join(' ')} = ${sum(on)}; no stars, rule off ${off.join(' ')} = ${sum(off)}`);
    expect(sum(off)).toBeGreaterThan(0);
    expect(sum(on)).toBeGreaterThanOrEqual(0.8 * sum(off));
  });
});

// ---------------------------------------------------------------- the move
describe('he moves', () => {
  // GUARDS: payStar (he begins within STAR.react), starWay (across), and `near` (in place)
  it('after the star that lands within 0.25 s, and on each evaded one: 2 m across the line, or in place and within reach', () => {
    for (const first of [true, false]) for (const d of [20, 8, 3]) for (const k of [0, 1, 2, 3]) {
      const { w, a } = alerted(6400 + k, d);
      pass(w, first ? 0.05 : 0.02);
      if (!first) guard(w, a);
      const from = w.player.motor.center(), t0 = w.sim.time;
      expect(star(w, a).applied).toBe(first);
      until(w, () => evades(a), 1);
      const after = w.sim.time - t0 - FIXED_DT, p0 = { ...a.pos }, kind = action(a), anim = a.view().anim;
      let steps = 0;
      while (evades(a) && steps++ < 60) step(w);
      const x = across(from, p0, a.pos), name = `${first ? 'landed' : 'evaded'}, from ${d} m, red ${k}`;
      say(`${name}: ${kind} after ${Math.max(0, after).toFixed(3)} s, ${x.toFixed(2)} m across, ${(steps * FIXED_DT).toFixed(2)} s`);
      expect(after, name).toBeLessThanOrEqual(STAR.react + 1e-6);
      expect(steps * FIXED_DT, name).toBeLessThanOrEqual(STAR.evade + FIXED_DT);
      if (d > STAR.near) {
        expect([kind, anim], name).toEqual(['starRoll', 'dodge']);
        expect(x, name).toBeGreaterThanOrEqual(STAR.step - 0.05);
      } else {
        expect([kind, anim], name).toEqual(['starParry', 'recoil']);
        expect(distXZ(a.pos, w.player.pos), name).toBeLessThanOrEqual(playerReach());
      }
    }
  });
  // GUARDS: `hidden` in starWay
  // GUARDS: view().starEvade while he evades (Characters, b7691f0d)
  it('the picture is told of his first move too, and a star that finds him rolling does not start the roll anew', () => {
    for (const d of [12, 3]) {
      const { w, a } = alerted(6450 + d, d);
      star(w, a);
      expect(a.starGuard.n, 'it landed').toBe(0);
      expect(until(w, () => evades(a), 1)).toBe(true);
      const kind = d > 4 ? 'roll' : 'parry';
      let t = -1, seen = 0;
      while (evades(a)) {
        const e = a.view().starEvade;
        expect(e, `${kind}: shown on every step`).toMatchObject({ kind, n: a.starGuard.n });
        expect(e!.t).toBeGreaterThanOrEqual(t);
        t = e!.t;
        if (kind === 'roll' && ++seen === 8) {
          star(w, a);
          expect(a.starGuard.n, 'evaded in the roll').toBe(1);
          expect(a.view().starEvade).toMatchObject({ kind, n: 1, t });
        }
        step(w);
      }
      expect(t, `${kind}: to its end`).toBeGreaterThan(0.85);
    }
  });
  it('with cover on one side he rolls behind it', () => {
    for (const side of [1, -1]) {
      // (a screen between him and the thrower that leaves the throw's own line open)
      const { w, a } = alerted(6420, 15, flatLevel([solid(box3(side > 0 ? 0.8 : -4, 0, 12.5, side > 0 ? 4 : -0.8, 3, 12.8))]));
      guard(w, a);
      const from = w.player.motor.center();
      star(w, a);
      while (evades(a)) step(w);
      expect(Math.sign(a.pos.x), `cover at ${side}`).toBe(side);
      expect(w.sim.physics.lineOfSight(from, { x: a.pos.x, y: a.pos.y + H * 0.6, z: a.pos.z })).toBe(false);
    }
  });
  // GUARDS: evadeStar's own bookkeeping: what he learns, and what must not hear of it
  it('an evaded star tells him where it came from and hurts nobody', () => {
    const { w, a } = alerted(6430, 20);
    pass(w, 0.3);
    guard(w, a);
    const sq = squadFor(w.sim.physics, 1) as unknown as { lastHurt: number }, hurt = sq.lastHurt, hp = a.hp();
    expect(star(w, a, { x: 12, y: 1, z: a.pos.z })).toMatchObject({ applied: false, deflected: true });
    expect(a.hp()).toBe(hp);
    expect(sq.lastHurt, 'noteHurt').toBe(hurt);
    // (that he is told at all: he knew the player at x = 0, and now he looks toward the side it came from. A guard with a box: starVolley.test.ts)
    expect(a.debug().lastKnown!.x, 'toward x = 12').toBeGreaterThan(1);
    w.sim.events.emit('playerRespawn', { pos: at(0, 0, 0) });
    step(w);
    expect(evades(a), 'his respawn ends it').toBe(false);
    expect(a.view().starEvade).toBeUndefined();
    expect(star(w, a).applied, 'and the first star after it lands').toBe(true);
  });
  // GUARDS: clearStars in die() and retire()
  it('his death and `retire` leave nothing of it', () => {
    for (const end of ['death', 'retire'] as const) {
      const { w, a } = alerted(6440, 20);
      guard(w, a);
      star(w, a);
      expect(evades(a)).toBe(true);
      if (end === 'death') cut(w, a, 999);
      else a.retire(w.ctx());
      expect([evades(a), a.starGuard.until, a.view().starEvade], end).toEqual([false, -Infinity, undefined]);
    }
  });
});

// ---------------------------------------------------------------- where he may not go
/** 20 stars from 20 sides at a red who stands at `home`; `wrong` names what is wrong with a step of an evasion. */
function allRound(w: Arena, home: Vec3, d: number, wrong: (a: NinjaActor, p0: Vec3) => string | null, before: () => void = () => {}) {
  const a = w.blades[0], out = { roll: 0, parry: 0, turned: 0, bad: [] as string[] };
  const put = (): void => {
    before();
    Object.assign(a.pos, home);
    Object.assign(a.vel, at(0, 0, 0));
  };
  for (const k of twenty) {
    for (let s = 0; s < 90 && (s < 2 || action(a) !== 'none'); s++) {
      put();
      inner(a).throwCooldown = 9;
      step(w);
    }
    put();
    const b = (2 * PI * k) / 20, p0 = { ...a.pos }, n = a.starGuard.n;
    guard(w, a);
    inner(a).starLast = -Infinity; // (each a throw of its own, no volley)
    star(w, a, { x: p0.x + Math.sin(b) * d, y: p0.y + 1, z: p0.z + Math.cos(b) * d });
    if (a.starGuard.n === n) {
      out.turned++; // (thrown across a battle's edge)
      continue;
    }
    const len = action(a) === 'starRoll' ? (a as unknown as { starRoll: { len: number } }).starRoll.len : 0;
    if (len > 0) out.roll++;
    else out.parry++;
    for (let s = 0; s < 40 && evades(a); s++) {
      step(w);
      const p = a.pos, name = `star ${k} at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}): `, bad = wrong(a, p0);
      if (bad) out.bad.push(name + bad);
      if (!w.sim.physics.isFree(bodyBox({ pos: { x: p.x, y: p.y + 0.1, z: p.z }, radius: R * 0.95, height: H - 0.2 }))) out.bad.push(`${name}in a solid`);
    }
    // (a way that was judged free is gone to its end: he does not roll against a wall, an edge or a mate. Down a slope he may stop up to 0.15 m short: the
    // way is judged from the middle of his footprint, the steps from its highest corner)
    if (distXZ(a.pos, p0) < len - 0.15) out.bad.push(`star ${k}: ${distXZ(a.pos, p0).toFixed(2)} of ${len.toFixed(2)} m`);
  }
  return out;
}

describe('where he may not go', () => {
  const far = at(0, 0, 50);
  const fell = (a: NinjaActor, p0: Vec3): string | null => (Math.abs(a.pos.y - p0.y) > TACTICS.defensiveMaxDrop ? 'off his surface' : null);
  const check = (name: string, r: ReturnType<typeof allRound>, rolls: number): void => {
    say(`${name}: rolls ${r.roll}, parries ${r.parry}, not the rule's ${r.turned}${r.bad.length ? `; WRONG ${r.bad.slice(0, 3).join('; ')}` : ''}`);
    expect(r.bad, name).toEqual([]);
    expect(r.roll + r.parry, `${name}: stars that asked the rule`).toBeGreaterThan(0);
    expect(r.roll, `${name}: there is room for some rolls`).toBeGreaterThanOrEqual(rolls);
  };
  // GUARDS: surfaceTravel in starRoom, and the drop test in rollStep
  it('beside a drop of 4 m', T, () => {
    const w = arena([bladeSpawn(6500, at(2.4, 4, 0), 0)], far, { level: flatLevel([solid(box3(-3, 0, -3, 3, 4, 3))]) });
    check('drop', allRound(w, at(2.4, 4, 0), 12, fell), 1);
  });
  // GUARDS: the same (isFree)
  it('beside a wall', T, () => {
    const w = arena([bladeSpawn(6501, at(0, 0, 0), 0)], far, { level: flatLevel([solid(box3(0.6, 0, -8, 1, 4, 8))]) });
    check('wall', allRound(w, at(0, 0, 0), 12, fell), 1);
  });
  // GUARDS: the water in starPlace
  // (his feet as they rest there, on the highest corner of his footprint: put any deeper he stands in the hill, and no way is free)
  // (the other four lie along the fall line: steeper than about 11 degrees up or 15 down there is no room for 2 m, and he answers in place at any
  // distance. The Lead's rule 6 as written, 43fe911d: no fault)
  it('on a hillside of 20 degrees he rolls as well', T, () => {
    const k = Math.tan((20 * PI) / 180), y = 0.9 * R * k + 0.005;
    const w = arena([bladeSpawn(6511, at(0, y, 0), 0)], at(0, 0, -40), { level: landLevel([], [], (_x, z) => z * k) });
    check('hillside', allRound(w, at(0, y, 0), 12, () => null), 14);
  });
  it('beside deep water', T, () => {
    // (a bank that falls 0.3 m a metre from z = 2; the water stands at 0: 0.9 m deep at z = 5)
    const level: Level = { ...landLevel([], [], (_x, z) => (z > 2 ? -(z - 2) * 0.3 : 0)), rivers: [{ points: [{ x: -55, y: 22 }, { x: 55, y: 22 }], widths: [40, 40], surfaceY: [0, 0], flow: 0 }] };
    const w = arena([bladeSpawn(6502, at(0, -0.62, 4.4), 0)], at(0, 0, -50), { level });
    const deep = (a: NinjaActor): string | null => {
      const q = w.sim.physics.waterAt(a.pos.x, a.pos.z);
      return q && q.surfaceY - a.pos.y > TACTICS.starWade + 0.15 ? 'too deep' : null;
    };
    expect(w.sim.physics.waterAt(0, 8), 'the water is there').not.toBeNull();
    check('water', allRound(w, at(0, -0.62, 4.4), 12, deep), 1);
  });
  // GUARDS: `closed` in starPlace (update()'s keepOnSide would stop him too, but he would roll against it)
  it("beside a battle's edge", T, () => {
    const ground = [box3(-10, 0, 0, 10, 0, 14)];
    const w = arena([bladeSpawn(6503, at(0, 0, 0.8), 0)], at(0, 0, 13), { level: { ...flatLevel(), battles: [{ groupId: 1, gap: 0.4, ground }] } });
    check('edge', allRound(w, at(0, 0, 0.8), 8, (a) => (onGround(ground, a.pos.x, a.pos.z) ? null : 'over the edge')), 1);
  });
  // GUARDS: `box` in starPlace
  it('in a guard box of 2 x 2 m', T, () => {
    const guardBox = box3(-1, 0, -1, 1, 0, 1);
    const w = arena([bladeSpawn(6504, at(0, 0, 0), 0, { guardBox })], far);
    const r = allRound(w, at(0, 0, 0), 12, (a) => (Math.abs(a.pos.x) > 1 + 1e-6 || Math.abs(a.pos.z) > 1 + 1e-6 ? 'out of his box' : null));
    check('box', r, 0);
    expect(r.parry, 'no 2 m from its middle').toBe(20);
  });
  // GUARDS: bodyClearance in starRoom and rollStep
  it('between two mates', T, () => {
    const w = arena([bladeSpawn(6505, at(0, 0, 0), 0), bladeSpawn(6506, at(1.1, 0, 0), PI, { groupId: 2 }), bladeSpawn(6507, at(-1.1, 0, 0), PI, { groupId: 3 })], at(0, 0, 50));
    const mates = w.blades.slice(1);
    const r = allRound(w, at(0, 0, 0), 12, (a) => (mates.some((m) => distXZ(m.pos, a.pos) < 2 * R - 0.08) ? 'through a mate' : null), () => mates.forEach((m, i) => Object.assign(m.pos, at(i ? -1.1 : 1.1, 0, 0))));
    check('mates', r, 1);
  });
  // GUARDS: null of starWay → the parry
  it('no room at all: he parries, wherever the player is', T, () => {
    const w = arena([bladeSpawn(6508, at(0, 4, 0), 0)], far, { level: flatLevel([solid(box3(-0.5, 0, -0.5, 0.5, 4, 0.5))]) });
    const r = allRound(w, at(0, 4, 0), 12, fell);
    check('pillar', r, 0);
    expect(r.parry).toBe(20);
  });
});

// ---------------------------------------------------------------- the others, and nobody's star
describe('the others', () => {
  const three = (seed: number): Arena => {
    const w = arena([0, 1, 2].map((i) => bladeSpawn(6600 + seed * 10 + i, at((i - 1) * (2.4 + 0.35 * seed) + 0.4 * seed, 0, 6.5 + 0.7 * seed + (i === seed % 3 ? 1.1 : 0)), PI)), at(0, 0, 0), { level: { ...flatLevel(), battles: [{ groupId: 1, gap: 0.4 }] } });
    pass(w, 0.1);
    w.alertAll();
    return w;
  };
  const turnOf = (w: Arena): SharedTurn => squadFor(w.sim.physics, 1).turn!;
  // GUARDS: an evasion holds no turn and gives none (runAction's case, beginEvasion not through interruptAction)
  it('one of three is under stars: the other two attack at least 80 % as often, no turn is overrun and none clashes', T, () => {
    const play = (seed: number, stars: boolean): { others: number; bad: number } => {
      const w = three(seed), a = w.blades[0];
      for (let s = 0; s < 30 / FIXED_DT; s++) {
        if (stars && s % 40 === 0) star(w, a);
        step(w);
        for (const b of w.blades) b.health.heal(99);
      }
      return { others: w.events('enemyTelegraph', (p) => p.enemyId !== a.id).length, bad: turnOf(w).stats.overran + turnOf(w).stats.clashes };
    };
    const seeds = [0, 1, 2, 3], on = seeds.map((s) => play(s, true)), off = ruleOff(() => seeds.map((s) => play(s, false)));
    const sum = (l: typeof on): number => l.reduce((n, r) => n + r.others, 0);
    say(`the other two's attacks in 30 s: ${on.map((r) => r.others).join(' ')}; nobody starred, rule off ${off.map((r) => r.others).join(' ')}`);
    expect(on.map((r) => r.bad)).toEqual([0, 0, 0, 0]);
    expect(sum(off)).toBeGreaterThan(0);
    expect(sum(on)).toBeGreaterThanOrEqual(0.8 * sum(off));
  });
  /** One who waits for his turn is starred (`landed`: twice, the first of them lands): how long has he waited before and after? */
  const waits = (seed: number, landed: boolean): { before: number; after: number } | null => {
    const w = three(seed), t = turnOf(w);
    const waiting = () => w.blades.find((b) => action(b) === 'none' && t.waited(b.id, w.sim.time) > 0.3);
    if (!until(w, () => waiting() !== undefined, 20)) return null;
    const a = waiting()!;
    const before = t.waited(a.id, w.sim.time);
    if (landed) star(w, a);
    else guard(w, a);
    if (landed) until(w, () => evades(a), 1);
    star(w, a);
    while (evades(a)) step(w);
    return { before, after: t.current() === a.id ? Infinity : t.waited(a.id, w.sim.time) };
  };
  // GUARDS: keep in the evasion, once it is longer than TURN.lapse (0.5 s); at today's lengths he would keep his place without it
  it('a star evaded does not cost him his place in the queue', T, () => {
    expect(Math.max(TACTICS.starRollTime, TACTICS.starParryTime), 'no evasion is longer than the rule allows').toBeLessThanOrEqual(STAR.evade);
    const rows = [0, 1, 2, 3, 4, 5].map((s) => waits(s, false)).filter((r) => r !== null);
    say(`waited before and after an evaded star: ${rows.map((r) => `${r.before.toFixed(2)} ${r.after.toFixed(2)}`).join(', ')}`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.after).toBeGreaterThan(r.before);
  });
  // GUARDS: SharedTurn.keep, in the flinch and in the evasion together (either alone is enough)
  it('nor do a star that lands, its flinch and the evasion after it', T, () => {
    const rows = [0, 1, 2, 3, 4, 5].map((s) => waits(s, true)).filter((r) => r !== null);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.after).toBeGreaterThan(r.before);
  });

  /** Three reds, and once one of them waits his turn beside the player, a hand of seven at that one (or, `stars` false, nothing: the same moment, the same
   *  2.2 s). Null: none of them ever waited there. */
  const handOfSeven = (seed: number, stars: boolean) => {
    const w = three(seed), t = turnOf(w), heal99 = (): void => w.blades.forEach((b) => b.health.heal(99));
    const waiting = () => w.blades.find((b) => action(b) === 'none' && t.waited(b.id, w.sim.time) > 0.3 && distXZ(b.pos, w.player.pos) < 3);
    if (!until(w, () => (heal99(), waiting() !== undefined), 20)) return null;
    const a = waiting()!, t0 = w.sim.time, end = 6 * COMBAT.throwCooldown + TACTICS.starHold;
    const begun = (mine: boolean): number => w.events('enemyTelegraph', (p) => (p.enemyId === a.id) === mine).filter((e) => e.time > t0).length;
    let asked = t0, unasked = 0, was = t.waited(a.id, t0), lost = 0;
    const real = t.ask.bind(t);
    t.ask = (id, now, owed, warning) => {
      if (id === a.id) asked = now;
      return real(id, now, owed, warning);
    };
    for (let s = 0; s < Math.round(end / FIXED_DT); s++) {
      if (stars && s % 18 === 0 && s <= 6 * 18) star(w, a);
      step(w);
      heal99();
      const now = t.waited(a.id, w.sim.time);
      if (now < was - 1e-6 && t.current() !== a.id) lost++;
      if (now > 0) unasked = Math.max(unasked, w.sim.time - asked);
      was = now;
    }
    const others = begun(false), mine = begun(true);
    // (and then, with nobody throwing: how long until he attacks)
    const from = w.sim.time, attacks = until(w, () => (heal99(), begun(true) > mine), 12) ? w.sim.time - from : Infinity;
    t.ask = real;
    return { lost, was, unasked, others, mine, attacks };
  };
  const SEEDS = Array.from({ length: 16 }, (_, k) => k);
  // GUARDS: keep while he holds back (without it, or only where he would ask, his place is gone before the volley ends), and that it does not ask there (a red who asked would
  // be the next, and hold the other two up); and that the hold has an end
  it('a hand of seven at one of three who waits his turn: he keeps his place, the other two attack as often as with nobody throwing, and then he does', T, () => {
    const pairs = SEEDS.map((k) => [handOfSeven(k, true), ruleOff(() => handOfSeven(k, false))] as const).filter(([on, off]) => on !== null && off !== null);
    const on = pairs.map(([r]) => r!), off = pairs.map(([, r]) => r!), sum = (l: number[]): number => l.reduce((x, y) => x + y, 0);
    say(`a hand of seven in the queue, ${on.length} times: places lost ${on.map((r) => r.lost).join(' ')} (nobody throwing ${off.map((r) => r.lost).join(' ')}); the longest without asking ${Math.max(...on.map((r) => r.unasked)).toFixed(2)} s; the other two began ${on.map((r) => r.others).join(' ')} = ${sum(on.map((r) => r.others))}, nobody throwing ${off.map((r) => r.others).join(' ')} = ${sum(off.map((r) => r.others))}; he attacks ${on.map((r) => r.attacks.toFixed(1)).join(' ')} s later`);
    expect(on.length).toBeGreaterThanOrEqual(6);
    expect(sum(on.map((r) => r.lost)), 'places lost').toBe(0);
    expect(on.every((r) => r.mine === 0), 'he begins nothing in the volley').toBe(true);
    expect(sum(on.map((r) => r.others)), 'the other two').toBeGreaterThanOrEqual(sum(off.map((r) => r.others)));
    expect(Math.max(...on.map((r) => r.unasked)), 'the longest a place is kept without asking').toBeLessThanOrEqual(3);
    expect(Math.max(...on.map((r) => r.attacks)), 'and then he attacks').toBeLessThan(12);
  });

  // GUARDS: SharedTurn.keep: that it keeps his place, and that a place kept by one who cannot ask stops nobody (the Lead, 4332027a)
  it('a star every 0.6 s for 60 s: he never loses his place to one, the others attack as often as without, and when the stars stop he attacks', T, () => {
    const play = (seed: number, stars: boolean) => {
      const w = three(seed), a = w.blades[0], t = turnOf(w);
      let lost = 0, was = 0;
      for (let s = 0; s < 60 / FIXED_DT; s++) {
        if (stars && s % 36 === 0) star(w, a);
        const reeling = evades(a) || action(a) === 'hurt';
        step(w);
        const now = t.waited(a.id, w.sim.time);
        if (reeling && was > 0.05 && now === 0 && t.current() !== a.id) lost++;
        was = now;
        for (const b of w.blades) b.health.heal(99);
      }
      const others = w.events('enemyTelegraph', (p) => p.enemyId !== a.id).length, his = w.events('enemyTelegraph', (p) => p.enemyId === a.id).length;
      const again = until(w, () => (w.blades.forEach((b) => b.health.heal(99)), w.events('enemyTelegraph', (p) => p.enemyId === a.id).length > his), 12);
      return { lost, others, again };
    };
    const seeds = [0, 1, 2, 3, 4, 5], on = seeds.map((s) => play(s, true)), off = ruleOff(() => seeds.map((s) => play(s, false)));
    const sum = (l: typeof on): number => l.reduce((n, r) => n + r.others, 0);
    say(`a star every 0.6 s: places lost ${on.map((r) => r.lost).join(' ')}; the other two's attacks in 60 s ${on.map((r) => r.others).join(' ')}, without stars ${off.map((r) => r.others).join(' ')}`);
    expect(on.map((r) => r.lost)).toEqual(seeds.map(() => 0));
    expect(on.every((r) => r.again), 'he attacks again').toBe(true);
    expect(sum(on)).toBeGreaterThanOrEqual(0.95 * sum(off));
  });

  // GUARDS: that the shared hook does nothing without a star. (Both runs use this ninja.ts: that it moves no red who is not thrown at is shown by the 330
  // ordinary fights, compared with main line by line.)
  it('nobody throws: three reds over 20 s, cuts among them, step for step the same with the rule on and off', T, () => {
    const fight = () => {
      const w = arena([0, 1, 2].map((i) => bladeSpawn(6700 + i, at((i - 1) * 3, 0, 9), PI)), at(0, 0, 0)), steps: string[] = [];
      pass(w, 0.1);
      w.alertAll();
      for (let s = 0; s < 20 / FIXED_DT; s++) {
        const a = [...w.blades].sort((p, q) => distXZ(p.pos, w.player.pos) - distXZ(q.pos, w.player.pos))[0], d = distXZ(a.pos, w.player.pos);
        step(w, look(w, a, s % 360 < 200 && d > 1.8 ? ['forward'] : [], d < 2.4 && s % 24 === 0 ? ['attack'] : []));
        for (const b of w.blades) b.health.heal(99);
        steps.push(JSON.stringify([w.player.pos, ...w.blades.map((b) => [b.view(), b.debug()])]));
      }
      return { steps, stars: thrown(w), cuts: w.events('hit', (p) => p.attackerId === w.player.id).length, log: JSON.stringify(w.log.map((e) => [e.type, e.time])) };
    };
    const on = fight(), off = ruleOff(fight), differs = on.steps.findIndex((s, i) => s !== off.steps[i]);
    say(`nobody throws: ${on.steps.length} steps, ${on.cuts} cuts, first step that differs ${differs} (-1: none)`);
    expect(on.stars).toBe(0);
    expect(on.cuts).toBeGreaterThan(0);
    expect(differs).toBe(-1);
    expect(on.log).toBe(off.log);
  });

  // GUARDS: starBusy during a warning and payStar's 'none' test. (Reads the runs above: run the whole file.)
  it('no trick: over all the runs above no warning is cancelled, delayed or shortened by an evasion', () => {
    say(`all runs: ${JSON.stringify(TALLY)}`);
    expect(TALLY.evasions).toBeGreaterThan(0);
    expect(TALLY.warnings).toBeGreaterThan(0);
    expect([TALLY.cancelled, TALLY.moved, TALLY.together]).toEqual([0, 0, 0]);
  });
});

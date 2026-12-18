// Ronin R4 (Sol confirmation of 3cf8eea): no body, no hit — from the first fade frame (projectiles in flight, burn ticks);
// the last physical frame before a vanish still follows the poised / exposed rules; phantom portals ignore his absent
// body; the debug command is refused in limbo; the dormant opener from an unreachable thrower arms the guard at once;
// one `deflect` per cut shuriken.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { bodyFree } from '../phantom/appear';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { FIRE, RONIN } from '../shared/tuning';
import { RONIN_AI, type HollowRonin } from './ronin';
import { at, engage, graveyard, RONIN_ID, roninSpawns, setup, solid, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
const hit = (w: World, r: HollowRonin, spec: { kind?: string; damage: number; poise?: number } = { damage: 10 }) =>
  deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: (spec.kind ?? 'swipe') as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, knockback: 0 }));
const until = (w: World, pred: () => boolean, max = 6) => {
  for (let i = 0; i < steps(max) && !pred(); i++) w.step();
  return pred();
};
function engaged(playerAt = at(0, 0, -4)) {
  const w = setup(roninSpawns(0), playerAt, graveyard(), 0);
  w.run(0.3);
  engage(w);
  return w;
}

describe('B: no body, no hit', () => {
  it('every direct hit kind on every fade frame of a step-strike vanish: none applied, no damage, no poise; the view says invulnerable', () => {
    const kinds = ['swipe', 'spin', 'shuriken', 'drop', 'rush', 'fire', 'sprintSlash', 'legSweep', 'assassination', 'hazard'];
    for (const kind of kinds) {
      const w = engaged();
      const r = w.ronin;
      until(w, () => r.debug().state === 'idle', 3);
      expect(r.debugStartAttack('step', w.ctx())).toBe(true);
      const hp = r.hp();
      const poise = r.poise;
      for (let f = 0; f < steps(RONIN.evade.time) - 1; f++) {
        expect(r.noBodyContact, `${kind} frame ${f}`).toBe(true);
        expect(r.view().invulnerable).toBe(true);
        expect(hit(w, r, { kind, damage: 8, poise: 8 }).applied, `${kind} frame ${f}`).toBe(false);
        w.step();
      }
      expect(r.hp()).toBe(hp);
      expect(r.poise).toBe(poise);
    }
  });
  it('a burning-ground tick due during the fade is not applied', () => {
    const w = engaged();
    const r = w.ronin;
    until(w, () => r.debug().state === 'idle', 3);
    // the game advances the fire field every step (shared/fire.ts: "every fire user calls it"); so does this test. The
    // patch is lit under him FIRE.graceFirst − 0.1 s before the step starts, so his first tick falls due mid-fade
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: 1, faction: 'player', pos: { ...r.pos }, radius: 1.5, duration: 5, hitKind: 'fire', tick: { damage: 5, interval: 0.05 } });
    const hp = r.hp();
    for (let i = 0; i < Math.round((FIRE.graceFirst - 0.1) * 60); i++) {
      fire.update(w.ctx());
      w.step();
    }
    expect(r.hp()).toBe(hp); // (still inside the grace)
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    for (let i = 0; i < Math.round((RONIN.evade.time - 0.05) * 60); i++) {
      fire.update(w.ctx());
      w.step();
    }
    expect(r.hp()).toBe(hp);
    // control: the same patch under him while he stands physical — the ticks really are delivered
    const c = engaged();
    const rc = c.ronin;
    until(c, () => rc.debug().state === 'idle', 3);
    const hp0 = rc.hp();
    fireField(c.sim.physics).ignite(c.ctx(), { ownerId: 1, faction: 'player', pos: { ...rc.pos }, radius: 1.5, duration: 5, hitKind: 'fire', tick: { damage: 5, interval: 0.05 } });
    let ticks = 0;
    const cf = fireField(c.sim.physics);
    for (let i = 0; i < 60; i++) {
      const before = rc.hp();
      cf.update(c.ctx());
      c.step();
      if (rc.hp() < before) ticks++;
    }
    console.log(`[r4] control: ${ticks} tick(s) delivered in 1 s; hp ${hp0} → ${rc.hp()}`);
    expect(ticks).toBeGreaterThan(0);
    expect(rc.hp()).toBeLessThan(hp0);
  });
  it('the LAST physical frame before a vanish still follows the poised rule (the hit is evaded, not swallowed)', () => {
    const w = engaged();
    const r = w.ronin;
    until(w, () => r.debug().state === 'idle' && r.debug().exposedT <= 0, 3);
    // hit him while he is physical and poised: the poised rule → an evade (EVADED with a teleport), not a silent no-hit
    const n0 = w.log.length;
    const res = hit(w, r, { damage: 10 }) as { applied: boolean; evaded?: boolean };
    expect(res.evaded).toBe(true);
    expect(w.log.slice(n0).some((e) => e.type === 'teleport' && e.p.actorId === RONIN_ID && e.p.phase === 'vanish')).toBe(true);
  });
});

describe('S1 / S2 / S3 / nit', () => {
  it('S1: a phantom portal candidate on the spot where the Ronin stood is free once he has vanished', () => {
    const w = engaged();
    const r = w.ronin;
    until(w, () => r.debug().state === 'idle', 3);
    const spot = { ...r.pos };
    expect(bodyFree(w.ctx(), spot, [])).toBe(false); // his body is there
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    w.step();
    expect(r.noBodyContact).toBe(true);
    expect(bodyFree(w.ctx(), spot, [])).toBe(true); // not any more
  });
  it('S2: in disengaged limbo the debug attack is refused and changes nothing (no body, no state change)', () => {
    const w = engaged(at(0, 0, -2));
    const r = w.ronin;
    w.run(0.3);
    hit(w, r);
    const fire = fireField(w.sim.physics);
    for (const c of [r.debug().evadeTo!, at(0, 0, 2), at(0, 0, -2)]) fire.ignite(w.ctx(), { ownerId: 1, faction: 'player', pos: c, radius: 9, duration: 60, hitKind: 'fire' });
    w.run(RONIN.evade.time + RONIN_AI.unseenLimit + 0.2);
    expect(r.debug().state).toBe('limbo');
    expect(r.debugStartAttack('step', w.ctx())).toBe(false);
    expect(r.debug().state).toBe('limbo');
    expect(r.view().presence ?? 1).toBe(0);
    expect(r.noBodyContact).toBe(true);
  });
  it('S3: the dormant opener from the narrow 3.1 m perch lands (the AMBUSH); every later throw — the next six — is cut at once, before any debounce', () => {
    const level = graveyard();
    level.solids.push(solid(box3(-0.6, 0, -6.6, 0.6, 3.1, -5.4), 'stone', 'perch'));
    const w = setup(roninSpawns(0, at(0, 0, 2), 0), at(0, 3.1, -6), level, 0);
    w.run(0.2);
    expect(w.ronin.debug().state).toBe('dormant');
    const tOpen = w.sim.time;
    const first = hit(w, w.ronin, { kind: 'shuriken', damage: 8 });
    expect(first.applied).toBe(true);
    let dealt = 0;
    for (let k = 0; k < 6; k++) {
      w.run(0.25); // inside what used to be the 1.5 s debounce
      dealt += hit(w, w.ronin, { kind: 'shuriken', damage: 8 }).damage;
    }
    expect(dealt).toBe(0);
    expect(w.ronin.debug().unreachable).toBe(true);
    // the guard armed at once, but the RESET clock is not preloaded: the encounter resets unreachableReset after the
    // opener (not unreachableReset − unreachableAfter)
    w.run(RONIN_AI.unreachableReset + 1.5);
    const reset = w.log.find((e) => e.type === 'bossDisengaged');
    expect(reset).toBeDefined();
    expect(reset!.time - tOpen).toBeGreaterThanOrEqual(RONIN_AI.unreachableReset - 0.2);
  });
  it('nit: a cut shuriken emits exactly one deflect', () => {
    const level = graveyard();
    level.solids.push(solid(box3(-0.6, 0, -6.6, 0.6, 3.1, -5.4), 'stone', 'perch'));
    const w = setup(roninSpawns(0), at(0, 3.1, -6), level, 0);
    w.run(0.3);
    engage(w);
    w.run(RONIN_AI.unreachableAfter + 0.5);
    const n0 = w.log.length;
    expect(hit(w, w.ronin, { kind: 'shuriken', damage: 6 }).applied).toBe(false);
    expect(w.log.slice(n0).filter((e) => e.type === 'deflect').length).toBe(1);
  });
});

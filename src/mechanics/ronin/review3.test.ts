// Ronin R3 (Sol review of 0a434ed): bodyless waiting never re-engages before a safe body; a vanished body moves nobody
// (shared `noBodyContact`); reachability from geometry only; the dormant ambush exception documented.
import { describe, expect, it } from 'vitest';
import type { HitInfo, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { RONIN } from '../shared/tuning';
import { H, R, RONIN_AI, RONIN_HP, type HollowRonin } from './ronin';
import { at, engage, graveyard, GROUP, RONIN_ID, roninSpawns, setup, setupReal, solid, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
const hit = (w: World, r: HollowRonin, spec: { kind?: string; damage: number; poise?: number } = { damage: 10 }) =>
  deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: (spec.kind ?? 'swipe') as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, knockback: 0 }));
const inGeometry = (w: World, r: HollowRonin) => !w.sim.physics.isFree(bodyBox({ pos: { x: r.pos.x, y: r.pos.y + 0.05, z: r.pos.z }, radius: R - 0.02, height: H - 0.1 }));
const until = (w: World, pred: () => boolean, max = 6) => {
  for (let i = 0; i < steps(max) && !pred(); i++) w.step();
  return pred();
};
let dynId = 9980;
const block = (b: ReturnType<typeof box3>): Solid => ({ id: dynId++, box: b, material: 'wood', tag: 'test-dyn' });

describe('B1: waiting for a safe body is a disengaged, bodyless state', () => {
  it('the whole return search covered by fire: limbo, ONE bossDisengaged by 1 s, no re-engage, no body; the player\'s death changes nothing; one re-engage after the fire is out and he sees the player', () => {
    const w = setup(roninSpawns(0), at(0, 0, -2), graveyard(), 0);
    w.run(0.3);
    engage(w);
    const r = w.ronin;
    w.run(0.3);
    expect((hit(w, r) as { evaded?: boolean }).evaded).toBe(true);
    const fire = fireField(w.sim.physics);
    const ids = [r.debug().evadeTo!, at(0, 0, 2), at(0, 0, -2)].map((c) => fire.ignite(w.ctx(), { ownerId: 1, faction: 'player', pos: c, radius: 9, duration: 120, hitKind: 'fire' }));
    const engagedBefore = w.events('bossEngaged').length;
    let collidedFrames = 0;
    let presentFrames = 0;
    const realMove = w.sim.physics.moveAndCollide.bind(w.sim.physics);
    (w.sim.physics as unknown as { moveAndCollide: (b: Body, dt: number, o: unknown) => unknown }).moveAndCollide = (b: Body, dt: number, o: unknown) => {
      if (b.pos === r.pos && r.debug().state === 'limbo') collidedFrames++;
      return realMove(b, dt, o as never);
    };
    w.run(RONIN.evade.time + RONIN_AI.unseenLimit + 0.1);
    expect(r.debug().state).toBe('limbo');
    expect(w.events('bossDisengaged').length).toBe(1);
    // the player in plain sight, then dead, then alive: still bodyless, still disengaged, no events
    w.run(2, undefined, () => {
      if ((r.view().presence ?? 1) > 0) presentFrames++;
    });
    (w.player as unknown as { health: { hp: number } }).health.hp = 0;
    w.run(1, undefined, () => {
      if ((r.view().presence ?? 1) > 0) presentFrames++;
    });
    (w.player as unknown as { health: { reset(): void } }).health.reset();
    w.run(1);
    expect(r.debug().state).toBe('limbo');
    expect(r.noBodyContact).toBe(true);
    expect(presentFrames).toBe(0);
    expect(collidedFrames).toBe(0);
    expect(w.events('bossEngaged').length).toBe(engagedBefore);
    expect(w.events('bossDisengaged').length).toBe(1);
    // the fire goes out: he takes a body at a validated point, then sees the player → exactly one re-engage
    for (const id of ids) if (id !== null) fire.quench(w.ctx(), id);
    w.run(4);
    expect(r.debug().state).not.toBe('limbo');
    expect(inGeometry(w, r)).toBe(false);
    expect(w.events('bossEngaged').length).toBe(engagedBefore + 1);
  });

  it('solids over his post AND the exit; the player killed during limbo: he never turns physical inside the post blocker', () => {
    const w = setup(roninSpawns(0), at(0, 0, -2), graveyard(), 0);
    w.run(0.3);
    engage(w);
    const r = w.ronin;
    w.run(0.3);
    hit(w, r);
    const to = r.debug().evadeTo!;
    // cover everything within 6 m of the post and of the exit except the player's own spot
    const cover = (c: { x: number; z: number }) => [box3(c.x - 6, 0, c.z - 6, c.x + 6, 3, Math.min(c.z + 6, -3.2)), box3(c.x - 6, 0, Math.max(c.z - 6, -0.8), c.x + 6, 3, c.z + 6)].filter((b) => b.max.z > b.min.z);
    w.sim.physics.setDynamicSolids([...cover(at(0, 0, 2)), ...cover(to)].map(block));
    w.run(RONIN.evade.time + 0.3);
    (w.player as unknown as { health: { hp: number } }).health.hp = 0;
    let bad = 0;
    w.run(3, undefined, () => {
      if (!r.noBodyContact && (r.view().presence ?? 1) >= 0.5 && inGeometry(w, r)) bad++;
    });
    expect(bad).toBe(0);
    // wherever he took a body (an uncovered strip by the player's old spot), it is free; else he is still bodyless
    expect(r.noBodyContact || !inGeometry(w, r)).toBe(true);
  });
});

describe('B2: a vanished body moves nobody (shared noBodyContact)', () => {
  it('the real player 0.05 m from a feint\'s vanish point, no input, during the first half of the tell: not pushed', () => {
    const w = setupReal(roninSpawns(0), at(0, 0, -3), graveyard(), 0);
    w.run(0.3);
    engage(w);
    const r = w.ronin;
    r.debugSetPhase(w.ctx(), 2);
    until(w, () => r.debug().state === 'idle', 3);
    expect(r.debugStartAttack('feint', w.ctx())).toBe(true);
    const from = { ...r.pos };
    until(w, () => r.debug().state === 'stepTell', 1);
    expect(r.noBodyContact).toBe(true);
    Object.assign(w.player.pos, { x: from.x + 0.05, y: from.y, z: from.z });
    const before = { ...w.player.pos };
    w.step(emptyInput());
    expect(distXZ(w.player.pos, before)).toBeLessThan(0.01);
  });
  it('a vanished phantom (presence 0) moves nobody either', () => {
    const w = setupReal(roninSpawns(1), at(0, 0, -3), graveyard(), 0);
    w.run(0.3);
    const ph = w.phantoms[0];
    ph.notice(w.ctx(), { ...w.player.pos }, 'group');
    expect(until(w, () => (ph.view().presence ?? 1) === 0, 12)).toBe(true);
    expect((ph as unknown as { noBodyContact: boolean }).noBodyContact).toBe(true);
    Object.assign(w.player.pos, { x: ph.pos.x + 0.05, y: ph.pos.y, z: ph.pos.z });
    const before = { ...w.player.pos };
    w.step(emptyInput());
    expect(distXZ(w.player.pos, before)).toBeLessThan(0.01);
  });
});

describe('S1 / S2', () => {
  it('S1: a same-height player inside a 1.3 m stone enclosure is UNREACHABLE (projectiles cut, reset at 20 s); a reservation does not make a reachable perch unreachable', () => {
    const level = graveyard();
    const c = at(0, 0, -6);
    for (const b of [box3(-0.95, 0, -7.15, 0.95, 2.6, -6.65), box3(-0.95, 0, -5.35, 0.95, 2.6, -4.85), box3(-0.95, 0, -6.65, -0.65, 2.6, -5.35), box3(0.65, 0, -6.65, 0.95, 2.6, -5.35)]) level.solids.push(solid(b));
    const w = setup(roninSpawns(0), c, level, 0);
    w.run(0.3);
    engage(w);
    w.run(RONIN_AI.unreachableAfter + 0.5);
    expect(w.ronin.debug().unreachable).toBe(true);
    expect(hit(w, w.ronin, { kind: 'shuriken', damage: 6 }).applied).toBe(false);
    w.run(RONIN_AI.unreachableReset);
    expect(w.events('bossDisengaged').length).toBeGreaterThanOrEqual(1);
    // a 2 × 2 m perch (a portal fits on it) with the squad's slot taken every frame: still reachable
    const level2 = graveyard();
    level2.solids.push(solid(box3(-1, 0, -7, 1, 3.1, -5), 'stone', 'perch'));
    const w2 = setup(roninSpawns(1), at(-0.55, 3.1, -6), level2, 0);
    w2.run(0.3);
    engage(w2);
    const sq = squadFor(w2.sim.physics, GROUP);
    let flagged = 0;
    w2.run(4, undefined, () => {
      sq.reserveSlash(w2.phantoms[0].id, w2.sim.time + RONIN.evade.time + RONIN.stepStrike.tell);
      if (w2.ronin.debug().unreachable) flagged++;
    });
    expect(flagged).toBe(0);
  });
  it('S2: the opening shuriken on a DORMANT Ronin is the AMBUSH (the documented exception, it lands and engages him); from the unreachable perch every later one is cut', () => {
    const level = graveyard();
    level.solids.push(solid(box3(-0.6, 0, -6.6, 0.6, 3.1, -5.4), 'stone', 'perch'));
    const w = setup(roninSpawns(0, at(0, 0, 2), 0), at(0, 3.1, -6), level, 0); // he faces +Z: the player is behind him
    w.run(0.2);
    expect(w.ronin.debug().state).toBe('dormant');
    const first = hit(w, w.ronin, { kind: 'shuriken', damage: 6 });
    expect(first.applied).toBe(true);
    expect(w.events('bossEngaged').length).toBe(1);
    w.run(RONIN_AI.unreachableAfter + 0.5);
    let dealt = 0;
    for (let k = 0; k < 6; k++) {
      dealt += hit(w, w.ronin, { kind: 'shuriken', damage: 6 }).damage;
      w.run(0.5);
    }
    expect(dealt).toBe(0);
    expect(w.ronin.hp()).toBe(RONIN_HP - first.damage);
    void RONIN_ID;
  });
});

// Ronin R1 (Sol review of 697dff5): teleports that go bad mid-flight, the one reset, bounded lock priority with a
// grounded fallback, the dash's contact spacing, the feint's tells, an atomic evade, a phased player, and direct
// assertions on reservations / lock ownership.
import { describe, expect, it } from 'vitest';
import type { HitInfo, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { squadFor } from '../enemies';
import { teleportLockRecord } from '../phantom';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { PHANTOM, RONIN } from '../shared/tuning';
import { H, R, RONIN_AI, RONIN_HP, type HollowRonin } from './ronin';
import { at, engage, graveyard, GROUP, RONIN_ID, roninSpawns, setup, solid, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
const hit = (w: World, r: HollowRonin, spec: { kind?: string; damage: number; poise?: number; heavy?: boolean } = { damage: 10 }) =>
  deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: (spec.kind ?? 'swipe') as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, heavy: spec.heavy ?? false, knockback: 0 }));
const inGeometry = (w: World, r: HollowRonin) => !w.sim.physics.isFree(bodyBox({ pos: { x: r.pos.x, y: r.pos.y + 0.05, z: r.pos.z }, radius: R - 0.02, height: H - 0.1 }));
const until = (w: World, pred: () => boolean, max = 6) => {
  for (let i = 0; i < steps(max) && !pred(); i++) w.step();
  return pred();
};
function engaged(phantoms = 0, playerAt = at(0, 0, -2)) {
  const w = setup(roninSpawns(phantoms), playerAt, graveyard(), 0);
  w.run(0.05);
  engage(w);
  return w;
}
const killPlayer = (w: World) => deliverHit(w.ctx(), w.player, makeHit(w.ronin, w.player, { kind: 'hazard', damage: 99, knockback: 0 }));
const slashAt = (w: World) => (squadFor(w.sim.physics, GROUP) as unknown as { slashAt: Map<number, number> }).slashAt;
let dynId = 9900;
const block = (b: ReturnType<typeof box3>): Solid => ({ id: dynId++, box: b, material: 'wood', tag: 'test-dyn' });

describe('B1: a teleport whose destination goes bad mid-flight never materialises in it', () => {
  it('a solid closes over the evade destination during the vanish: cancelled, he arrives somewhere valid, never in geometry', () => {
    const w = engaged();
    const r = w.ronin;
    w.run(0.3);
    expect((hit(w, r) as { evaded?: boolean }).evaded).toBe(true);
    const to = r.debug().evadeTo!;
    w.sim.physics.setDynamicSolids([block(box3(to.x - 1, 0, to.z - 1, to.x + 1, 3, to.z + 1))]);
    let bad = 0;
    until(w, () => r.debug().state !== 'evade', 2);
    for (let i = 0; i < steps(1); i++) {
      w.step();
      if (inGeometry(w, r)) bad++;
    }
    expect(bad).toBe(0);
    expect(w.events('teleportCancelled', (p) => p.actorId === RONIN_ID && p.reason === 'blocked').length).toBeGreaterThanOrEqual(1);
    expect(distXZ(r.pos, to)).toBeGreaterThan(1.0);
  });

  it('fire lit on the evade destination mid-vanish: he does not arrive burning', () => {
    const w = engaged();
    const r = w.ronin;
    w.run(0.3);
    hit(w, r);
    const to = r.debug().evadeTo!;
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 1, faction: 'player', pos: { ...to }, radius: 1.5, duration: 10, hitKind: 'fire' });
    until(w, () => r.debug().state !== 'evade', 2);
    expect(fireField(w.sim.physics).burns(w.ctx(), r.pos, 'enemy')).toBe(false);
    expect(w.events('teleportCancelled', (p) => p.actorId === RONIN_ID).length).toBeGreaterThanOrEqual(1);
  });

  it('a step-strike portal blocked before it turns physical: aborted (cancelled, back where he can stand, no strike)', () => {
    const w = engaged();
    const r = w.ronin;
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    until(w, () => r.debug().state === 'stepTell');
    const portal = r.debug().portal!;
    w.sim.physics.setDynamicSolids([block(box3(portal.x - 0.6, 0, portal.z - 0.6, portal.x + 0.6, 3, portal.z + 0.6))]);
    w.run(RONIN.stepStrike.tell + 0.2);
    expect(w.events('teleportCancelled', (p) => p.actorId === RONIN_ID && p.reason === 'blocked').length).toBe(1);
    expect(w.events('hit', (p) => p.attackerId === RONIN_ID).length).toBe(0);
    expect(inGeometry(w, r)).toBe(false);
  });
});

describe('B2: the one reset', () => {
  it('leashed in phase 2 at 180 HP → the next engagement starts at full HP, phase 1; exactly one bossDisengaged', () => {
    const w = engaged();
    const r = w.ronin;
    r.debugSetPhase(w.ctx(), 2);
    expect(r.bossInfo().phase).toBe(2);
    Object.assign(w.player.pos, { x: -19, y: 0, z: -19 });
    w.run(RONIN_AI.leashTime + 1);
    expect(w.events('bossDisengaged').length).toBe(1);
    Object.assign(w.player.pos, { x: 0, y: 0, z: -3 });
    w.run(1.5);
    expect(w.events('bossEngaged').length).toBe(2);
    expect(r.hp()).toBe(RONIN_HP);
    expect(r.bossInfo().phase).toBe(1);
  });
  it('the player killed just as the feint portals open: every portal closed, one bossDisengaged, presence 1', () => {
    const w = engaged();
    const r = w.ronin;
    r.debugSetPhase(w.ctx(), 2);
    expect(r.debugStartAttack('feint', w.ctx())).toBe(true);
    until(w, () => r.debug().state === 'stepTell');
    killPlayer(w);
    w.step();
    expect(w.events('bossDisengaged').length).toBe(1);
    const closed = w.events('teleportCancelled', (p) => p.actorId === RONIN_ID).map((e) => (e.p as { portalId?: number }).portalId);
    expect(closed.sort()).toEqual([0, 1, 2]);
    expect(r.view().presence ?? 1).toBe(1);
  });
  it('staggered or killed inside a portal (no evade point in a narrow pocket): its portal is closed, presence normal', () => {
    for (const lethal of [false, true]) {
      const level = graveyard();
      level.bounds = box3(-2.6, -10, -2.5, 2.6, 30, 2.5); // nothing 4.5 m from any portal fits
      const w = setup(roninSpawns(0, at(0, 0, 2)), at(0, 0, 0.3), level, 0);
      w.run(0.05);
      engage(w);
      const r = w.ronin;
      // (strings: a lethal blow needs his second half — in his first a hit stops at half, the beat cannot be skipped)
      if (lethal) r.debugSetPhase(w.ctx(), 3);
      expect(r.debugStartAttack('step', w.ctx())).toBe(true);
      until(w, () => r.debug().state === 'stepTell' && (r.view().presence ?? 1) >= 0.5);
      const res = hit(w, r, { damage: lethal ? 999 : 1, poise: 999, heavy: true });
      expect(res.applied).toBe(true);
      expect(w.events('teleportCancelled', (p) => p.actorId === RONIN_ID).length).toBeGreaterThanOrEqual(1);
      expect(r.view().presence ?? 1).toBe(1);
      if (lethal) expect(w.events('bossDefeated').length).toBe(1);
      else expect(r.debug().state).toBe('stagger');
    }
  });
});

describe('B3: no portal reaches a perched player → no priority held; his phantoms fight; he holds the arena centre', () => {
  it('the player on a 3.1 m perch in an open court — HOLD: the Ronin never holds priority > 0.5 s and holds the centre (R2: never under the perch); no phantom strike reaches 3.1 m, so they phase out (no free kills) — RETURN: he steps down and the phantoms FIGHT him (they come back and land cuts)', () => {
    const level = graveyard();
    level.solids.push(solid(box3(-0.6, 0, -6.6, 0.6, 3.1, -5.4), 'stone', 'perch'));
    const w = setup(roninSpawns(3), at(0, 3.1, -6), level, 0);
    w.run(0.05);
    engage(w);
    for (const p of w.phantoms) p.notice(w.ctx(), { ...w.player.pos }, 'group');
    const sq = squadFor(w.sim.physics, GROUP);
    let held = 0;
    let longest = 0;
    w.run(12, undefined, () => {
      held = teleportLockRecord(sq).priority === RONIN_ID ? held + 1 : 0;
      longest = Math.max(longest, held);
    });
    const outs = () => (w.phantoms as unknown as { perchOuts: number }[]).reduce((n, p) => n + p.perchOuts, 0);
    const holdSwipes = w.events('swipe', (p) => (p.ownerId as number) !== RONIN_ID).length;
    const holdOuts = outs();
    console.log(`[ronin] perch 3.1 m HOLD: longest priority ${(longest / 60).toFixed(2)} s, phantom swipes ${holdSwipes}, phantom phase-outs ${holdOuts}, Ronin ${distXZ(w.ronin.pos, at(0, 0, 2)).toFixed(1)} m from the arena centre`);
    expect(longest).toBeLessThanOrEqual(steps(RONIN_AI.priorityMax) + 1);
    expect(holdOuts).toBeGreaterThan(0);
    expect(distXZ(w.ronin.pos, at(0, 0, 2))).toBeLessThan(1.5); // his arena centre (his post), not under the perch
    // RETURN: he steps down into the open court; the held phantoms come back by their ordinary marked arrival and fight
    Object.assign(w.player.pos, at(0, 0, -9));
    // (the reviewer's gap) every return is the ORDINARY marked arrival: its portal mark lasts appearTell and stands at least
    // appearDistMin from him when it opens
    const marks: { d: number; dur: number }[] = [];
    (w as unknown as { sim: { events: { on: (n: string, f: (e: { actorId: number; phase: string; to: { x: number; y: number; z: number }; duration: number }) => void) => void } } }).sim.events.on('teleport', (e) => {
      if (e.phase === 'appear' && e.actorId !== RONIN_ID) marks.push({ d: distXZ(e.to, w.player.pos), dur: e.duration });
    });
    const swipes0 = w.events('swipe', (p) => (p.ownerId as number) !== RONIN_ID).length;
    const hits0 = w.events('hit', (p) => (p.attackerId as number) !== RONIN_ID && (p.targetId as number) === w.player.id && (p.damage as number) > 0).length;
    w.run(8);
    const swipes = w.events('swipe', (p) => (p.ownerId as number) !== RONIN_ID).length - swipes0;
    const hits = w.events('hit', (p) => (p.attackerId as number) !== RONIN_ID && (p.targetId as number) === w.player.id && (p.damage as number) > 0).length - hits0;
    const stillHeld = (w.phantoms as unknown as { perchWait: boolean; dead: boolean }[]).filter((p) => !p.dead && p.perchWait).length;
    console.log(`[ronin] perch 3.1 m RETURN (8 s on the floor): portal marks ${marks.length} (${marks.map((m) => `${m.d.toFixed(2)} m / ${m.dur.toFixed(2)} s`).join(', ')}), phantom swipes ${swipes}, phantom hits on him ${hits}, still held ${stillHeld}`);
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) {
      expect(m.dur).toBeCloseTo(PHANTOM.appearTell, 6);
      expect(m.d).toBeGreaterThanOrEqual(PHANTOM.appearDistMin - 0.01);
    }
    expect(swipes).toBeGreaterThan(0);
    expect(hits).toBeGreaterThan(0);
    expect(stillHeld).toBe(0);
  });
});

describe('B4: the iai dash keeps its contact 0.25 s clear of every other landing (pre-mercy)', () => {
  it('a dash from 10 m reserves its predicted contact; a phantom leap that would land 0.217 s after it is refused; a forced conflict withholds the blade', () => {
    const w = setup(roninSpawns(1), at(0, 0, -8), graveyard(), 0);
    w.run(0.05);
    engage(w);
    const ph = w.phantoms[0];
    const sq = squadFor(w.sim.physics, GROUP);
    // every contact attempt on the player, before mercy
    const contacts: { t: number; by: number }[] = [];
    const real = w.player.receiveHit.bind(w.player);
    (w.player as unknown as { receiveHit: (h: HitInfo, c: unknown) => unknown }).receiveHit = (h: HitInfo, c: unknown) => {
      contacts.push({ t: w.sim.time, by: h.attackerId });
      return real(h, c as never);
    };
    expect(w.ronin.debugStartAttack('dash', w.ctx())).toBe(true);
    const contactAt = slashAt(w).get(RONIN_ID)!;
    w.run(9 * FIXED_DT);
    expect(sq.canSlash(ph.id, contactAt + 0.217)).toBe(false); // the repro's phantom leap is refused
    // force the conflict anyway (a reservation that bypassed the check): the dash withholds its blade at contact
    sq.reserveSlash(ph.id, contactAt + 0.1);
    w.run(1.2);
    const mine = contacts.filter((c) => c.by === RONIN_ID);
    for (const c of mine) expect(Math.abs(c.t - (contactAt + 0.1))).toBeGreaterThanOrEqual(0.25 - 1e-6);
  });
});

describe('B5: the feint gives nothing away', () => {
  it('the opening telegraph names the PLAYER\'s position; three portals, each with its id; a fake gone bad → a plain step-strike', () => {
    const w = engaged();
    const r = w.ronin;
    r.debugSetPhase(w.ctx(), 2);
    expect(r.debugStartAttack('feint', w.ctx())).toBe(true);
    until(w, () => r.debug().state === 'stepTell');
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === RONIN_ID && p.kind === 'leap').at(-1)!;
    expect(distXZ(tele.p.pos as never, w.player.pos)).toBeLessThan(0.05);
    expect(distXZ(tele.p.pos as never, r.debug().portal!)).toBeGreaterThan(1);
    const appears = w.events('teleport', (p) => p.actorId === RONIN_ID && p.phase === 'appear').map((e) => (e.p as { portalId?: number }).portalId);
    expect(appears).toEqual([0, 1, 2]);
    // a solid over a fake during the vanish
    const w2 = engaged();
    const r2 = w2.ronin;
    r2.debugSetPhase(w2.ctx(), 2);
    expect(r2.debugStartAttack('feint', w2.ctx())).toBe(true);
    const fake = r2.debug().fakePortals[0];
    w2.sim.physics.setDynamicSolids([block(box3(fake.x - 0.6, 0, fake.z - 0.6, fake.x + 0.6, 3, fake.z + 0.6))]);
    until(w2, () => r2.debug().state === 'stepTell');
    expect(r2.debug().attack).toBe('step');
    expect(w2.events('teleport', (p) => p.actorId === RONIN_ID && p.phase === 'appear').length).toBe(1);
  });
});

describe('S1 / S2 / S3', () => {
  it('S1: an accepted evade is atomic — a second hit in the same tick and hits on its first / last frames deal nothing; at arrival he is POISED (the rework: an evade opens nothing)', () => {
    const w = engaged();
    const r = w.ronin;
    w.run(0.3);
    expect((hit(w, r) as { evaded?: boolean }).evaded).toBe(true);
    expect(hit(w, r).applied).toBe(false); // the same tick
    for (let i = 0; i < steps(RONIN.evade.time) - 1; i++) {
      w.step();
      if (r.debug().state === 'evade') expect(hit(w, r, { damage: 10, poise: 10 }).applied).toBe(false);
    }
    expect(r.hp()).toBe(RONIN_HP);
    expect(r.poise).toBe(RONIN.poise);
    until(w, () => r.debug().state !== 'evade', 1);
    expect(r.debug().exposedT).toBe(0); // (the rework) no window at arrival
    expect(r.exposed()).toBe(false);
  });

  const phase = (w: World, on: boolean) => {
    (w.player as unknown as { stealth: () => object }).stealth = () => (on ? { sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 } : { sneaking: false, hidden: false, noiseRadius: 6 });
  };
  it('S2: phased right after an evade → exactly ONE last-known strike (an evade arrival is not an opening: nothing to vanish out of); no poise regen while lost', () => {
    const w = engaged(0, at(3, 0, -3));
    const r = w.ronin;
    w.run(0.3);
    hit(w, r);
    until(w, () => r.debug().state !== 'evade', 1);
    expect(r.exposed()).toBe(false); // (the rework) his arrival opens nothing
    r.poise = 25;
    const t0 = w.sim.time;
    phase(w, true);
    w.run(5);
    // (the rework: no window after an evade — his one last-known strike may start on the very next step, stamped at t0)
    const vanishes = w.events('teleport', (p) => p.actorId === RONIN_ID && p.phase === 'vanish').filter((e) => e.time >= t0 - 1e-9);
    expect(vanishes.length).toBe(1);
    expect(r.poise).toBe(25);
  });

  it('S3: after a step-strike the reservation is gone and the lock is released (raw record); during it he holds both', () => {
    const w = engaged();
    const r = w.ronin;
    const sq = squadFor(w.sim.physics, GROUP);
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    until(w, () => r.debug().state === 'stepTell');
    expect(teleportLockRecord(sq).holder).toBe(RONIN_ID);
    expect(slashAt(w).has(RONIN_ID)).toBe(true);
    until(w, () => r.debug().state === 'idle', 4);
    expect(teleportLockRecord(sq).holder).not.toBe(RONIN_ID);
    expect(teleportLockRecord(sq).priority).not.toBe(RONIN_ID);
    expect(slashAt(w).has(RONIN_ID)).toBe(false);
  });
});

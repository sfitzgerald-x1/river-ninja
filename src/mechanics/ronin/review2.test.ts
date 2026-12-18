// Ronin R2 (Sol re-review of c370e2c): one safe-return path (never invisible / invulnerable for long, never physical
// inside geometry or the player), an unreadable feint, an unreachable perched player cannot hurt him (and he resets),
// reservations cleared on reset, the dash's whole contact window, splash taken.
import { describe, expect, it } from 'vitest';
import type { HitInfo, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { squadFor } from '../enemies';
import { intervalAllows, intervalOf } from '../phantom';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { RONIN } from '../shared/tuning';
import { H, R, RONIN_AI, type HollowRonin } from './ronin';
import { at, engage, graveyard, GROUP, RONIN_ID, roninSpawns, setup, solid, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
const hit = (w: World, r: HollowRonin, spec: { kind?: string; damage: number; poise?: number } = { damage: 10 }) =>
  deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: (spec.kind ?? 'swipe') as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, knockback: 0 }));
/** Physical = he collides and can be hit (not mid-vanish / evade / limbo, presence ≥ 0.5). */
const physical = (r: HollowRonin) => (r.view().presence ?? 1) >= 0.5 && !['evade', 'stepVanish', 'limbo'].includes(r.debug().state);
const inGeometry = (w: World, r: HollowRonin) => !w.sim.physics.isFree(bodyBox({ pos: { x: r.pos.x, y: r.pos.y + 0.05, z: r.pos.z }, radius: R - 0.02, height: H - 0.1 }));
const until = (w: World, pred: () => boolean, max = 6) => {
  for (let i = 0; i < steps(max) && !pred(); i++) w.step();
  return pred();
};
let dynId = 9950;
const block = (b: ReturnType<typeof box3>): Solid => ({ id: dynId++, box: b, material: 'wood', tag: 'test-dyn' });
const around = (p: { x: number; z: number }, h = 0.9) => box3(p.x - h, 0, p.z - h, p.x + h, 3, p.z + h);
const invulnerable = (w: World) => {
  (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
};
function engaged(playerAt = at(0, 0, -2)) {
  const w = setup(roninSpawns(0), playerAt, graveyard(), 0);
  w.run(0.3);
  engage(w);
  return w;
}

describe('B1: one safe-return path', () => {
  it('origin (his anchor) AND destination blocked during an evade: unseen ≤ 1.0 s, then placed safely or reset at his post — never physical in geometry', () => {
    const w = engaged();
    const r = w.ronin;
    w.run(0.3);
    expect((hit(w, r) as { evaded?: boolean }).evaded).toBe(true);
    const from = { ...r.pos };
    const to = r.debug().evadeTo!;
    w.sim.physics.setDynamicSolids([block(around(from)), block(around(to))]);
    let unseen = 0;
    let longest = 0;
    let bad = 0;
    w.run(4, undefined, () => {
      unseen = (r.view().presence ?? 1) < 0.5 ? unseen + 1 : 0;
      longest = Math.max(longest, unseen);
      if (physical(r) && inGeometry(w, r)) bad++;
    });
    expect(longest).toBeLessThanOrEqual(steps(RONIN.evade.time + RONIN_AI.unseenLimit) + 2);
    expect(bad).toBe(0);
    expect(w.events('teleportCancelled', (p) => p.actorId === RONIN_ID).length).toBeGreaterThanOrEqual(1);
  });
  it('a step-strike whose portal AND origin are blocked: aborted, never physical inside geometry', () => {
    const w = engaged();
    const r = w.ronin;
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    const from = { ...r.pos };
    const portal = r.debug().portal!;
    w.sim.physics.setDynamicSolids([block(around(from)), block(around(portal, 0.7))]);
    let bad = 0;
    w.run(3, undefined, () => {
      if (physical(r) && inGeometry(w, r)) bad++;
    });
    expect(bad).toBe(0);
    expect(w.events('hit', (p) => p.attackerId === RONIN_ID).length).toBe(0);
  });
  it('a player camping the step portal: he never turns physical within his radius + the player\'s + 0.1 m', () => {
    const w = engaged();
    const r = w.ronin;
    expect(r.debugStartAttack('step', w.ctx())).toBe(true);
    const portal = r.debug().portal!;
    Object.assign(w.player.pos, { x: portal.x, y: portal.y, z: portal.z }); // stand right on it
    const pb = w.player.bounds();
    const gap = R + (pb.max.x - pb.min.x) / 2 + 0.1;
    let closest = Infinity;
    w.run(1.5, undefined, () => {
      if ((r.view().presence ?? 1) >= 0.5) closest = Math.min(closest, distXZ(r.pos, w.player.pos));
    });
    expect(closest).toBeGreaterThanOrEqual(gap - 1e-6);
  });
});

describe('B5: the feint gives nothing away until the fill', () => {
  it('40 seeded feints: the real portal\'s id, emission order and nearest-rank are spread (no value > 60 %); vanish.to is the player; his body stays at the vanish point', () => {
    const w = engaged(at(0, 0, -4));
    const r = w.ronin;
    invulnerable(w);
    r.debugSetPhase(w.ctx(), 2);
    const realIds = [0, 0, 0];
    const nearRank = [0, 0, 0];
    let feints = 0;
    let leaks = 0;
    for (let tries = 0; tries < 400 && feints < 40; tries++) {
      until(w, () => r.debug().state === 'idle', 4);
      Object.assign(w.player.pos, { x: 0, y: 0, z: -4 });
      const n0 = w.log.length;
      if (!r.debugStartAttack('feint', w.ctx()) || r.debug().attack !== 'feint') continue;
      const vanish = w.log.slice(n0).find((e) => e.type === 'teleport' && e.p.phase === 'vanish')!;
      if (distXZ(vanish.p.to as never, w.player.pos) > 1e-6) leaks++;
      const from = { ...r.pos };
      until(w, () => r.debug().state === 'stepTell', 1);
      const appears = w.log.slice(n0).filter((e) => e.type === 'teleport' && e.p.phase === 'appear');
      // before the fill: nothing points at the real exit
      for (let i = 0; i < steps(RONIN.feint.tell / 2) - 1; i++) {
        if (distXZ(r.view().pos, from) > 1e-6 || (r.view().presence ?? 1) > 0) leaks++;
        w.step();
      }
      until(w, () => r.debug().state === 'recover', 1);
      const realK = appears.findIndex((e) => distXZ(e.p.to as never, r.pos) < 0.6);
      if (realK < 0) continue;
      feints++;
      realIds[(appears[realK].p as { portalId: number }).portalId]++;
      const byDist = appears.map((e, k) => ({ k, d: distXZ(e.p.to as never, at(0, 0, -4)) })).sort((a, b) => a.d - b.d);
      nearRank[byDist.findIndex((x) => x.k === realK)]++;
    }
    console.log(`[ronin] feints ${feints}: real id ${realIds.join('/')}, nearest-rank ${nearRank.join('/')}, leaks ${leaks}`);
    expect(feints).toBe(40);
    expect(leaks).toBe(0);
    for (const c of [...realIds, ...nearRank]) expect(c).toBeLessThanOrEqual(24);
  });
});

describe('B3: an unreachable player cannot hurt him; he does not wait under the perch', () => {
  const perchLevel = (half: number) => {
    const level = graveyard();
    level.solids.push(solid(box3(-half, 0, -half - 6, half, 3.1, half - 6), 'stone', 'perch'));
    return level;
  };
  it('the perch farm (1.2 m pillar, 3.1 m): shurikens are cut out of the air — 0 damage in 60 s — and the encounter resets after 20 s unreachable', () => {
    const w = setup(roninSpawns(0), at(0, 3.1, -6), perchLevel(0.6), 0);
    w.run(0.3);
    engage(w);
    let dealt = 0;
    let i = 0;
    w.run(60, undefined, () => {
      if (i++ % 90 === 0) dealt += hit(w, w.ronin, { kind: 'shuriken', damage: 6 }).damage;
    });
    const resets = w.events('bossDisengaged');
    console.log(`[ronin] perch farm: dealt ${dealt}, resets at ${resets.map((e) => e.time.toFixed(1)).join(', ')} s`);
    expect(dealt).toBe(0);
    expect(resets.length).toBeGreaterThanOrEqual(1);
    // 20 s counted from when he first could not reach him (the 1.5 s before UNREACHABLE are part of it)
    expect(resets[0].time).toBeGreaterThanOrEqual(RONIN_AI.unreachableReset - 0.5);
    expect(resets[0].time).toBeLessThanOrEqual(RONIN_AI.unreachableReset + 2);
    expect(w.events('deflect', (p) => p.targetId === RONIN_ID).length).toBeGreaterThan(10);
  });
  it('a 2 × 2 m perch at 3.1 m: he portals ONTO it and strikes', () => {
    const w = setup(roninSpawns(0), at(-0.55, 3.1, -6), perchLevel(1.0), 0);
    w.run(0.3);
    engage(w);
    w.run(8);
    const hits = w.events('hit', (p) => p.attackerId === RONIN_ID && (p.damage as number) > 0);
    expect(hits.length).toBeGreaterThan(0);
  });
  it('a player who hops down from an unreachable perch is attacked within 2 s', () => {
    const w = setup(roninSpawns(0), at(0, 3.1, -6), perchLevel(0.6), 0);
    w.run(0.3);
    engage(w);
    w.run(3);
    expect(w.ronin.debug().state).not.toBe('stepTell');
    Object.assign(w.player.pos, { x: 2, y: 0, z: -6 });
    const t0 = w.sim.time;
    w.run(2.2);
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === RONIN_ID).filter((e) => e.time > t0);
    const vanish = w.events('teleport', (p) => p.actorId === RONIN_ID && p.phase === 'vanish').filter((e) => e.time > t0);
    expect(tele.length + vanish.length).toBeGreaterThan(0);
    expect(Math.min(...[...tele, ...vanish].map((e) => e.time)) - t0).toBeLessThanOrEqual(2);
  });
});

describe('S1 / S2 / S3 / S4', () => {
  it('S1: a reset during his step recovery leaves no slash reservation', () => {
    const w = engaged();
    const r = w.ronin;
    r.debugStartAttack('step', w.ctx());
    until(w, () => r.debug().state === 'recover', 2);
    (w.player as unknown as { health: { hp: number } }).health.hp = 0; // the player dies (past any mercy frames)
    w.step();
    expect(w.events('bossDisengaged').length).toBe(1);
    expect((squadFor(w.sim.physics, GROUP) as unknown as { slashAt: Map<number, number> }).slashAt.has(RONIN_ID)).toBe(false);
  });
  it('S2: the dash reserves its WHOLE contact window: a phantom landing inside it (± 0.25 s) is refused up front; cleared after', () => {
    const w = setup(roninSpawns(1), at(0, 0, -3), graveyard(), 0);
    w.run(0.3);
    engage(w);
    const sq = squadFor(w.sim.physics, GROUP);
    const ph = w.phantoms[0];
    expect(w.ronin.debugStartAttack('dash', w.ctx())).toBe(true);
    const win = intervalOf(sq, RONIN_ID)!;
    expect(win.to - win.from).toBeCloseTo(RONIN.iaiDash.time, 6);
    for (const t of [win.from - 0.2, win.from + 0.05, win.to, win.to + 0.2]) expect(intervalAllows(sq, ph.id, t)).toBe(false);
    expect(intervalAllows(sq, ph.id, win.to + 0.3)).toBe(true);
    until(w, () => w.ronin.debug().state === 'idle', 3);
    expect(intervalOf(sq, RONIN_ID)).toBeNull();
  });
  it('S3: the last-known strike\'s wind-up STARTS within 1.5 s of the later of the loss and his idle (exactly one)', () => {
    const w = engaged(at(3, 0, -3));
    const r = w.ronin;
    until(w, () => r.debug().state === 'idle', 2);
    (w.player as unknown as { stealth: () => object }).stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    const t0 = w.sim.time;
    w.run(4);
    const v = w.events('teleport', (p) => p.actorId === RONIN_ID && p.phase === 'vanish').filter((e) => e.time >= t0);
    expect(v.length).toBe(1);
    expect(v[0].time - t0).toBeLessThanOrEqual(RONIN_AI.lostStrikeWithin + 1e-6);
  });
  it('S4 (superseded by the job 3.5b ruling): a poised Ronin EVADES a burst\'s SPLASH as he evades a direct fire hit', () => {
    const w = engaged();
    const r = w.ronin;
    w.run(0.3);
    const h = makeHit(w.player, r, { kind: 'fire', damage: 18, poiseDamage: 25, knockback: 0 }) as MechanicsHitInfo;
    h.splash = true;
    expect(deliverHit(w.ctx(), r, h).applied).toBe(false);
    const w2 = engaged();
    w2.run(0.3);
    expect(deliverHit(w2.ctx(), w2.ronin, makeHit(w2.player, w2.ronin, { kind: 'fire', damage: 18, poiseDamage: 25, knockback: 0 })).applied).toBe(false);
  });
});

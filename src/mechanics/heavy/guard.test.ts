// HEAVY-GUARD — the view surface (the first step-2 commit, so Characters and VFX can be booked): what his view publishes
// for his front (`guard`: 'deflect' in neutral / 'heavy' in a wind-up or swing / 'light' in his recovery / 'open'
// staggered or dead), the arc's half-angle (`guardArcDeg`), and a broken guard (`guardBroken`).
import { distXZ } from '../../core/math';
import { describe, expect, it } from 'vitest';
import type { HitInfo, HitKind } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { COMBAT, HEAVY } from '../shared/tuning';
import { deliverHit, makeHit } from '../shared/damage';
import { HEAVY_GUARD, HEAVY_V2, type HeavyActor, type HeavyGuardLevel } from './heavy';
import { at, flatLevel, setupReal, spawn } from './testkit';

type GuardView = { guard?: HeavyGuardLevel; guardArcDeg?: number; guardBroken?: boolean };
const gv = (h: HeavyActor): GuardView => h.view();

describe('HEAVY-GUARD: the view surface', () => {
  it("his front's level follows what he is doing: neutral 'deflect', wind-up / swing 'heavy', recovery 'light', a broken guard 'open' + guardBroken", () => {
    const w = setupReal([spawn(301, at(0, 0, 3), Math.PI)], at(0, 0, 0), flatLevel());
    const h = w.heavies[0];
    w.step();
    expect(gv(h).guard).toBe('deflect');
    expect(gv(h).guardArcDeg).toBe(HEAVY_GUARD.arcDeg);
    expect(gv(h).guardBroken).toBe(false);
    expect(h.debugStartAttack('cleave', w.ctx())).toBe(true);
    expect(gv(h).guard).toBe('heavy');
    const seen = new Set<string>();
    for (let i = 0; i < 240 && h.debug().action !== 'none'; i++) {
      w.step();
      seen.add(`${h.debug().action}:${gv(h).guard}`);
    }
    expect(seen.has('active:heavy')).toBe(true);
    expect(seen.has('recover:light')).toBe(true);
    // a guard breaker on his closed front (the slide's leg cut)
    deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'legSweep' as HitKind, damage: 1, knockback: 0 }));
    expect(h.debug().action).toBe('stagger');
    expect(gv(h).guard).toBe('open');
    expect(gv(h).guardBroken).toBe(true);
  });

  it(`inFront: ± ${HEAVY_GUARD.arcDeg}° of his facing in plan`, () => {
    const w = setupReal([spawn(301, at(0, 0, 0), 0)], at(0, 0, -5), flatLevel());
    const h = w.heavies[0];
    const deg = (a: number) => at(Math.sin((a * Math.PI) / 180) * 3, 0, Math.cos((a * Math.PI) / 180) * 3);
    expect(h.inFront(deg(0))).toBe(true);
    expect(h.inFront(deg(HEAVY_GUARD.arcDeg - 1))).toBe(true);
    expect(h.inFront(deg(-HEAVY_GUARD.arcDeg + 1))).toBe(true);
    expect(h.inFront(deg(HEAVY_GUARD.arcDeg + 1))).toBe(false);
    expect(h.inFront(deg(90))).toBe(false);
    expect(h.inFront(deg(180))).toBe(false);
  });
});

// ---------------------------------------------------------------- the receiver (commit 2)

describe('HEAVY-GUARD: his front is armour, his back is not', () => {
  /** A heavy facing −Z at (0, 0, 2); the player at `pos` (default 1.6 m in front of him). */
  const rig = (pos = at(0, 0, 0.4)) => {
    const w = setupReal([spawn(301, at(0, 0, 2), Math.PI)], pos, flatLevel());
    const h = w.heavies[0];
    w.step();
    h.notice(w.ctx(), { ...w.player.pos }, 'group'); // alert (no unaware ambush bonus from behind)
    (h as unknown as { cooldown: number; flourish: number }).flourish = 0;
    (h as unknown as { cooldown: number }).cooldown = 99; // he starts no swing of his own unless a test asks
    return { w, h };
  };
  const hitBy = (w: ReturnType<typeof rig>['w'], h: HeavyActor, kind: string, extra: Partial<HitInfo> = {}, damage = 10) =>
    deliverHit(w.ctx(), h, { ...makeHit(w.player, h, { kind: kind as HitKind, damage, knockback: 0 }), ...extra } as HitInfo) as ReturnType<typeof deliverHit> & { deflected?: true; armoured?: 'heavy' | 'light' };
  const events = (w: ReturnType<typeof rig>['w'], type: string) => w.events(type as never);

  it('FRONT, neutral: a light swipe and a shuriken are DEFLECTED — 0 HP, 0 POISE (mashing his front never opens him), a guard deflect; nothing on the hit stream', () => {
    const { w, h } = rig();
    const hp0 = h.hp();
    const p0 = h.debug().poise;
    const r = hitBy(w, h, 'swipe');
    expect(r.applied).toBe(false);
    expect(r.deflected).toBe(true);
    expect(h.hp()).toBe(hp0);
    expect(HEAVY_GUARD.deflectPoise).toBe(0);
    expect(h.debug().poise).toBe(p0);
    for (let k = 0; k < 30; k++) hitBy(w, h, 'swipe'); // thirty more: his poise never moves, he never staggers
    expect(h.debug().poise).toBe(p0);
    expect(h.debug().action).not.toBe('stagger');
    const d = events(w, 'deflect');
    expect(d.length).toBe(31);
    expect(events(w, 'hit').length).toBe(0);
    const r2 = hitBy(w, h, 'shuriken', {}, 1);
    expect(r2.deflected).toBe(true);
    expect(h.hp()).toBe(hp0);
  });

  it('the SECOND deflect inside 1.2 s starts the RIPOSTE: a 0.30 s slash tell, then 1 pip and a knockback on the player in front', () => {
    const { w, h } = rig();
    (h as unknown as { cooldown: number }).cooldown = 0;
    hitBy(w, h, 'swipe');
    w.step();
    hitBy(w, h, 'swipe');
    let tell = -1;
    let pips = 0;
    w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
    for (let i = 0; i < 60 && pips === 0; i++) {
      w.step();
      if (tell < 0 && h.debug().attack === 'shove' && h.debug().action === 'windup') tell = i;
    }
    expect(tell).toBeGreaterThanOrEqual(0);
    const t = events(w, 'enemyTelegraph').find((e) => e.p.kind === 'slash');
    expect(t?.p.duration).toBeCloseTo(HEAVY_GUARD.riposte.telegraph, 6);
    expect(pips).toBe(HEAVY_GUARD.riposte.damage);
  });

  it('FRONT, in his wind-up: × 0.25 of the armoured damage, 0 poise, no interruption (armoured: heavy)', () => {
    const { w, h } = rig();
    expect(h.debugStartAttack('cleave', w.ctx())).toBe(true);
    const hp0 = h.hp();
    const p0 = h.debug().poise;
    const r = hitBy(w, h, 'swipe', { heavy: true, poiseDamage: 99 } as Partial<HitInfo>);
    expect(r.armoured).toBe('heavy');
    expect(hp0 - h.hp()).toBeCloseTo(10 * HEAVY.damageTaken * HEAVY_GUARD.windupMul, 9);
    expect(h.debug().poise).toBe(p0);
    expect(h.debug().action).toBe('windup');
  });

  it('FRONT, in his recovery: × 0.6 (armoured: light); he does not turn while he recovers', () => {
    const { w, h } = rig();
    expect(h.debugStartAttack('cleave', w.ctx())).toBe(true);
    for (let i = 0; i < 200 && h.debug().action !== 'recover'; i++) w.step();
    expect(h.debug().action).toBe('recover');
    const hp0 = h.hp();
    const r = hitBy(w, h, 'swipe');
    expect(r.armoured).toBe('light');
    expect(hp0 - h.hp()).toBeCloseTo(10 * HEAVY.damageTaken * HEAVY_GUARD.recoverMul, 9);
    // he wants to face elsewhere (the player round his back): he holds his facing for the rest of the recovery
    const y0 = h.yaw;
    (h as unknown as { wantYaw: number }).wantYaw = y0 + 2;
    for (let i = 0; i < 20 && h.debug().action === 'recover'; i++) {
      w.step();
      if (h.debug().action === 'recover') expect(h.yaw).toBe(y0);
    }
  });

  it('FLANK and BACK: the full armoured damage in any state (no deflect, no armoured tag)', () => {
    for (const pos of [at(1.6, 0, 2), at(0, 0, 3.6)]) {
      const { w, h } = rig(pos);
      const hp0 = h.hp();
      const r = hitBy(w, h, 'swipe');
      expect(r.deflected).toBeUndefined();
      expect(r.armoured).toBeUndefined();
      expect(hp0 - h.hp()).toBeCloseTo(10 * HEAVY.damageTaken, 9);
    }
  });

  it("GUARD BREAKERS on his closed front — the fully charged spin, a direct Fire, a drop attack, the slide's leg cut: the armoured damage, then his guard-broken stagger; the combo's heavy third hit is NOT deflected (× 1) and breaks nothing", () => {
    const cases: [string, Partial<HitInfo>][] = [
      ['spin', { heavy: true, poiseDamage: COMBAT.spin.poiseMax } as Partial<HitInfo>],
      ['fire', { thrown: true } as Partial<HitInfo>],
      ['drop', { heavy: true } as Partial<HitInfo>],
      ['legSweep', {}],
    ];
    for (const [kind, extra] of cases) {
      const { w, h } = rig();
      const r = hitBy(w, h, kind, extra);
      expect(r.applied, kind).toBe(true);
      expect(h.debug().action, kind).toBe('stagger');
      expect((h.view() as GuardView).guardBroken, kind).toBe(true);
    }
    const { w, h } = rig();
    const hp0 = h.hp();
    const r = hitBy(w, h, 'swipe', { heavy: true, poiseDamage: 16 } as Partial<HitInfo>);
    expect(r.deflected).toBeUndefined();
    expect(hp0 - h.hp()).toBeCloseTo(10 * HEAVY.damageTaken, 9);
    expect(h.debug().action).toBe('none');
  });

  it(`HEAVY v2: his neutral turn rate is ${HEAVY_V2.turnRate} rad/s (the pivot on cooldown)`, () => {
    const { w, h } = rig(at(0, 0, 4.5)); // behind him
    (h as unknown as { cooldown: number; pivotCd: number }).cooldown = 99;
    (h as unknown as { pivotCd: number }).pivotCd = 99;
    h.notice(w.ctx(), { ...w.player.pos }, 'group');
    (h as unknown as { pivotCd: number }).pivotCd = 99;
    const y0 = h.yaw;
    w.step();
    w.step();
    const turned = Math.abs(Math.atan2(Math.sin(h.yaw - y0), Math.cos(h.yaw - y0)));
    expect(turned).toBeLessThanOrEqual(HEAVY_V2.turnRate * 2 * (1 / 60) + 1e-9);
    expect(turned).toBeGreaterThan(HEAVY_GUARD.turnRate * 2 * (1 / 60));
  });
  it(`HEAVY v2: a player behind him within ${HEAVY_V2.pivot.within} m → the PIVOT (footwork 'pivot', up to ${HEAVY_V2.pivot.turnRate} rad/s, ≤ ${HEAVY_V2.pivot.dist} m), then its ${HEAVY_V2.pivot.cooldown} s cooldown`, () => {
    const { w, h } = rig(at(0, 0, 3.5)); // behind him
    // he HEARS him (a running player): the pivot acts only on a perceived target
    (w.player as unknown as { stealth(): unknown }).stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 7 });
    (h as unknown as { cooldown: number }).cooldown = 99;
    h.notice(w.ctx(), { ...w.player.pos }, 'group');
    (h as unknown as { flourish: number }).flourish = 0;
    const p0 = { ...h.pos };
    const y0 = h.yaw;
    for (let i = 0; i < 5 && (h.view() as { footwork?: string }).footwork !== 'pivot'; i++) w.step();
    expect((h.view() as { footwork?: string }).footwork).toBe('pivot');
    let n = 0;
    while ((h.view() as { footwork?: string }).footwork === 'pivot' && n < 60) {
      w.step();
      n++;
    }
    const turned = Math.abs(Math.atan2(Math.sin(h.yaw - y0), Math.cos(h.yaw - y0)));
    expect(n / 60).toBeLessThanOrEqual(HEAVY_V2.pivot.time + 1 / 60 + 1e-9); // (whole ticks)
    expect(distXZ(p0, h.pos)).toBeLessThanOrEqual(HEAVY_V2.pivot.dist + 0.05);
    expect(turned).toBeLessThanOrEqual(HEAVY_V2.pivot.turnRate * (n + 2) * (1 / 60) + 1e-9); // (+ the tick before it started, at the neutral rate)
    expect(turned).toBeGreaterThan(1.5);
    expect((h as unknown as { pivotCd: number }).pivotCd).toBeGreaterThan(HEAVY_V2.pivot.cooldown - 0.6);
  });
});

describe('HEAVY-GUARD fix pass: the riposte count never survives a reset', () => {
  it("the reviewer's repro: a deflect, standDown({ restore: true }), then ONE deflect — no riposte, the player keeps his pips", () => {
    const w = setupReal([spawn(301, at(0, 0, 0), 0)], at(0, 0, 1.6), flatLevel());
    const h = w.heavies[0];
    w.step(); // 0.0167 s
    const first = deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 10, knockback: 0 })) as { deflected?: true };
    expect(first.deflected).toBe(true);
    h.standDown(w.ctx(), { restore: true });
    for (let i = 0; i < 18; i++) w.step(); // to 0.3167 s
    const second = deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 10, knockback: 0 })) as { deflected?: true };
    expect(second.deflected).toBe(true);
    expect(h.debug().shoveQueued).toBe(false);
    for (let i = 0; i < 90; i++) w.step();
    // (his ordinary swings may come — he is alert again — but no riposte)
    expect(w.events('enemyTelegraph', (p) => p.enemyId === h.id && p.kind === 'slash')).toHaveLength(0);
    expect(w.events('hit', (p) => p.attackerId === h.id && p.damage === HEAVY_GUARD.riposte.damage && p.heavy === false)).toHaveLength(0);
  });
});


describe('HEAVY-GUARD fix pass: the riposte is the POMMEL (honest steel)', () => {
  const riposteAt = (d: number) => {
    const w = setupReal([spawn(301, at(0, 0, 0), 0)], at(0, 0, d), flatLevel());
    const h = w.heavies[0];
    w.step();
    expect(h.debugStartAttack('shove', w.ctx())).toBe(true);
    let firstActive: { x: number; z: number } | null = null;
    let stepVel = 0;
    for (let i = 0; i < 60; i++) {
      w.step();
      if (h.debug().action === 'windup') stepVel = Math.max(stepVel, Math.hypot(h.view().vel.x, h.view().vel.z));
      if (!firstActive && h.debug().action === 'active') firstActive = { x: h.pos.x, z: h.pos.z };
    }
    const hits = w.events('hit', (p) => p.attackerId === h.id);
    return { w, h, hits, firstActive: firstActive!, stepVel };
  };
  it('a player standing still at 3.0 m: he steps in 1.0 m and the pommel whiffs; at 2.6 m it lands after the step-in (1 pip, a blunt hit, no sword-swipe arc)', () => {
    const far = riposteAt(3.0);
    expect(far.hits).toHaveLength(0);
    expect(far.stepVel).toBeGreaterThan(0); // the step is published in his view's velocity
    expect(Math.hypot(far.firstActive.x, far.firstActive.z)).toBeCloseTo(HEAVY_GUARD.riposte.stepIn, 1);
    const near = riposteAt(2.6);
    expect(near.hits).toHaveLength(1);
    expect(near.hits[0].p.damage).toBe(HEAVY_GUARD.riposte.damage);
    expect(near.hits[0].p.kind).toBe('enemyRush');
    expect(near.w.events('swipe', (p) => p.ownerId === near.h.id)).toHaveLength(0);
  });
  it('the hit never lands farther than the pommel wedge + the target radius from his position on the first active frame', () => {
    for (const d of [1.6, 2.0, 2.3, 2.6, 2.75]) {
      const r = riposteAt(d);
      for (const e of r.hits) {
        const reach = Math.hypot(r.w.player.pos.x - r.firstActive.x, r.w.player.pos.z - r.firstActive.z);
        void reach;
        expect(Math.hypot(d - r.firstActive.z, r.firstActive.x)).toBeLessThanOrEqual(HEAVY_GUARD.riposte.radius + BODY_SIZE.player.radius + 1e-6);
        void e;
      }
    }
  });
});

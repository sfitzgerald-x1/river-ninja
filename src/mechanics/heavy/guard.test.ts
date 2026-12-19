// HEAVY-GUARD — the view surface (the first step-2 commit, so Characters and VFX can be booked): what his view publishes
// for his front (`guard`: 'deflect' in neutral / 'heavy' in a wind-up or swing / 'light' in his recovery / 'open'
// staggered or dead), the arc's half-angle (`guardArcDeg`), and a broken guard (`guardBroken`).
import { describe, expect, it } from 'vitest';
import type { HitInfo, HitKind } from '../../core/contract';
import { COMBAT, HEAVY } from '../shared/tuning';
import { deliverHit, makeHit } from '../shared/damage';
import { HEAVY_GUARD, type HeavyActor, type HeavyGuardLevel } from './heavy';
import { at, flatLevel, setupReal, spawn } from './testkit';

type GuardView = { guard?: HeavyGuardLevel; guardArcDeg?: number; guardBroken?: boolean };
const gv = (h: HeavyActor) => h.view() as ReturnType<HeavyActor['view']> & GuardView;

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

  it(`his neutral turn rate is ${HEAVY_GUARD.turnRate} rad/s`, () => {
    const { w, h } = rig(at(0, 0, 4.5)); // behind him
    (h as unknown as { cooldown: number }).cooldown = 99;
    h.notice(w.ctx(), { ...w.player.pos }, 'group');
    const y0 = h.yaw;
    w.step();
    w.step();
    const turned = Math.abs(Math.atan2(Math.sin(h.yaw - y0), Math.cos(h.yaw - y0)));
    expect(turned).toBeLessThanOrEqual(HEAVY_GUARD.turnRate * 2 * (1 / 60) + 1e-9);
    expect(turned).toBeGreaterThan(0);
  });
});

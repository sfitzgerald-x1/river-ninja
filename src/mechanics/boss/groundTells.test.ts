// ANNOUNCED GROUND TELLS (the Mechanics Lead's audit 256ce7f7 — the hit's-frame rule): the Shogun's fire line, the
// Hollow Ronin's marked cut and his wisps' charge are published with `dangerStart`, a lit flare inside `duration`, a
// per-owner `tellId` and `litEvent: true`; `groundTellLit` on the hurting tick BEFORE its damage, `groundTellEnd` after
// it; a tell called off before its light is `groundTellCancel`led instead. Publishing only: no fight moves.
import { describe, expect, it } from 'vitest';
import type { HitInfo, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { EMPRESS } from '../shared/tuning';
import { RONIN_AI } from '../ronin/ronin';
import { at as rat, engage as rengage, graveyard, roninSpawns, setupReal } from '../ronin/testkit';
import { WispActor } from '../wisp/wisp';
import { LIT_FLARE, nextTellId } from './groundTells';
import { checkAnnounced, type Logged } from './groundTells.testkit';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, setup, templeHall, type World } from './master/testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
const hitBy = (owner: number) => (e: Logged) => e.type === 'hit' && e.p.attackerId === owner && (e.p.damage as number) > 0;

describe('the per-owner tell id', () => {
  it('is unique per OWNER ID for the run: a replacement instance continues the count; another sim starts its own', () => {
    const a = { physics: {} } as unknown as SimContext;
    const b = { physics: {} } as unknown as SimContext;
    expect([nextTellId(a, 7), nextTellId(a, 7), nextTellId(a, 8), nextTellId(a, 7)]).toEqual([1, 2, 1, 3]);
    expect(nextTellId(b, 7)).toBe(1);
  });
});

describe('THE SHOGUN\'s FIRE LINE, announced', () => {
  const priv = (w: World) => w.master as unknown as { debugSetPhase(c: unknown, p: number): void; debugStartAttack(k: string, c: unknown): boolean; state: string; fireCd: number; breakCast(c: unknown): void; castPattern: string };
  function lineCast(where: 'on' | 'beside' | 'broken', hitStop: boolean) {
    const w = setup(at(0, 0, -2), masterSpawn(at(0, 0, 6)), templeHall());
    (w.player as unknown as { receiveHit: (h: HitInfo) => unknown }).receiveHit = () => ({ applied: true, damage: 1, killed: false });
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    priv(w).debugSetPhase(w.ctx(), 2);
    const until = (pred: () => boolean, s: number) => {
      for (let i = 0; i < steps(s) && !pred(); i++) w.step();
    };
    until(() => priv(w).state === 'idle', 4);
    priv(w).fireCd = 0;
    priv(w).debugStartAttack('fire', w.ctx()); // (bolts first in the cycle)
    until(() => priv(w).state === 'idle', 4);
    w.player.pos.x = 0;
    w.player.pos.z = -2;
    priv(w).fireCd = 0;
    expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
    const tells = () => w.events('groundTell', (p) => p.ownerId === MASTER_ID && p.kind === 'fireLine');
    // (hit-stop: every step at 0.4 × FIXED_DT from the cast to the light — the publish step's included)
    for (let i = 0; i < steps(3) && !tells().length; i++) (hitStop ? w.step(undefined, FIXED_DT * 0.4) : w.step());
    const g = tells()[0].p as { a: { x: number; z: number }; b: { x: number; z: number }; dangerStart: number; duration: number; tellId: number; litEvent: boolean };
    expect(g.dangerStart).toBe(EMPRESS.line.telegraph);
    expect(g.duration).toBeCloseTo(EMPRESS.line.telegraph + LIT_FLARE, 12);
    expect(g.litEvent).toBe(true);
    expect(g.tellId).toBeGreaterThan(0);
    if (where === 'beside') {
      const dx = g.b.x - g.a.x, dz = g.b.z - g.a.z, l = Math.hypot(dx, dz) || 1;
      w.player.pos.x += (-dz / l) * (EMPRESS.line.halfWidth + 0.6);
      w.player.pos.z += (dx / l) * (EMPRESS.line.halfWidth + 0.6);
    }
    if (where === 'broken') {
      w.step();
      priv(w).breakCast(w.ctx());
    }
    for (let i = 0; i < steps(2); i++) (hitStop ? w.step(undefined, FIXED_DT * 0.4) : w.step());
    // the LINE's damage: his fire hits on the tick it lit (his bolts and burning patches are other fire)
    const litAt = w.log.find((e) => e.type === 'groundTellLit' && e.p.ownerId === MASTER_ID && e.p.tellId === g.tellId)?.time;
    return { w, chk: checkAnnounced(w.log as Logged[], MASTER_ID, hitBy(MASTER_ID)), fireHits: litAt === undefined ? 0 : w.log.filter((e) => e.time === litAt && hitBy(MASTER_ID)(e as Logged) && e.p.kind === 'enemyFire').length };
  }
  for (const hitStop of [false, true])
    for (const where of ['on', 'beside', 'broken'] as const)
      it(`${where === 'on' ? 'ON the line: lit before its damage, ended after it' : where === 'beside' ? 'BESIDE it: lit (no damage), ended' : 'its cast BROKEN in the warning: cancelled, never lit, no damage'}${hitStop ? ' — under HIT-STOP (every step 0.4 × FIXED_DT)' : ''}`, () => {
        const r = lineCast(where, hitStop);
        console.log(`[tells line ${where}${hitStop ? ' hit-stop' : ''}] lit ${r.chk.lit} cancelled ${r.chk.cancelled} open ${r.chk.open} · fire hits ${r.fireHits} · ${r.chk.violations.join(' | ') || 'clean'}`);
        expect(r.chk.violations).toEqual([]);
        expect([r.chk.lit, r.chk.cancelled]).toEqual(where === 'broken' ? [0, 1] : [1, 0]);
        expect(r.fireHits).toBe(where === 'on' ? 1 : 0);
      }, 120_000);
});

describe('THE HOLLOW RONIN\'s MARKED CUT and HIS WISPS\' CHARGE, announced', () => {
  for (const hitStop of [false, true])
    it(`his phase 2 and 3 strings and feints, and his wisps\' charges, over a real fight: every announced tell settled once, lit on its hurting tick (never before its dangerStart, inside its drawn life), Lit before its damage, End after${hitStop ? ' — under HIT-STOP (every 5th step 0.4 × FIXED_DT)' : ''}`, () => {
      const rows: string[] = [];
      let litR = 0, litW = 0, cancels = 0;
      for (const phase of [2, 3] as const) {
        const w = setupReal(roninSpawns(0), rat(0, 0, -2), graveyard(), 0);
        w.run(0.05);
        rengage(w);
        const r = w.ronin;
        const ctx = () => w.ctx();
        // to his half: the real beat (the wisp's own tests' path), then his phase
        const rh = (r as unknown as { health: { hp: number; max: number } }).health;
        rh.hp = rh.max * 0.55;
        if (!r.debugStartAttack('step', ctx())) throw new Error('no step-strike');
        for (let i = 0; i < steps(3) && r.debug().state !== 'recover'; i++) w.step();
        deliverHit(ctx(), r, makeHit(w.player, r, { kind: 'swipe' as HitInfo['kind'], damage: 500, poiseDamage: 0, heavy: false, knockback: 3 }));
        if (phase === 3) r.debugSetPhase(ctx(), 3);
        const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
        let n = 0;
        const T = w.sim.time + RONIN_AI.beat.time + RONIN_AI.beat.breath + 40; // (game time: hit-stop steps are shorter)
        while (w.sim.time < T) {
          ph.hp = ph.max; // (he stands and takes it: every cut lands)
          if (hitStop && ++n % 5 === 0) w.step(undefined, FIXED_DT * 0.4);
          else w.step();
        }
        const wisps = [...new Set(w.log.filter((e) => e.type === 'groundTell' && e.p.kind === 'wispStrike').map((e) => e.p.ownerId as number))];
        for (const owner of [r.id, ...wisps]) {
          const c = checkAnnounced(w.log as Logged[], owner, hitBy(owner));
          rows.push(`${owner === r.id ? 'ronin' : 'wisp'} #${owner} p${phase}: lit ${c.lit} cancelled ${c.cancelled} open ${c.open}${c.violations.length ? ' ✗ ' + c.violations.slice(0, 3).join(' | ') : ''}`);
          expect(c.violations, `${owner} p${phase}`).toEqual([]);
          if (owner === r.id) litR += c.lit;
          else litW += c.lit;
          cancels += c.cancelled;
        }
        void WispActor;
      }
      console.log(`[tells ronin+wisps${hitStop ? ' hit-stop' : ''}] ${rows.join(' · ')}`);
      expect(litR).toBeGreaterThan(3);
      // (under this hit-stop pattern a wisp rises but starts no charge — main's wisp does the same; its contact is timed on
      //  ctx.time, so its dangerStart is a lower bound by construction: the plain row covers its lit charges)
      if (!hitStop) expect(litW).toBeGreaterThan(0);
      void cancels;
    }, 240_000);
});

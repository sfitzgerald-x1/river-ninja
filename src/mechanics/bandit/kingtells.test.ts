// THE KING's CHOP LANDING, PUBLISHED AS AN ANNOUNCED GROUND TELL (the lead b8090e08, after VFX's Shogun fire-line find):
// groundTell (kind 'landing', the landing point, the TRUE reach, dangerStart = the flight, litEvent) on the leap's first
// tick; groundTellLit on the landing tick BEFORE its damage; groundTellEnd after it; groundTellCancel instead if the
// leap ends any other way. The published radius is the least disc containing every feet centre the strike's body-box
// overlap can hit (CHOP_REACH = K.chop.radius + the player's radius x sqrt 2). No hit moves: who is hit is unchanged.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type EnemySpawn } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING as K } from '../shared/tuning';
import { CHOP_REACH, KING_AI } from './king';
import { at, flatLevel, setupReal } from './kingkit';

const kingSpawn = (): EnemySpawn => ({ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 0), yaw: 0, groupId: 9 });
type Leap = { beginLeap(ctx: unknown, at: Vec3): void; die(ctx: unknown): void };

/** He leaps at a point 8 m ahead; the player stands at `offset` from the published landing point (null: far away). */
function leap(offset: Vec3 | null, mid?: (i: number, w: ReturnType<typeof setupReal>) => void) {
  const w = setupReal([kingSpawn()], at(0, 0, 30), flatLevel(), 0, { henchmen: false, autoRespawn: false });
  const k = w.king();
  w.step();
  k.notice(w.ctx(), w.player.pos, 'hit');
  const log: { type: string; t: number; p: Record<string, unknown> }[] = [];
  for (const type of ['groundTell', 'groundTellLit', 'groundTellEnd', 'groundTellCancel', 'dropStart', 'hit'] as const)
    (w.sim.events.on as (t: string, f: (p: Record<string, unknown>) => void) => void)(type, (p) => log.push({ type, t: w.sim.time, p }));
  // the leap begins INSIDE his update (as his chop's tell ends it in a fight): at the end of the next step's update
  const ku = k as unknown as { update(ctx: unknown): void };
  const orig = ku.update.bind(k);
  let armed = true;
  ku.update = (ctx: unknown) => {
    orig(ctx);
    if (armed) {
      armed = false;
      (k as unknown as Leap).beginLeap(ctx, at(0, 0, 8));
    }
  };
  w.step();
  const tell = log.find((e) => e.type === 'groundTell');
  const a = tell ? (tell.p.a as Vec3) : null;
  let hitAtFeet = -1;
  for (let i = 0; i < 90; i++) {
    if (a && offset) {
      Object.assign(w.player.pos, { x: a.x + offset.x, y: 0.001, z: a.z + offset.z });
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    } else Object.assign(w.player.pos, { x: 0, y: 0.001, z: 30 });
    w.player.health.hp = w.player.health.max;
    mid?.(i, w);
    const n = log.length;
    w.step();
    for (const e of log.slice(n)) if (e.type === 'hit' && e.p.attackerId === k.id && e.p.targetId === w.player.id && a) hitAtFeet = Math.hypot(w.player.pos.x - a.x, w.player.pos.z - a.z);
  }
  return { log, tell, a, hitAtFeet, k, w };
}

describe("the King's chop landing: an announced ground tell over its true reach", () => {
  it('the published reach is derived: K.chop.radius + the player box half-diagonal (3.495 m)', () => {
    expect(CHOP_REACH).toBeCloseTo(K.chop.radius + BODY_SIZE.player.radius * Math.SQRT2, 9);
    console.log(`[kingtells] CHOP_REACH ${CHOP_REACH.toFixed(4)} m (drawn ring ${(CHOP_REACH - K.chop.radius).toFixed(3)} m larger than dropStart's ${K.chop.radius} m)`);
  });

  it('published on the leap tick; lit on the landing tick BEFORE its damage; ended after it; the hurt tick inside the lit life', () => {
    const r = leap({ x: 0, y: 0, z: 1 });
    const tell = r.tell!;
    expect(tell, 'groundTell published').toBeTruthy();
    const p = tell.p as { kind: string; radius: number; duration: number; startTime: number; tellId: number; dangerStart: number; litEvent: boolean };
    expect(p.kind).toBe('landing');
    expect(p.radius).toBe(CHOP_REACH);
    expect(p.dangerStart).toBe(KING_AI.leapFlight);
    expect(p.duration).toBeCloseTo(KING_AI.leapFlight + KING_AI.chopLit, 9);
    expect(p.litEvent).toBe(true);
    // the same tick as dropStart, which stays as it was
    const drop = r.log.find((e) => e.type === 'dropStart')!;
    expect(drop.t).toBe(tell.t);
    const seq = r.log.filter((e) => e.type !== 'groundTell' && e.type !== 'dropStart' && (e.type !== 'hit' || e.p.attackerId === r.k.id)).map((e) => e.type);
    expect(seq).toEqual(['groundTellLit', 'hit', 'groundTellEnd']);
    const lit = r.log.find((e) => e.type === 'groundTellLit')!;
    const hit = r.log.find((e) => e.type === 'hit' && e.p.attackerId === r.k.id)!;
    const end = r.log.find((e) => e.type === 'groundTellEnd')!;
    expect(lit.t).toBe(hit.t);
    expect(end.t).toBe(hit.t);
    expect((lit.p as { tellId: number }).tellId).toBe(p.tellId);
    // the hurt tick lies inside the published lit life [startTime + dangerStart, startTime + duration)
    const age = hit.t - p.startTime;
    console.log(`[kingtells] published at ${p.startTime.toFixed(4)} s; lit and hurt at age ${age.toFixed(4)} s; lit life ${p.dangerStart}–${p.duration.toFixed(2)} s`);
    expect(age).toBeGreaterThanOrEqual(p.dangerStart - 1e-9);
    expect(age).toBeLessThan(p.duration);
  });

  it('a sweep of bearings and distances: every hit has its feet inside the published disc, and the disc is tight', () => {
    let hits = 0;
    let farHit = 0;
    let missesInside = 0;
    for (let deg = 0; deg < 360; deg += 15)
      for (let d = 2.9; d <= 3.6 + 1e-9; d += 0.05) {
        const yaw = (deg * Math.PI) / 180;
        const r = leap({ x: Math.sin(yaw) * d, y: 0, z: Math.cos(yaw) * d });
        if (r.hitAtFeet >= 0) {
          hits++;
          farHit = Math.max(farHit, r.hitAtFeet);
          expect(r.hitAtFeet, `${deg}° ${d.toFixed(2)} m`).toBeLessThanOrEqual(CHOP_REACH + 1e-6);
        } else if (d <= CHOP_REACH) missesInside++;
      }
    // TIGHT: on the diagonals (the box's corner leads), feet within 0.05 m of the published edge are hit
    let diag = 0;
    for (let deg = 45; deg < 360; deg += 90)
      for (let d = 3.4; d <= CHOP_REACH + 0.02; d += 0.01) {
        const yaw = (deg * Math.PI) / 180;
        const r = leap({ x: Math.sin(yaw) * d, y: 0, z: Math.cos(yaw) * d });
        if (r.hitAtFeet >= 0) {
          diag = Math.max(diag, r.hitAtFeet);
          expect(r.hitAtFeet).toBeLessThanOrEqual(CHOP_REACH + 1e-6);
        }
      }
    console.log(`[kingtells] sweep 24 bearings x 15 distances (2.90–3.60 m): ${hits} hits, the farthest feet ${farHit.toFixed(3)} m; on the diagonals (3.40 m to the edge, 0.01 m steps) the farthest hit ${diag.toFixed(3)} m (published ${CHOP_REACH.toFixed(3)} m); ${missesInside} unhit positions inside the disc (between the 3.0 m overlap and the corner reach)`);
    expect(diag).toBeGreaterThan(CHOP_REACH - 0.05);
  });

  it('a leap that never lands calls its tell off: he dies mid-air, or is retired — groundTellCancel once, never lit', () => {
    for (const how of ['dies', 'retired'] as const) {
      const r = leap({ x: 0, y: 0, z: 1 }, (i, w) => {
        if (i !== 10) return;
        const k = w.king();
        if (how === 'dies') (k as unknown as Leap).die(w.ctx());
        else k.retire(w.ctx());
      });
      const kinds = r.log.filter((e) => e.type.startsWith('groundTell') && e.type !== 'groundTell').map((e) => e.type);
      console.log(`[kingtells] he ${how} mid-leap: ${kinds.join(', ')}`);
      expect(kinds).toEqual(['groundTellCancel']);
      expect((r.log.find((e) => e.type === 'groundTellCancel')!.p as { tellId: number }).tellId).toBe((r.tell!.p as { tellId: number }).tellId);
    }
  });

  it('the player dies mid-leap: the tell is settled exactly once (his stand-down ends the leap: called off, never lit)', () => {
    const r = leap(null, (i, w) => {
      if (i === 10) deliverHit(w.ctx(), w.player, makeHit(w.king(), w.player, { kind: 'enemySlash', damage: 999, knockback: 0 }));
    });
    const kinds = r.log.filter((e) => e.type.startsWith('groundTell') && e.type !== 'groundTell').map((e) => e.type);
    console.log(`[kingtells] the player dies mid-leap: ${kinds.join(', ')}`);
    expect(kinds.filter((k) => k === 'groundTellCancel').length + kinds.filter((k) => k === 'groundTellLit').length).toBe(1);
    expect(kinds.includes('groundTellLit') && kinds.includes('groundTellCancel')).toBe(false);
    void FIXED_DT;
  });
});

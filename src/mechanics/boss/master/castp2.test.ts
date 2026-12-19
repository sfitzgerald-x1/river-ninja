// P2 — THE EMPRESS'S FIRE in the Shogun master (the user's final boss: "all three"). His levitated cast takes her patterns
// in turn — his bolts, her ground-drawn LINE, her five-bolt FAN — with HER break rule for all three; in stage 2 the fan or
// the line only, one cast per MASTER_AI.cast.stage2Cooldown s at most. The view publishes castPattern / castPhase / castT.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { deliverHit, makeHit } from '../../shared/damage';
import { fireLeavesPath } from '../../shared/firepath';
import { EMPRESS, SHOGUN_MASTER as M } from '../../shared/tuning';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, setup, templeHall, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
type Priv = {
  debugSetPhase(c: unknown, p: number): void;
  debugStartAttack(k: string, c: unknown): boolean;
  state: string;
  fireCd: number;
  cooldown: number;
  arenaRect(): { x0: number; z0: number; x1: number; z1: number };
};
const priv = (w: World) => w.master as unknown as Priv;
type CastV = { castPattern?: string; castPhase?: string; castT?: number };
const cv = (w: World) => w.master.view() as CastV;
function until(w: World, pred: () => boolean, s: number): number {
  const t0 = w.sim.time;
  for (let i = 0; i < steps(s); i++) {
    if (pred()) return w.sim.time - t0;
    w.step();
  }
  return pred() ? w.sim.time - t0 : Infinity;
}
function phase2(playerAt = at(0, 0, -4)) {
  const w = setup(playerAt, masterSpawn(at(0, 0, 6)), templeHall());
  (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false }); // (a stub that never dies)
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  priv(w).debugSetPhase(w.ctx(), 2);
  until(w, () => priv(w).state === 'idle', 4);
  return w;
}
/** One forced cast; the sequence of (castPattern, castPhase) the view published, and the tick the release began. */
function cast(w: World) {
  priv(w).fireCd = 0;
  expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
  const seq: string[] = [];
  let pattern = '';
  let lastT = -1;
  let monotone = true;
  let releaseAt = -1;
  for (let i = 0; i < steps(3); i++) {
    const v = cv(w);
    if (v.castPattern) pattern = v.castPattern;
    const ph = v.castPhase ?? '';
    if (ph && seq[seq.length - 1] !== ph) {
      seq.push(ph);
      lastT = -1;
      if (ph === 'release') releaseAt = w.sim.time;
    }
    if (ph) {
      if ((v.castT ?? 0) < lastT - 1e-9) monotone = false;
      lastT = v.castT ?? 0;
    }
    if (!ph && seq.length) break;
    w.step();
  }
  return { pattern, seq, monotone, releaseAt };
}

describe('P2 the Empress\'s fire', () => {
  it('stage 1 (phase 2): bolts → line → fan in turn; the view publishes castPattern and castPhase rise → charge → release → land, castT 0..1 within each', () => {
    const w = phase2();
    const got: string[] = [];
    for (let k = 0; k < 3; k++) {
      const c = cast(w);
      got.push(c.pattern);
      console.log(`[p2] cast ${k}: ${c.pattern} ${c.seq.join(' → ')}`);
      expect(c.seq).toEqual(['rise', 'charge', 'release', 'land']);
      expect(c.monotone).toBe(true);
      until(w, () => priv(w).state === 'idle', 4);
    }
    expect(got).toEqual(['bolts', 'line', 'fan']);
    expect(cv(w).castPattern).toBeUndefined();
  });

  it(`her LINE: a floor tell (groundTell fireLine, half-width ${EMPRESS.line.halfWidth} m, ${EMPRESS.line.telegraph} s) from under him along his facing, ≤ ${EMPRESS.line.length} m; it lights for ${EMPRESS.line.damage} pip on the player on it — beside it, or jumping over it, nothing`, () => {
    for (const where of ['on', 'beside', 'jumping'] as const) {
      const w = setup(at(0, 0, -2), masterSpawn(at(0, 0, 6)), templeHall());
      w.run(0.05);
      engage(w);
      pastEngageBeat(w);
      priv(w).debugSetPhase(w.ctx(), 2);
      until(w, () => priv(w).state === 'idle', 4);
      cast(w); // (bolts first in the cycle)
      until(w, () => priv(w).state === 'idle', 4);
      w.player.pos.x = 0;
      w.player.pos.z = -2;
      priv(w).fireCd = 0;
      expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
      const tells = () => w.events('groundTell', (p) => p.ownerId === MASTER_ID && p.kind === 'fireLine');
      until(w, () => tells().length > 0, 2);
      const g = tells()[0].p as { a: { x: number; z: number }; b: { x: number; z: number }; halfWidth: number; duration: number };
      const len = Math.hypot(g.b.x - g.a.x, g.b.z - g.a.z);
      expect(g.halfWidth).toBe(EMPRESS.line.halfWidth);
      expect(g.duration).toBe(EMPRESS.line.telegraph);
      expect(len).toBeLessThanOrEqual(EMPRESS.line.length + 1e-6);
      if (where === 'jumping') w.player.pos.y = 2.2;
      if (where === 'beside') {
        // (the answer to the floor tell: step off the line, sideways)
        const dx = g.b.x - g.a.x;
        const dz = g.b.z - g.a.z;
        const l = Math.hypot(dx, dz) || 1;
        w.player.pos.x += (-dz / l) * (EMPRESS.line.halfWidth + 0.6);
        w.player.pos.z += (dx / l) * (EMPRESS.line.halfWidth + 0.6);
      }
      const t0 = w.sim.time;
      // (jumping: held in the air through the lighting tick — a jump timed to the tell)
      for (let i = 0; i < steps(1) && priv(w).state === 'cast'; i++) {
        if (where === 'jumping') {
          w.player.pos.y = 2.2;
          (w.player as unknown as { vel: { y: number } }).vel.y = 0;
        }
        w.step();
      }
      const hits = w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id && (p.damage as number) > 0).filter((e) => e.time >= t0 - 1e-9);
      console.log(`[p2] line (${len.toFixed(1)} m), player ${where}: ${hits.length} hit(s), lit ${(w.sim.time - t0).toFixed(2)} s after the tell`);
      expect(w.sim.time - t0).toBeGreaterThanOrEqual(EMPRESS.line.telegraph - 2 * FIXED_DT);
      expect(hits.length).toBe(where === 'on' ? 1 : 0);
    }
  });

  it(`her FAN: ${EMPRESS.fan.bolts} bolts released on ONE tick across ${EMPRESS.fan.spreadDeg}°; after a line the player keeps a way out`, () => {
    const w = phase2(at(0, 0, -6));
    cast(w);
    until(w, () => priv(w).state === 'idle', 4);
    cast(w); // the line
    until(w, () => priv(w).state === 'idle', 4);
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect: priv(w).arenaRect(), candidate: null })).toBe(true);
    priv(w).fireCd = 0;
    expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
    until(w, () => priv(w).state === 'cast', 2);
    const before = w.sim.projectiles.length;
    w.step();
    const shots = (w.sim as unknown as { projectiles: { view(): { kind: string; vel: { x: number; z: number } } }[] }).projectiles
      .map((p) => p.view())
      .filter((v) => v.kind === 'fireBolt');
    // (relative to the first bolt's heading: he may face across ±180°)
    const y0 = Math.atan2(shots[0].vel.x, shots[0].vel.z);
    const rel = shots.map((v) => Math.atan2(Math.sin(Math.atan2(v.vel.x, v.vel.z) - y0), Math.cos(Math.atan2(v.vel.x, v.vel.z) - y0))).sort((a, b) => a - b);
    const spread = ((rel[rel.length - 1] - rel[0]) * 180) / Math.PI;
    console.log(`[p2] fan: ${shots.length} bolts (had ${before}), spread ${spread.toFixed(1)}°`);
    expect(shots.length).toBe(EMPRESS.fan.bolts);
    expect(spread).toBeGreaterThan(EMPRESS.fan.spreadDeg - 3);
    expect(spread).toBeLessThan(EMPRESS.fan.spreadDeg + 3);
  });

  it(`HER break rule: ${EMPRESS.levitate.breakShurikens} thrown hits break any cast → a fall, ${EMPRESS.levitate.breakStun} s stunned, then ${EMPRESS.levitate.landRecover} s of landing recovery, exposed`, () => {
    const w = phase2();
    priv(w).fireCd = 0;
    expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
    w.run(0.4);
    for (let i = 0; i < M.fire.breakShurikens; i++) deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'shuriken' as HitInfo['kind'], damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
    expect(cv(w).castPhase).toBeUndefined();
    until(w, () => priv(w).state === 'stun', 2);
    const stun = until(w, () => priv(w).state !== 'stun', 3);
    expect(priv(w).state).toBe('recover');
    expect(w.master.view().exposed).toBe(true);
    const rec = until(w, () => priv(w).state !== 'recover', 3);
    console.log(`[p2] broken cast: stun ${stun.toFixed(2)} s, landing recovery ${rec.toFixed(2)} s (exposed)`);
    expect(stun).toBeGreaterThanOrEqual(EMPRESS.levitate.breakStun - 2 * FIXED_DT);
    expect(rec).toBeGreaterThanOrEqual(EMPRESS.levitate.landRecover - 2 * FIXED_DT);
  });

  it(`stage 2: his fire is rare — the fan or the line only, one cast per ${MASTER_AI.cast.stage2Cooldown} s at most`, () => {
    const w = setup(at(0, 0, -7), masterSpawn(at(0, 0, 6)), templeHall());
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    priv(w).debugSetPhase(w.ctx(), 3);
    const starts: { t: number; p: string }[] = [];
    let prev = '';
    for (let i = 0; i < steps(60); i++) {
      w.step();
      const s = priv(w).state;
      if (s === 'levitate' && prev !== 'levitate') {
        w.step();
        starts.push({ t: w.sim.time, p: cv(w).castPattern ?? '?' });
      }
      prev = s;
    }
    console.log(`[p2] stage 2 casts in 60 s: ${starts.map((x) => `${x.p}@${x.t.toFixed(1)}`).join(', ')}`);
    for (const x of starts) expect(['fan', 'line']).toContain(x.p);
    for (let k = 1; k < starts.length; k++) expect(starts[k].t - starts[k - 1].t).toBeGreaterThanOrEqual(MASTER_AI.cast.stage2Cooldown - 0.1);
  });
});

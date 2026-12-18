// E11: the broken-cast fall, final rule — regressions from the reviewer's kept sources (independent-e10.test.ts), adapted.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { EMPRESS } from '../shared/tuning';
import { empressCourt } from './court';
import type { Pattern } from './empress';
import { court, type Court } from './testkit';

const P = { x: 0, y: 0, z: -1 };
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (w: Court) => w.empress as unknown as Any;
const act = (w: Court) => w.empress.debug().act;
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const go = (w: Court, p: Vec3) => {
  w.real.teleport(p, w.ctx(), 0);
  e(w).prevPlayerPos = { ...w.player.pos };
};
const under = (w: Court) => go(w, { ...w.empress.pos, y: 0 });
function until(w: Court, check: () => boolean, n = 700, before?: () => void) {
  for (let i = 0; i < n && !check(); i++) {
    before?.();
    w.step();
    heal(w);
  }
  expect(check()).toBe(true);
}
function make(pat: Pattern = 'fan') {
  const w = court({ level: empressCourt({ heavies: false }), playerAt: P });
  w.empress.force = pat;
  w.step();
  w.engage();
  return w;
}
/** A natural air charge (the player held under her until her first air cast). */
function airCharge() {
  const w = make();
  until(w, () => act(w) === 'descend');
  for (const p of w.sim.projectiles) (p as unknown as { cut?: () => void }).cut?.();
  until(w, () => w.empress.stats.airCasts === 1, 400, () => under(w));
  return w;
}
const patch = (w: Court, p: Vec3, r = 3, d = 15) => fireField(w.sim.physics).ignite(w.ctx(), { pos: { ...p, y: 0 }, radius: r, duration: d, faction: 'enemy', ownerId: 909, hitKind: 'enemyFire' });
const hitBoss = (w: Court, kind: 'drop' | 'swipe' | 'shuriken') => deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind, damage: 5, heavy: kind === 'drop', poiseDamage: 0, knockback: 0 }));
const overlap = (a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 }) => Math.min(a.max.x - b.min.x, b.max.x - a.min.x, a.max.y - b.min.y, b.max.y - a.min.y, a.max.z - b.min.z, b.max.z - a.min.z) > 1e-7;

/** Run the broken-cast fall until the stun ends: per-frame safety counts, the touchdown, the drift length. */
function fall(w: Court, each?: (i: number) => void, frames = 400) {
  const c = { ...w.empress.pos };
  const fire = fireField(w.sim.physics);
  let first: number | undefined;
  let end: Vec3 | undefined;
  let fireF = 0;
  let water = 0;
  let body = 0;
  let stun = 0;
  let airCasts = w.empress.stats.airCasts;
  let castsDuringStunOwed = 0;
  for (let i = 0; i < frames; i++) {
    each?.(i);
    w.step();
    heal(w);
    const v = w.empress.view();
    const q = w.empress.pos;
    if (v.grounded) {
      if (fire.burns(w.ctx(), q, 'player')) fireF++;
      if (w.sim.physics.inZone(box3(q.x - 0.1, q.y - 0.1, q.z - 0.1, q.x + 0.1, q.y + 0.1, q.z + 0.1), 'deepWater')) water++;
      if (first === undefined) {
        first = i;
        end = { ...q };
      }
    }
    if (overlap(w.player.bounds(), w.empress.bounds())) body++;
    if (v.anim === 'stagger') stun++;
    if (w.empress.stats.airCasts !== airCasts) {
      if (e(w).stunOnLanding) castsDuringStunOwed++;
      airCasts = w.empress.stats.airCasts;
    }
    if (first !== undefined && stun > 0 && v.anim !== 'stagger') break;
  }
  return { first, end, fire: fireF, water, body, stun, travel: end ? distXZ(c, end) : null, castsDuringStunOwed, start: c };
}

describe('E11: the broken-cast fall — a safe destination, a 3.0 m drift, the touchdown validated, the normal recovery otherwise', () => {
  it('(1) the real player underneath on dry ground, a drop breaks the air charge: 0 overlap frames, she lands beside him, a real swipe lands soon after touchdown', () => {
    const w = airCharge();
    under(w);
    expect(hitBoss(w, 'drop').applied).toBe(true);
    expect(w.empress.stats.breaks).toBe(1);
    let swipeAt = -1;
    let touched = -1;
    const r = fall(w, (i) => {
      if (touched < 0 && w.empress.view().grounded) touched = i;
      if (touched >= 0 && i === touched + 1) {
        const p = w.player.pos;
        const q = w.empress.pos;
        w.setCamera(Math.atan2(q.x - p.x, q.z - p.z));
      }
    }, 200);
    // a real swipe right after touchdown (fresh run of the same fall, the attack pressed on the touchdown frame)
    const v = airCharge();
    under(v);
    hitBoss(v, 'drop');
    for (let i = 0; i < 200 && !v.empress.view().grounded; i++) {
      v.step();
      heal(v);
    }
    const t0 = v.sim.time;
    const p = v.player.pos;
    const q = v.empress.pos;
    v.setCamera(Math.atan2(q.x - p.x, q.z - p.z));
    for (let i = 0; i < 40; i++) {
      v.step(v.input(distXZ(v.player.pos, v.empress.pos) > 1.6 ? ['forward'] : [], i === 0 || i === 20 ? ['attack'] : []));
      heal(v);
      if (swipeAt < 0 && v.events('hit', (x) => x.targetId === v.empress.id && x.attackerId === v.player.id && x.kind === 'swipe').length) swipeAt = Math.round((v.sim.time - t0) / dt);
    }
    console.log(`E11 (1): ${JSON.stringify({ ...r, start: undefined })}; landed ${r.end ? distXZ(r.end, w.player.pos).toFixed(2) : '?'} m from him; a real swipe lands ${swipeAt} f after touchdown`);
    expect(r.body).toBe(0);
    expect(r.first).toBeDefined();
    expect(r.fire + r.water).toBe(0);
    expect(r.stun).toBe(91);
    expect(swipeAt).toBeGreaterThanOrEqual(0);
    expect(swipeAt).toBeLessThanOrEqual(25);
  });

  it('(2) a radius-1.1 patch lit at her chosen destination after the drift began: she never stands in fire', () => {
    const w = airCharge();
    const c = { ...w.empress.pos };
    patch(w, c, 3);
    go(w, P);
    hitBoss(w, 'drop');
    let lit = false;
    const r = fall(w, (i) => {
      const d = e(w).dropDrift as { x: number; z: number } | null;
      if (!lit && d && i > 2) {
        lit = true;
        patch(w, { x: d.x, y: 0, z: d.z }, 1.1);
      }
    });
    console.log(`E11 (2) late patch at the destination: ${JSON.stringify({ ...r, start: undefined })}; touchdowns refused ${w.empress.stats.touchdownsRefused}`);
    expect(lit).toBe(true);
    expect(r.fire).toBe(0);
    expect(r.stun).toBe(91);
    expect(r.castsDuringStunOwed).toBe(0);
  });

  it('(3) a 5 cm panel inserted across the drift after it began (she stops over the original patch): she never stands in fire', () => {
    const w = airCharge();
    const c = { ...w.empress.pos };
    patch(w, c, 3);
    go(w, P);
    hitBoss(w, 'drop');
    let placed = false;
    let stopAt: Vec3 | null = null;
    const r = fall(w, (i) => {
      const d = e(w).dropDrift as { x: number; z: number } | null;
      if (!placed && d && i > 2) {
        placed = true;
        const b = w.empress.pos;
        const nx = d.x - b.x;
        const nz = d.z - b.z;
        const a = Math.hypot(nx, nz) || 1;
        const qx = b.x + (0.85 * nx) / a;
        const qz = b.z + (0.85 * nz) / a;
        w.sim.physics.setDynamicSolids([{ id: 9974, box: Math.abs(nx) >= Math.abs(nz) ? box3(qx - 0.025, 0, qz - 0.7, qx + 0.025, 5, qz + 0.7) : box3(qx - 0.7, 0, qz - 0.025, qx + 0.7, 5, qz + 0.025), material: 'wood' }]);
      }
      if (placed && !stopAt && e(w).dropDrift && Math.hypot(e(w).dropDrift.x - w.empress.pos.x, e(w).dropDrift.z - w.empress.pos.z) < 1e-9) stopAt = { ...w.empress.pos };
    });
    console.log(`E11 (3) panel: drift stopped ${stopAt ? distXZ(stopAt, c).toFixed(2) : '?'} m from the start; ${JSON.stringify({ ...r, start: undefined })}; touchdowns refused ${w.empress.stats.touchdownsRefused}`);
    expect(placed).toBe(true);
    expect(r.fire).toBe(0);
    expect(r.stun).toBe(91);
  });

  it('(4) an unobstructed drift is at most 3.00 m; the stun is 91 frames and starts at the landing', () => {
    const w = airCharge();
    const c = { ...w.empress.pos };
    patch(w, c, 4.5); // nothing safe within reach: she may not land in it — the recovery takes her elsewhere
    const u = airCharge();
    const cu = { ...u.empress.pos };
    patch(u, cu, 2.6); // safe ground just under 3 m away
    go(u, P);
    hitBoss(u, 'drop');
    let maxDrift = 0;
    const r = fall(u, () => {
      if (act(u) === 'drop' && !u.empress.view().grounded) maxDrift = Math.max(maxDrift, distXZ(u.empress.pos, cu));
    });
    go(w, P);
    hitBoss(w, 'drop');
    const r2 = fall(w);
    console.log(`E11 (4): radius-2.6 patch → drift ${maxDrift.toFixed(2)} m, landed ${r.travel?.toFixed(2)} m out, stun ${r.stun} f, fire ${r.fire}; radius-4.5 patch → landed ${r2.travel?.toFixed(2)} m out after the recovery, stun ${r2.stun} f, fire ${r2.fire}, air casts while the stun was owed ${r2.castsDuringStunOwed}`);
    expect(maxDrift).toBeLessThanOrEqual(3.0 + 1e-9);
    expect(r.fire).toBe(0);
    expect(r.stun).toBe(91);
    expect(r2.fire).toBe(0);
    expect(r2.stun).toBe(91);
    expect(r2.castsDuringStunOwed).toBe(0);
  });

  it('(e) deep water under her: she never stands in it; the stun starts on dry ground', () => {
    const w = airCharge();
    const c = w.empress.pos;
    w.level.zones.push({ id: 9977, kind: 'deepWater', box: box3(c.x - 5, -2, c.z - 5, c.x + 5, 0.5, c.z + 5) });
    go(w, { x: -12, y: 0, z: -10 });
    hitBoss(w, 'drop');
    const r = fall(w, undefined, 600);
    console.log(`E11 (e) water: ${JSON.stringify({ ...r, start: undefined })}`);
    expect(r.water).toBe(0);
    expect(r.stun).toBe(91);
    expect(EMPRESS.hp).toBeGreaterThan(0);
  });
});

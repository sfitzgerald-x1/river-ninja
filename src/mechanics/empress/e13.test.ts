// E13: from the combined E12 review (the reviewer's kept independent-e12.test.ts, adapted) — the stun deadline STARTS the
// stun (a blocked route can never defer it); a ring never hits outside the reach it published.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type Action, type Solid } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { EMPRESS } from '../shared/tuning';
import { empressCourt } from './court';
import { court, type Court } from './testkit';
import { EMPRESS_AI } from './empress';
/** EMPRESS-FAIR R1: the ring's tell is published at its windup's start; it lights this many steps later */
const WINDUP_STEPS = Math.round(EMPRESS_AI.ringWindup / dt);

const P = { x: 0, y: 0, z: -1 };
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (w: Court) => w.empress as unknown as Any;
const act = (w: Court) => w.empress.debug().act;
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const go = (w: Court, p: Vec3) => {
  w.real.teleport(p, w.ctx(), 0);
  e(w).prevPlayerPos = { ...w.player.pos };
};
const under = (w: Court) => go(w, { ...w.empress.pos, y: 0.001 });
const casts = (w: Court) => Object.values(w.empress.stats.casts).reduce((a, b) => a + b, 0);
const patch = (w: Court, p: Vec3, r: number, duration = 15) => fireField(w.sim.physics).ignite(w.ctx(), { pos: { ...p, y: 0 }, radius: r, duration, faction: 'enemy', ownerId: 990, hitKind: 'enemyFire' });
const hurt = (w: Court) => deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'drop', heavy: true, damage: 5, poiseDamage: 0, knockback: 0 }));
const box = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, material: 'stone', box: box3(x0, y0, z0, x1, y1, z1) });
function until(w: Court, fn: () => boolean, n = 700, before?: () => void) {
  for (let i = 0; i < n && !fn(); i++) {
    before?.();
    w.step();
    heal(w);
  }
  expect(fn()).toBe(true);
}
function make() {
  const w = court({ level: empressCourt({ heavies: false }), playerAt: P });
  w.empress.force = 'fan';
  w.step();
  w.engage();
  return w;
}
function startAir() {
  const w = make();
  until(w, () => act(w) === 'descend');
  for (const p of w.sim.projectiles) (p as unknown as { cut?: () => void }).cut?.();
  until(w, () => w.empress.stats.airCasts === 1, 400, () => under(w));
  return w;
}
function move(w: Court, target: Vec3, style: 'walk' | 'sprint', i: number) {
  const p = w.player.pos;
  const d = distXZ(target, p);
  const yaw = Math.atan2(target.x - p.x, target.z - p.z);
  const hold: Action[] = d > 0.25 ? (style === 'walk' ? ['forward'] : ['forward', 'sprint']) : [];
  const input = scriptedInput(hold, [], [], yaw);
  if (style === 'walk') input.move = { x: 0, y: d > 0.25 ? 0.32 : 0 };
  w.step(input);
  heal(w);
  void i;
}

describe('E13 a: the deadline STARTS the stun', () => {
  it("the reviewer's committed column held by the player standing / walking / sprinting circles under it: down or stunning in the air by 5 s after the stun became owed", () => {
    const rows: string[] = [];
    for (const style of ['stand', 'walk', 'sprint'] as const) {
      const w = startAir();
      const c = { ...w.empress.pos };
      patch(w, c, 4.5, 8);
      expect(act(w)).toBe('charge');
      expect(hurt(w).applied).toBe(true);
      const g = e(w);
      until(w, () => g.stunOnLanding && g.committed && !g.glideTo && !!g.col, 550, () => go(w, { ...(g.committed ? (g.glideTo ?? g.col ?? w.empress.pos) : w.empress.pos), y: 0.001 }));
      w.empress.pos = { x: 0, y: w.empress.pos.y, z: 6.5 };
      g.col = { x: 0, y: 0.001, z: 6.5 };
      g.descY0 = w.empress.pos.y;
      g.descT = 0;
      go(w, { x: 0.5, y: 0, z: 6.5 });
      const owed = g.stunOwedAt as number;
      const n = casts(w);
      let f = 0;
      for (; f < 480 && !w.empress.view().grounded && !g.airStun; f++) {
        const target = g.glideTo ?? g.col ?? w.empress.pos;
        const t = f / 12;
        if (style === 'stand') move(w, w.player.pos, 'sprint', f);
        else move(w, { x: target.x + 0.52 * Math.cos(t), y: 0, z: target.z + 0.52 * Math.sin(t) }, style, f);
      }
      const after = w.sim.time - owed;
      rows.push(`${style}: ${g.airStun ? 'stun in the air' : 'landed'} ${after.toFixed(2)} s after the stun became owed (height ${(w.empress.pos.y - (g.baseY as number)).toFixed(2)} m); casts while owed ${casts(w) - n}`);
      expect(after).toBeLessThanOrEqual(2 * EMPRESS.descent.deadline + dt + 1e-9);
      expect(casts(w) - n).toBe(0);
    }
    console.log(`E13 a:\n  ${rows.join('\n  ')}`);
  });

  it('nothing to land on (her fire everywhere) and a wall thrown across her way: the air stun still starts at 5 s, 91 frames, no cast, then a normal descent', () => {
    const w = startAir();
    const g = e(w);
    const c = { x: 0, y: 2.501, z: 7 };
    w.empress.pos = { ...c };
    g.baseY = 0.001;
    go(w, { x: 0.5, y: 0, z: 7 });
    const wide = patch(w, c, 50, 30);
    expect(hurt(w).applied).toBe(true);
    until(w, () => g.stunOnLanding, 200);
    const owed = g.stunOwedAt as number;
    // a wall across any leg she might glide (both sides of her)
    w.sim.physics.setDynamicSolids([box(995, c.x + 0.95, 1, c.z - 3, c.x + 1.05, 5, c.z + 3), box(996, c.x - 1.05, 1, c.z - 3, c.x - 0.95, 5, c.z + 3)]);
    const n = casts(w);
    let stunStart = -1;
    let stunFrames = 0;
    let maxH = 0;
    for (let i = 0; i < 900; i++) {
      w.step();
      heal(w);
      if (g.airStun && stunStart < 0) stunStart = w.sim.time - owed;
      if (g.airStun) {
        stunFrames++;
        maxH = Math.max(maxH, w.empress.pos.y - (g.baseY as number));
      }
      if (stunStart >= 0 && !g.airStun) {
        fireField(w.sim.physics).quench(w.ctx(), wide!);
        break;
      }
    }
    console.log(`E13 a wall: the air stun started ${stunStart.toFixed(2)} s after the stun became owed, ${stunFrames} frames ('stagger'), at most ${maxH.toFixed(2)} m over the ground once lowered; casts ${casts(w) - n}; then ${act(w)}`);
    expect(stunStart).toBeGreaterThanOrEqual(0);
    expect(stunStart).toBeLessThanOrEqual(2 * EMPRESS.descent.deadline + dt + 1e-9);
    expect(stunFrames).toBe(91);
    expect(casts(w) - n).toBe(0);
    expect(act(w)).toBe('descend');
  });
});

describe('E13 b: a ring never hits outside the reach it published', () => {
  it("the reviewer's door: a panel at x 2.3–2.4 at the release, opened after the tell; the real player at (5, 0, −1) is not hit", () => {
    const w = court({ level: empressCourt({ heavies: false }), playerAt: P });
    w.empress.force = 'ring';
    w.step();
    w.engage();
    w.sim.physics.setDynamicSolids([box(994, 2.3, 0, -4, 2.4, 3, 2)]);
    const all = () => w.events('groundTell', (p) => p.ownerId === w.empress.id && p.kind === 'fireRing');
    until(w, () => all().length > 0, 500, () => go(w, P));
    const g = all()[0].p as { a: Vec3; reach: number[] };
    const p = { x: 5, y: 0, z: -1 };
    const n = w.log.length;
    w.sim.physics.setDynamicSolids([]);
    // (EMPRESS-FAIR R1: the tell is published at the ring's windup; it lights ringWindup later — the same 89 lit steps)
    for (let j = 0; j < 89 + WINDUP_STEPS; j++) {
      go(w, p);
      w.step();
      heal(w);
    }
    const hits = w.log.slice(n).filter((x) => x.type === 'hit' && x.p.targetId === w.player.id && x.p.kind === 'enemyFire');
    // and a player INSIDE the published reach on that ray is still hit (the footprint is not over-trimmed)
    const v = court({ level: empressCourt({ heavies: false }), playerAt: P });
    v.empress.force = 'ring';
    v.step();
    v.engage();
    v.sim.physics.setDynamicSolids([box(994, 2.3, 0, -4, 2.4, 3, 2)]);
    const allV = () => v.events('groundTell', (q) => q.ownerId === v.empress.id && q.kind === 'fireRing');
    until(v, () => allV().length > 0, 500, () => go(v, P));
    const n2 = v.log.length;
    for (let j = 0; j < 100 + WINDUP_STEPS; j++) {
      go(v, { x: 1.6, y: 0, z: -1 });
      v.step();
      heal(v);
    }
    const inside = v.log.slice(n2).filter((x) => x.type === 'hit' && x.p.targetId === v.player.id && x.p.kind === 'enemyFire');
    console.log(`E13 b: published +X reach ${g.reach[0].toFixed(3)} m; the player 5 m out after the panel opened: ${hits.length} hits; a player 1.6 m out on that ray: ${inside.length} hit`);
    expect(g.reach[0]).toBeLessThan(2.4);
    expect(hits.length).toBe(0);
    expect(inside.length).toBe(1);
  });
});

describe("E14: the ring's band never reaches past the published reach (the player's own distance is capped too)", () => {
  function release(centre: Vec3, solids: Solid[]) {
    const level = empressCourt({ heavies: false });
    level.solids.push(...solids);
    const w = court({ level, playerAt: centre });
    w.empress.force = 'ring';
    w.step();
    w.empress.pos = { x: centre.x, y: 0.001, z: centre.z + 7 };
    w.engage();
    const all = () => w.events('groundTell', (p) => p.ownerId === w.empress.id && p.kind === 'fireRing');
    until(w, () => all().length > 0, 500, () => go(w, centre));
    return { w, g: all()[0].p as { a: Vec3; reach: number[] } };
  }

  it("the reviewer's opened panel: the player at 1.6 m is hit once; at 2.75 m (inside the band, beyond the reach) and 5 m never", () => {
    const rows: string[] = [];
    for (const dist of [1.6, 2.75, 5]) {
      const w = court({ level: empressCourt({ heavies: false }), playerAt: P });
      w.empress.force = 'ring';
      w.step();
      w.engage();
      w.sim.physics.setDynamicSolids([box(994, 2.3, 0, -4, 2.4, 3, 2)]);
      const all = () => w.events('groundTell', (q) => q.ownerId === w.empress.id && q.kind === 'fireRing');
      until(w, () => all().length > 0, 500, () => go(w, P));
      const g = all()[0].p as { a: Vec3; reach: number[] };
      const n = w.log.length;
      w.sim.physics.setDynamicSolids([]);
      for (let i = 0; i < 89 + WINDUP_STEPS; i++) {
        go(w, { x: g.a.x + dist, y: 0, z: g.a.z });
        w.step();
        heal(w);
      }
      const hits = w.log.slice(n).filter((x) => x.type === 'hit' && x.p.targetId === w.player.id && x.p.kind === 'enemyFire');
      rows.push(`${dist} m: ${hits.length} hit${hits.length === 1 ? '' : 's'} (published +X reach ${g.reach[0].toFixed(3)} m)`);
      expect(hits.length).toBe(dist === 1.6 ? 1 : 0);
    }
    console.log(`E14 panel: ${rows.join('; ')}`);
  });

  it('400 positions round the entrance pillars and the south wall: hit by the BAND (the flame up to 0.75 of the band inside him) iff inside the published footprint and in sight — 0 violations', () => {
    const pillars = [box(991, -3.25, 0, -12.3, -2.15, 3, -11.15), box(992, 2.15, 0, -12.3, 3.25, 3, -11.15)];
    const band = EMPRESS.ring.thickness / 2 + 0.3;
    const out: string[] = [];
    let total = 0;
    let bad = 0;
    for (const centre of [{ x: 0, y: 0, z: -12.5 }, { x: 5, y: 0, z: -14.6 }]) {
      const { w, g } = release(centre, pillars);
      const a = g.a;
      const src = e(w);
      const reach = g.reach;
      const take = (th: number, d: number, r: number) => {
        go(w, { x: a.x + Math.cos(th) * d, y: a.y, z: a.z + Math.sin(th) * d });
        heal(w);
        src.lastContact = -Infinity;
        for (const k of Object.keys(src)) if (/last.*(contact|deliver)|next.*hit/i.test(k) && typeof src[k] === 'number') src[k] = -Infinity;
        const fx = { kind: 'ring', centre: a, start: w.sim.time - EMPRESS.ring.closeTime * (1 - r / EMPRESS.ring.outer), hitIds: new Set<number>(), done: false, reach };
        src.effects = [fx];
        src.updateEffects(w.ctx());
        return fx.hitIds.has(w.player.id);
      };
      let n = 0;
      let exactBad = 0;
      let bandBad = 0;
      for (let k = 1; n < 200; k++) {
        const f = ((k * 0.61803398875) % 1) * 96;
        const th = (f / 96) * 2 * Math.PI;
        const i = Math.floor(f);
        const lim = Math.min(reach[i], reach[(i + 1) % 96]);
        const d = lim + (((k * 0.754877666) % 1) - 0.5) * 1.8;
        if (d < 0.25 || d >= 7.99) continue;
        const p = { x: a.x + Math.cos(th) * d, y: a.y, z: a.z + Math.sin(th) * d };
        if (!w.sim.physics.isFree(box3(p.x - 0.06, p.y + 0.02, p.z - 0.06, p.x + 0.06, p.y + 1.2, p.z + 0.06))) continue;
        const los = w.sim.physics.lineOfSight({ ...a, y: a.y + 1 }, { ...p, y: p.y + 1 });
        const want = d <= lim && los;
        n++;
        if (take(th, d, d) !== want) exactBad++;
        if (take(th, d, d - Math.min(d / 2, band * 0.75)) !== want) bandBad++;
      }
      total += n;
      bad += exactBad + bandBad;
      out.push(`centre (${centre.x}, ${centre.z}): ${n} positions, centre-line disagreements ${exactBad}, band disagreements ${bandBad}`);
    }
    console.log(`E14 footprint: ${out.join('; ')}`);
    expect(total).toBe(400);
    expect(bad).toBe(0);
  });
});

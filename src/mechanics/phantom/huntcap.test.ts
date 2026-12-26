// #470 FOR THE HUNT: a hunter's body never rests on a slide-off cap. Asleep, its body is SET at its post on every step (updateBody),
// and an undrawn shadow is drawn there (huntDraw), so the post itself must be off every cap: huntRestSpot → placeOnGround, which
// moves it to the nearest ground beside one. A cap lies right under two of the three posts here; they are followed asleep, awake,
// striking and home again, activation on and off.
import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { BODY_SIZE, FIXED_DT, type SimContext } from '../../core/contract';
import { isSlideTop, onCapAt } from '../shared/kinematics';
import { HUNT } from './hunt';
import { arrivalRank, inCameraFrame } from './appear';
import { at, huntField, huntWorld, huntWorldReal, Puppet } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const R = BODY_SIZE.ninja.radius, H = BODY_SIZE.ninja.height;

describe('THE HUNT: close exchange', () => {
  function exchange() {
    const { level } = huntField({ spacing: 0, nest: false, pair: false, lone: [at(6, 0, -10), at(-6, 0, -10), at(9, 0, -9)] });
    const p = new Puppet(at(0, 0, -17));
    Object.assign(p, { camera: () => ({ pos: at(0, 2.2, -21), yaw: 0 }) });
    const w = huntWorld(level, p, { activation: true });
    const input = { ...scriptedInput(), cameraPos: at(0, 2.2, -21), aspect: 16 / 9 };
    const ctx = () => w.sim.context(input, FIXED_DT);
    p.vel.z = 6;
    w.step(input);
    p.vel.z = 0;
    w.run(7, () => input, () => w.hunters.some(h => h.view().anim === 'recover'));
    const h = w.hunters.find(h => h.view().anim === 'recover')!;
    expect(h).toBeDefined();
    const swipe = (damage: number) => h.receiveHit({ attackerId: p.id, damage, pos: { ...h.pos }, kind: 'swipe', heavy: false, knockback: at(0, 0, 0) }, ctx());
    return { w, p, h, swipe, ctx };
  }
  it('takes both swipes, blinks once to the opposite visible flank and can still be caught', () => {
    const { w, p, h, swipe, ctx } = exchange();
    const before = w.ev('teleport').length;
    expect(swipe(10).damage).toBe(10);
    w.run(0.3);
    expect(w.ev('teleport')).toHaveLength(before);
    const x = h.pos.x;
    expect(swipe(10).damage).toBe(10);
    expect(h.hp()).toBe(16);
    const r = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
    expect(r).toBeGreaterThanOrEqual(4);
    expect(r).toBeLessThanOrEqual(7);
    expect(x * h.pos.x).toBeLessThanOrEqual(0);
    expect(arrivalRank(ctx(), p, h.pos)).not.toBeNull();
    expect(w.ev('teleport').slice(before).map(e => e.p.phase)).toEqual(['vanish', 'appear']);
    expect(w.ev('teleport')[before + 1].p.portalId).toBe(1);
    expect(w.ev('enemyTelegraph')).toHaveLength(1);
    expect(swipe(1).damage).toBe(1);
    expect(swipe(1).damage).toBe(1);
    expect(w.ev('teleport')).toHaveLength(before + 2);
    console.log(`[exchange] blink ${r.toFixed(2)}m; both hits counted, no second escape`);
  });
  it('takes the second blow in place when boxed in, then leaves at a third health', () => {
    const { w, h, swipe } = exchange();
    const before = w.ev('teleport').length;
    w.sim.physics.addSolid({ id: 9551, material: 'stone', box: box3(-9, 0, -14.6, 9, 8, -8) });
    const origin = { ...h.pos };
    expect(swipe(10).damage).toBe(10);
    expect(swipe(10).damage).toBe(10);
    expect(h.pos).toEqual(origin);
    expect(w.ev('teleport')).toHaveLength(before);
    expect(swipe(4).damage).toBe(4);
    w.run(1);
    expect(h.hp()).toBe(12);
    expect(h.huntPhased()).toBe(true);
  });
  it('losing a partner sends the survivor back without a replacement or an extra cut', () => {
    const { w, h, swipe } = exchange();
    const partner = w.hunters.find(a => a !== h && a.huntRole() === 'striker')!;
    expect(swipe(36).killed).toBe(true);
    w.run(5);
    expect(partner.huntPhased()).toBe(true);
    expect(w.ev('enemyTelegraph')).toHaveLength(1);
  });
  it('leaves recovery moving, opens a fresh full warning on foot and never brings in a third fighter', () => {
    const { w, p, h, ctx } = exchange();
    let still = 0, max = 0, peak = 0, visible = 0;
    for (let k = 0; k < 480; k++) {
      const { x, z } = h.pos;
      w.step(ctx().input);
      if (h.huntTelling()) {
        if (!visible) {
          expect(Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z)).toBeGreaterThanOrEqual(HUNT.closeRing[0]);
          expect(arrivalRank(ctx(), p, h.pos)).not.toBeNull();
        }
        const chest = at(h.pos.x, h.pos.y + 1, h.pos.z);
        if (inCameraFrame(ctx(), p, chest) !== null) visible++;
      }
      if (h.huntStandingAt(w.sim.time) && !h.huntTelling() && Math.hypot(x - h.pos.x, z - h.pos.z) < 0.001) still++; else still = 0;
      max = Math.max(max, still);
      peak = Math.max(peak, w.hunters.filter(a => a.huntRole() === 'striker' || a.huntInStrikeAt(w.sim.time)).length);
    }
    const tells = w.ev('enemyTelegraph', e => e.enemyId === h.id);
    console.log(`[exchange] still ${(max / 60).toFixed(3)}s, peak ${peak}, warnings ${tells.map(e => e.time.toFixed(3))}`);
    expect(max).toBeLessThanOrEqual(30);
    expect(peak).toBeLessThanOrEqual(2);
    expect(tells).toHaveLength(2);
    expect(tells.every(e => Number(e.p.duration) >= 0.8)).toBe(true);
    const cuts = Math.max(...w.hunters.map(a => p.hits.filter(hit => hit.by === a.id).length));
    let gap = Infinity;
    for (let i = 1; i < p.hits.length; i++) if (p.hits[i].by !== p.hits[i - 1].by) gap = Math.min(gap, p.hits[i].t - p.hits[i - 1].t);
    console.log(`[exchange] counter visible ${visible}/48, max cuts ${cuts}, different attackers ${gap.toFixed(3)}s, warnings ${w.ev('enemyTelegraph').map(e => `${e.p.enemyId}@${e.time.toFixed(3)}`)}, hits ${p.hits.map(e => `${e.by}@${e.t.toFixed(3)}`)}`);
    expect(visible).toBe(48);
    expect(cuts).toBe(2);
    expect(Number.isFinite(gap)).toBe(true);
    expect(gap).toBeGreaterThanOrEqual(HUNT.startGap - 1e-9);
    expect(w.ctl()?.stats.lulls).toBe(1);
  });
});

describe('THE HUNT: the led leap (a stated rule)', () => {
  it('holds a stale led portal inside the close ring and retries without spending a warning', () => {
    const { level } = huntField({ spacing: 0, nest: false, pair: false, lone: [at(6, 0, -10)] });
    const pl = new Puppet(at(0, 0, -60));
    const w = huntWorld(level, pl, { activation: true });
    const h = w.hunters[0];
    // Hold the slash slot while he runs up to the led place, then stops. The lead can't be refreshed at rest.
    const gate = (h as B).huntTellOk.bind(h);
    let stop = Infinity;
    (h as B).huntTellOk = (ctx: SimContext) => {
      if (!Number.isFinite(stop) && (h as B).huntLed) stop = (h as B).appearAt.z - 2.28;
      return pl.pos.z >= stop && gate(ctx);
    };
    pl.plan = () => {
      const z = Math.min(stop, pl.pos.z + 10 * FIXED_DT);
      return { pos: at(0, 0, z), vel: at(0, 0, z < stop ? 10 : 0) };
    };
    w.run(10, undefined, () => pl.pos.z === stop);
    expect(Number.isFinite(stop)).toBe(true);
    expect(w.ev('enemyTelegraph')).toHaveLength(0);
    expect(w.ev('teleport', (e) => e.phase === 'appear')).toHaveLength(0);
    expect(h.perchWait).toBe(true);
    expect(w.ctl()?.waveStarts).toBe(0);
    w.run(3, undefined, () => w.ev('enemyTelegraph').length > 0);
    expect(w.ev('enemyTelegraph')).toHaveLength(1);
    expect(Math.hypot(h.pos.x - pl.pos.x, h.pos.z - pl.pos.z)).toBeGreaterThanOrEqual(HUNT.closeRing[0] - 1e-6);
  });
});

describe('a hunter and a slide-off cap', () => {
  for (const activation of [true, false])
    it(`a cap under its post: placed beside it, and its body is never on it — asleep, awake, home (activation ${activation ? 'on' : 'off'})`, () => {
      const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 0), at(3, 0, 6), at(-6, 0, 3)] } as B) as B;
      f.level.solids.push({ id: 9400, box: box3(-0.5, 0, -0.5, 0.5, 0.6, 0.5), material: 'stone', slideTop: true });
      f.level.solids.push({ id: 9401, box: box3(2.4, 0, 5.4, 3.6, 0.3, 6.6), material: 'stone', slideTop: true });
      const w = huntWorldReal(f.level, at(5, 0, -30), 0, { activation }) as B, p = w.player, ph = w.sim.physics;
      p.health.hp = p.health.max = 1e6;
      expect(isSlideTop(f.level.solids.find((s: B) => s.id === 9400))).toBe(true);
      expect(onCapAt(ph, 0, 0.6, 0, R, H), 'the control: a body at the first post, on its top, is on the cap').toBe(true);
      const roles = new Set<string>(), on: string[] = [];
      let tells = 0, home = 0;
      w.sim.events.on('enemyTelegraph', () => tells++);
      for (let k = 0; k < 70 * 60; k++) {
        const inp = scriptedInput();
        // asleep for 3 s; then he runs up to them and fights for 30 s; then he is far outside the hunt: they go home
        if (k === 180) Object.assign(p.pos, { x: 5, z: -9 });
        if (k > 180 && k < 210) inp.move = { x: 0, y: 1 };
        if (k === 2000) Object.assign(p.pos, { x: 400, y: ph.groundHeight(400, 400, 50).y + 0.01, z: 400 });
        w.step(inp);
        for (const h of w.hunters) {
          const role = h.huntRole();
          roles.add(role);
          if (k > 2600 && role === 'asleep') home++;
          if (h.presence > 0 && h.grounded && onCapAt(ph, h.pos.x, h.pos.y, h.pos.z, R, H)) on.push(`#${h.id} ${role} ${h.seq} at tick ${k}`);
          if (role === 'asleep' && k > 0) expect(onCapAt(ph, h.post.x, h.post.y, h.post.z, R, H)).toBe(false);
        }
      }
      console.log(`[cap] activation ${activation}: ${tells} strikes opened, roles ${[...roles].join(' / ')}, on a cap ${on.length}`);
      expect(on).toEqual([]);
      expect(tells).toBeGreaterThan(0);
      expect(roles.has('asleep') && roles.has('striker')).toBe(true);
      expect(home).toBeGreaterThan(0);
    }, 120_000);

  // A SHADOW CALLED TO ANSWER (huntBeginAnswer: he left the hunt just after hurting it) turns solid where it was only drawn.
  const answer = (at0: 'open' | 'cap' | 'rock', where: { x: number; z: number; tick: number; id: number } | null) => {
    const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 0), at(3, 0, 6), at(-6, 0, 3), at(6, 0, 1), at(-2, 0, 7)] } as B) as B;
    if (where && at0 === 'cap') f.level.solids.push({ id: 9400, box: box3(where.x - 0.6, 0, where.z - 0.6, where.x + 0.6, 0.5, where.z + 0.6), material: 'stone', slideTop: true });
    if (where && at0 === 'rock') f.level.solids.push({ id: 9400, box: box3(where.x - 0.9, 0.2, where.z - 0.9, where.x + 0.9, 9, where.z + 0.9), material: 'stone' });
    const w = huntWorldReal(f.level, at(2, 0, -9), 0, { activation: true }) as B, p = w.player;
    p.health.hp = p.health.max = 1e6;
    for (let k = 0; k < 2400; k++) {
      const inp = scriptedInput();
      if (k < 30) inp.move = { x: 0, y: 1 };
      w.step(inp);
      if (where ? k !== where.tick : k < 120) continue;
      const h = w.hunters.find((q: B) => (where ? q.id === where.id : q.view().shadow));
      if (!h) continue;
      const drawn = { ...h.pos };
      h.huntBeginAnswer(w.sim.context(inp, 1 / 60));
      return { w, h, drawn, tick: k, first: { ...h.pos } };
    }
    throw new Error('no drawn shadow');
  };
  it('a drawn shadow that answers turns solid where a body fits: in the open where it is; over a cap, beside it; in a tall rock, outside it', () => {
    const o = answer('open', null), spot = { x: o.drawn.x, z: o.drawn.z, tick: o.tick, id: o.h.id };
    expect(Math.hypot(o.first.x - o.drawn.x, o.first.z - o.drawn.z)).toBe(0);
    for (const kind of ['cap', 'rock'] as const) {
      const r = answer(kind, spot), ph = r.w.sim.physics, body = (q: B) => ({ min: { x: q.x - R, y: q.y + 0.03, z: q.z - R }, max: { x: q.x + R, y: q.y + H, z: q.z + R } });
      expect(Math.hypot(r.drawn.x - spot.x, r.drawn.z - spot.z), 'drawn at the same place').toBeLessThan(0.3);
      // (the control: its drawn place is the fault: on the cap, or inside the rock)
      if (kind === 'cap') expect(onCapAt(ph, r.drawn.x, r.drawn.y, r.drawn.z, R, H)).toBe(true);
      else expect(ph.isFree(body(r.drawn))).toBe(false);
      expect(r.h.presence).toBe(1);
      expect(onCapAt(ph, r.first.x, r.first.y, r.first.z, R, H)).toBe(false);
      expect(ph.isFree(body(r.first))).toBe(true);
      console.log(`[cap] a shadow over a ${kind}: solid ${Math.hypot(r.first.x - r.drawn.x, r.first.z - r.drawn.z).toFixed(2)} m from where it was drawn`);
      for (let k = 0; k < 30; k++) {
        r.w.step(scriptedInput());
        if (r.h.presence > 0) expect(onCapAt(ph, r.h.pos.x, r.h.pos.y, r.h.pos.z, R, H)).toBe(false);
      }
    }
  }, 120_000);
});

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
import { at, huntField, huntWorld, huntWorldReal, Puppet } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const R = BODY_SIZE.ninja.radius, H = BODY_SIZE.ninja.height;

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

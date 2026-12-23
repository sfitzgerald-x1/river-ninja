// THE BOSS REVIEWER's RE-READ OF c654a272 (the Mechanics Lead's d06aec90): three blockers, one row each.
// (1) THE GLADE's TRUCE: while his centre is inside a glade nothing wakes or hurts a hunter, and nothing he started from
//     inside does either — (a) no FOUND and no touch wake while he is inside; (b) a throw released inside a glade carries
//     the truce for its whole flight, wherever he is when it lands.
// (2) A WALLED HOLLOW no hunter can arrive in: `huntArrivalExists` (a pure function of the level and a position) and
//     `huntMembership(level, { grid, arrival })`'s `unanswerable` name it; while he is in it the hunt waits (no tell), and
//     it strikes within 2 s of his climbing out — never ended, reset or left idle beyond that.
// (3) A RE-ARMED HUNTER's PLACE is one function of the level and its post: bit-equal with activation on / off and the
//     punish hold on / off, through an end and after it.
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { HUNT_PUNISH, HUNT_WAVES, huntMembership } from './hunt';
import { at, GLADE, huntField, huntWorld, Puppet } from './huntkit';
import { huntArrivalExists, type PhantomActor } from './phantom';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const W0 = { ...HUNT_WAVES };
const P0 = { ...HUNT_PUNISH };
afterEach(() => {
  Object.assign(HUNT_WAVES, W0);
  Object.assign(HUNT_PUNISH, P0);
});
const hitOf = (w: B, pl: Puppet, h: PhantomActor, pos: Vec3 = { ...h.pos }, sourceId?: number) =>
  h.receiveHit({ attackerId: pl.id, damage: 12, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos, ...(sourceId !== undefined ? { sourceId } : {}) } as never, w.sim.context(undefined as never, FIXED_DT)) as B;

describe('(1) THE GLADE\'s TRUCE holds both ways', () => {
  // the reviewer's witness: the glade at (0, 45) r 8; a post just outside it at (0, 53.18)
  const POST = at(0, 0, 53.18);
  it('(a) crouch-walking from inside the glade up to a post just outside it: no FOUND, no touch wake, no hunt while his centre is inside', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [POST] });
    const pl = new Puppet(at(0, 0, 51));
    pl.hpNow = 999;
    pl.plan = (t: number) => ({ pos: at(0, 0, Math.min(51 + t * 1.2, GLADE.pos.z + GLADE.radius - 0.4)), vel: at(0, 0, 1.2), sneak: true });
    const w = huntWorld(f.level, pl, { activation: true });
    const h = w.hunters[0] as PhantomActor;
    let touched = false;
    w.run(4, undefined, () => {
      const a = pl.bounds(), b = h.bounds();
      if (a.min.x <= b.max.x && a.max.x >= b.min.x && a.min.z <= b.max.z && a.max.z >= b.min.z) touched = true;
    });
    console.log(`[reread 1a] his feet at z ${pl.pos.z.toFixed(2)} (${(GLADE.pos.z + GLADE.radius - pl.pos.z).toFixed(2)} m inside the glade's edge); bodies touched ${touched}; found ${h.huntFound()}; ambush ${w.ev('ambush').length}, hunt ${w.ev('hunt').length}, role ${h.huntRole()}`);
    expect(touched).toBe(true);
    expect(h.huntFound()).toBe(false);
    expect(w.ev('ambush').length).toBe(0);
    expect(w.ev('hunt').length).toBe(0);
    expect(h.huntRole()).toBe('asleep');
    // he steps out: the ordinary rules again (his touch wakes it)
    pl.plan = () => ({ pos: at(0, 0, 53.4), sneak: true });
    w.run(0.5);
    console.log(`[reread 1a] stepped out: found ${h.huntFound()}, ambush ${w.ev('ambush').length}`);
    expect(w.ev('ambush').length).toBeGreaterThan(0);
  }, BACKSTOP);
  for (const from of ['inside', 'outside'] as const)
    it(`(b) a throw released ${from} the glade at a post 30 m off, he then stands outside when it lands: ${from === 'inside' ? 'no damage, no wake (the truce rides the throw)' : 'it hurts and wakes, as ever'}`, () => {
      const far = at(0, 0, 84);
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [far] });
      const z0 = from === 'inside' ? GLADE.pos.z + GLADE.radius - 0.18 : GLADE.pos.z + GLADE.radius + 0.5;
      const pl = new Puppet(at(0, 0, z0));
      pl.hpNow = 999;
      pl.plan = () => ({ pos: { ...pl.pos } });
      const w = huntWorld(f.level, pl, { activation: true });
      const h = w.hunters[0] as PhantomActor;
      w.run(0.3);
      const hp0 = h.hp();
      // his throw, as the player's update emits it (between steps): released at his chest, flat, at the post
      const p0 = { x: 0, y: 1.2, z: z0 };
      const v = { x: 0, y: 0, z: 38 };
      w.sim.events.emit('throw', { ownerId: pl.id, projectileId: 4242, pos: p0, vel: v, kind: 'shuriken' } as never);
      const t0 = w.sim.time;
      pl.plan = () => ({ pos: at(0, 0, GLADE.pos.z + GLADE.radius + 1.0) }); // (he walks out before it lands)
      const flight = (far.z - z0) / 38;
      w.run(flight - FIXED_DT);
      // (the hit names its projectile, as every projectile hit does: combat's stamp, rn/combat-hit-source)
      const r = hitOf(w, pl, h, { x: 0, y: 1.0, z: z0 + 38 * (w.sim.time - t0) }, 4242);
      w.run(1.5);
      console.log(`[reread 1b ${from}] the hit ${r?.applied ? 'APPLIED' : 'refused'} (hp ${hp0} → ${h.hp()}); ambush ${w.ev('ambush').length}, hunt ${w.ev('hunt').length}, role ${h.huntRole()}`);
      if (from === 'inside') {
        expect(r?.applied ?? false).toBe(false);
        expect(h.hp()).toBe(hp0);
        expect(w.ev('ambush').length).toBe(0);
        expect(h.huntRole()).toBe('asleep');
      } else {
        expect(r?.applied).toBe(true);
        expect(w.ev('ambush').length).toBeGreaterThan(0);
      }
    }, BACKSTOP);
});

describe('(2) A WALLED HOLLOW: reported by the level, waited out by the hunt', () => {
  // four 1.9 m walls round a 1.6 × 1.6 m floor at (0, −65): over them a player mantles; no hunter can arrive inside
  function hollow() {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(5, 0, -72)] });
    const c = { x: 0, z: -65 }, inner = 0.8, t = 0.3, hgt = 1.9;
    let id = 88_000;
    const wall = (x0: number, z0: number, x1: number, z1: number) => ({ id: id++, material: 'rock', box: { min: { x: x0, y: 0, z: z0 }, max: { x: x1, y: hgt, z: z1 } } });
    (f.level.solids as unknown[]).push(
      wall(c.x - inner - t, c.z - inner - t, c.x + inner + t, c.z - inner),
      wall(c.x - inner - t, c.z + inner, c.x + inner + t, c.z + inner + t),
      wall(c.x - inner - t, c.z - inner, c.x - inner, c.z + inner),
      wall(c.x + inner, c.z - inner, c.x + inner + t, c.z + inner),
    );
    return { f, c };
  }
  it('`huntArrivalExists` (a pure function of the level and a position): false on the hollow\'s floor, true on open ground; `huntMembership` names the hollow and reports nothing on open ground', () => {
    const { f, c } = hollow();
    const inside = huntArrivalExists(f.level, at(c.x, 0, c.z));
    const open = huntArrivalExists(f.level, at(10, 0, -40));
    const m = huntMembership(f.level, { grid: 1, arrival: huntArrivalExists }) as B; // (1 m, as the level's own test: the hollow's floor at (0, −65) is a grid point; 0.5 m took 178 s of a 600 s timeout)
    const near = m.unanswerable.filter((s: string) => /\((-?0\.\d|0\.0|-?0)\b/.test(s) || s.includes('-65') || s.includes('-64.5') || s.includes('-65.5'));
    console.log(`[reread 2 report] arrival on the hollow's floor ${inside}, on open ground ${open}; unanswerable ${m.unanswerable.length}: ${m.unanswerable.slice(0, 4).join(' | ')}`);
    expect(inside).toBe(false);
    expect(open).toBe(true);
    expect(m.unanswerable.length).toBeGreaterThan(0);
    expect(near.length).toBe(m.unanswerable.length); // (only the hollow)
  }, 600_000);
  it('IN THE HOLLOW: no tell while he is inside (20 s); a tell within 2 s of his climbing out; the hunt never ended, reset or idle beyond that', () => {
    HUNT_WAVES.wave = 1000; // (one endless wave: the wait is the hollow's, not a lull's)
    const { f, c } = hollow();
    const pl = new Puppet(at(c.x, 0, c.z));
    pl.hpNow = 999;
    pl.plan = () => ({ pos: at(c.x, 0, c.z) });
    const w = huntWorld(f.level, pl, { activation: true });
    const h = w.hunters[0] as PhantomActor;
    w.run(0.3);
    expect(hitOf(w, pl, h)?.applied).toBe(true);
    w.run(20);
    const inside = w.ev('enemyTelegraph').length;
    const ends0 = w.ev('hunt').filter((e: B) => e.p.state === 'ended').length;
    console.log(`[reread 2 hollow] 20 s inside: telegraphs ${inside}, hunt ended ${ends0}, role ${h.huntRole()}, drawn ${(h as B).huntDrawn ? 'yes' : 'no'}`);
    expect(inside).toBe(0);
    expect(ends0).toBe(0);
    expect(h.huntRole()).not.toBe('asleep');
    const out = w.sim.time;
    pl.plan = () => ({ pos: at(c.x, 0, c.z - 3) }); // (climbed out, on open ground)
    w.run(3);
    const tell = w.ev('enemyTelegraph').find((e: B) => e.time >= out)?.time ?? Infinity;
    console.log(`[reread 2 hollow] climbed out: first telegraph ${(tell - out).toFixed(2)} s later; hunt ended ${w.ev('hunt').filter((e: B) => e.p.state === 'ended').length}`);
    expect(tell - out).toBeLessThanOrEqual(2 + 1e-9);
    expect(w.ev('hunt').filter((e: B) => e.p.state === 'ended').length).toBe(0);
  }, BACKSTOP);
});

describe('(3) A RE-ARMED HUNTER\'s PLACE is bit-equal across activation and the hold', () => {
  it('a group woken, then he leaves the bounds (LEFT): every member\'s position from the end through 60 ticks after it, activation on / off × hold on / off', () => {
    const run = (activation: boolean, hold: boolean) => {
      HUNT_PUNISH.on = hold;
      const f = huntField({ spacing: 18.5, glade: false });
      // (as on the authored forest: an authored post a little below the ground it stands on — its placement lifts it)
      for (const e of f.level.spawns.enemies) e.pos = { ...e.pos, y: e.pos.y - 0.12 };
      const pl = new Puppet(at(0, 0, -80));
      pl.hpNow = 999;
      pl.plan = (t: number) => (t < 6 ? { pos: at(0, 0, -80 + t * 3), vel: at(0, 0, 3) } : { pos: at(0, 0, -96) });
      const w = huntWorld(f.level, pl, { activation });
      const trace: string[] = [];
      let endAt = -1;
      w.run(12, undefined, () => {
        if (endAt < 0 && w.ev('hunt').some((e: B) => e.p.state === 'ended')) endAt = w.stepN;
        if (endAt >= 0 && w.stepN <= endAt + 60) trace.push((w.hunters as PhantomActor[]).map((h) => `${h.id}:${h.pos.x},${h.pos.y},${h.pos.z}`).join(';'));
      });
      return { trace, endAt, woke: w.ev('ambush').length };
    };
    const ref = run(false, true);
    console.log(`[reread 3] the hunt ended at step ${ref.endAt} after ${ref.woke} wakes; ${ref.trace.length} traced steps`);
    expect(ref.endAt).toBeGreaterThan(0);
    expect(ref.woke).toBeGreaterThan(0);
    for (const [a, hold] of [[true, true], [false, false], [true, false]] as const) {
      const o = run(a, hold);
      const first = o.trace.findIndex((x, k) => x !== ref.trace[k]);
      console.log(`[reread 3] activation ${a ? 'on' : 'off'}, hold ${hold ? 'on' : 'off'}: ended at ${o.endAt}; first differing traced step ${first}`);
      expect(o.endAt).toBe(ref.endAt);
      expect(o.trace).toEqual(ref.trace);
    }
  }, BACKSTOP);
});

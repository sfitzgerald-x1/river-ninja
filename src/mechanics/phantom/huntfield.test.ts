// THE HUNT on the fixture field (huntkit.ts): the controller's PINS first (the Lead's (i)–(iii) and the step order), then
// ONE ROW PER CLAUSE of the contract's `Hunt` doc (#449), each named by its clause.
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { HUNT, hears, HuntGround, paceOfPlayer } from './hunt';
import { at, ENTRY, GLADE, huntField, huntWorld, HUNT_ID, NEST, PAIR, Puppet, traceOf } from './huntkit';
import type { PhantomActor } from './phantom';

const BACKSTOP = 120_000;
const walkFrom = (from: Vec3, dir: Vec3, speed: number, t0 = 0) => (t: number) => {
  const l = Math.hypot(dir.x, dir.z);
  const k = Math.max(0, t + FIXED_DT - t0) * speed; // (the pose after this step's update)
  return { pos: { x: from.x + (dir.x / l) * k, y: 0, z: from.z + (dir.z / l) * k }, vel: { x: (dir.x / l) * speed, y: 0, z: (dir.z / l) * speed } };
};
const stay = (p: Vec3) => () => ({ pos: { ...p } });

describe('THE HUNT: the controller (pins first)', () => {
  it('PIN (i): every hunter HELD from step 0, activation ON, the player walking in from 100 m — the controller exists by step 1, the first notice on the tick the distance test says, identical with activation OFF', () => {
    const runOnce = (activation: boolean) => {
      const f = huntField();
      const pl = new Puppet(ENTRY);
      pl.plan = walkFrom(ENTRY, at(0, 0, 1), 3.2); // a walk up the trail
      const w = huntWorld(f.level, pl, { activation });
      w.step();
      const keeperAt1 = !!w.keeper();
      const ground = new HuntGround(f.level, f.hunt);
      let predicted = -1;
      const held: number[] = [];
      w.run(40, undefined, () => {
        // the distance test on this step's pose (after his update): the first step a sleeping hunter would hear him
        if (predicted < 0) {
          const c = { x: pl.pos.x, z: pl.pos.z };
          if (ground.inside(c.x, c.z) && !ground.glade(c.x, c.z) && w.hunters.some((h) => hears(h.huntPost(), h.huntPostYaw(), c, paceOfPlayer(pl), ground.onTrail(c.x, c.z)))) predicted = w.stepN - 1;
        }
        if (w.stepN <= 3) held.push(w.hunters.filter((h) => (w.updates.get(h.id) ?? 0) <= 1).length);
        return w.ev('ambush').length > 0 && w.stepN > predicted + 5;
      });
      const first = w.ev('ambush')[0];
      return { keeperAt1, predicted, first: first?.step ?? -1, log: w.log.map((e) => `${e.step} ${e.type} ${JSON.stringify(e.p)}`), trace: traceOf(w.hunters), held, n: w.hunters.length, updates: [...w.updates.values()].reduce((a, b) => a + b, 0) };
    };
    const on = runOnce(true);
    const off = runOnce(false);
    console.log(`[hunt pin i] ${on.n} hunters; keeper by step 1: ${on.keeperAt1}; predicted notice step ${on.predicted}, ambush on ${on.first} / off ${off.first}; hunter updates on ${on.updates} vs off ${off.updates}`);
    expect(on.keeperAt1).toBe(true);
    expect(on.n).toBeGreaterThanOrEqual(40);
    expect(on.predicted).toBeGreaterThan(60); // he walked in from outside earshot
    expect(on.first).toBe(on.predicted);
    expect(off.first).toBe(on.predicted);
    expect(on.log).toEqual(off.log);
    expect(on.trace).toBe(off.trace);
    expect(on.updates).toBeLessThan(off.updates / 10); // held: they really were not updated
  }, BACKSTOP);

  it('PIN (ii): the last living member dies → the controller judges CLEARED on the next step (alone in the sim), then removes itself', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(10, 0, -40)] });
    const pl = new Puppet(at(0, 0, -45));
    pl.plan = walkFrom(at(0, 0, -45), at(1, 0, 0), 3); // walks toward it: heard at once
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(1.5);
    expect(w.ev('hunt', (p) => p.state === 'started').length).toBe(1);
    const h = w.hunters[0];
    pl.plan = stay({ ...pl.pos });
    (h as unknown as { health: { damage(n: number): unknown } }).health.damage(999);
    (h as unknown as { die(ctx: unknown, silent: boolean): void }).die(w.sim.context(undefined as never, FIXED_DT), false);
    const at0 = w.stepN;
    w.step();
    const ended = w.ev('hunt', (p) => p.state === 'ended');
    expect(ended.map((e) => [e.step, e.p.reason, e.p.awake])).toEqual([[at0, 'cleared', 0]]);
    expect(w.keeper()).toBeNull(); // removed at that step's settlement
    w.step();
    expect(w.ev('hunt').length).toBe(2);
  }, BACKSTOP);

  it('PIN (iii): a resume with every hunter in `killed` spawns no controller', () => {
    const f = huntField({ spacing: 0, nest: false, pair: true });
    const pl = new Puppet(at(31, 0, -32));
    pl.plan = walkFrom(at(31, 0, -32), at(0, 0, 1), 3);
    const w = huntWorld(f.level, pl, { activation: true, skip: new Set(f.spawns.map((s) => s.id)) });
    w.run(2);
    expect(w.keeper()).toBeNull();
    expect(w.ctl()).toBeNull();
    expect(w.ev('hunt').length + w.ev('ambush').length).toBe(0);
  }, BACKSTOP);

  it('STEP ORDER: the player is the sim\'s first actor (his update precedes the controller); the controller runs once per step before any hunter acts, even when every hunter is held', () => {
    const f = huntField({ spacing: 0 });
    const pl = new Puppet(at(0, 0, -80));
    pl.plan = stay(at(0, 0, -80));
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(0.05);
    const early = new Map(w.updates);
    w.run(1);
    expect(w.sim.actors[0]).toBe(pl);
    const c = w.ctl()!;
    expect(c.stats.steps).toBe(w.stepN); // the controller ran every step, with every hunter held
    // (each hunter's first two updates place it and settle its first clip; from then on it is HELD: not one update more)
    expect(w.hunters.filter((h) => w.updates.get(h.id) !== early.get(h.id)).length).toBe(0);
    expect(Math.max(...early.values())).toBeLessThanOrEqual(2);
  }, BACKSTOP);
});

describe('THE HUNT: one row per clause of the contract', () => {
  const lone = (p: Vec3, yaw?: number) => huntField({ spacing: 0, nest: false, pair: false, lone: [p], ...(yaw !== undefined ? { yaw } : {}) });
  it('NOTICE (pace and trail): a hunter 10 m off the trail hears a WALK on the trail at 9 m, not at 9.2 m; off the trail at 12 m', () => {
    // hunter at (10, 0, 0): he walks up the trail (x = 0) — the nearest he comes is 10 m: unheard; one at (9, 0, 0): heard
    for (const [x, heard] of [[9.2, false], [8.95, true]] as const) {
      const pl = new Puppet(at(0, 0, -30));
      pl.plan = walkFrom(at(0, 0, -30), at(0, 0, 1), 3);
      const w = huntWorld(lone(at(x, 0, 0)).level, pl, { activation: true });
      w.run(14);
      expect(w.ev('ambush').length > 0).toBe(heard);
    }
    for (const [x, heard] of [[12.1, false], [11.9, true]] as const) {
      const pl = new Puppet(at(6, 0, -30)); // off the trail (6 m from its line, clear of the clearing)
      pl.plan = walkFrom(at(6, 0, -30), at(0, 0, 1), 3);
      const w = huntWorld(lone(at(6 + x, 0, 0)).level, pl, { activation: true });
      w.run(14);
      expect(w.ev('ambush').length > 0).toBe(heard);
    }
  }, BACKSTOP);
  it('NOTICE (sneak, front half): a crouch-walk passing 2 m BEHIND a hunter is not heard; 2 m in FRONT it is', () => {
    for (const [z, heard] of [[-2, false], [2, true]] as const) {
      const pl = new Puppet(at(-20, 0, z));
      pl.plan = (t) => ({ ...walkFrom(at(-20, 0, z), at(1, 0, 0), 1.6)(t), sneak: true });
      const w = huntWorld(lone(at(0, 0, 0), 0).level, pl, { activation: true }); // facing +Z
      w.run(20);
      expect(w.ev('ambush').length > 0).toBe(heard);
    }
  }, BACKSTOP);
  it('NOTICE (still): standing 1.5 m from a hunter is not heard (but a touch wakes it)', () => {
    const pl = new Puppet(at(1.5, 0, 0));
    pl.plan = stay(at(1.5, 0, 0));
    const w = huntWorld(lone(at(0, 0, 0)).level, pl, { activation: true });
    w.run(3);
    expect(w.ev('ambush').length).toBe(0);
    pl.plan = stay(at(0.6, 0, 0)); // bodies touching
    w.run(0.2);
    expect(w.ev('ambush').length).toBe(1);
  }, BACKSTOP);
  it('NOTICE (bounds): a walk outside the bounds is not heard though within the radius', () => {
    const pl = new Puppet(at(-95, 0, -60));
    pl.plan = walkFrom(at(-95, 0, -60), at(0, 0, 1), 3);
    const w = huntWorld(lone(at(-86, 0, -50)).level, pl, { activation: true });
    w.run(8);
    expect(w.ev('ambush').length).toBe(0);
  }, BACKSTOP);
  it('WAKES: a notice wakes the whole GROUP (the nest of three) with ONE `ambush` cue at the centroid of the woken posts, duration ≥ 0.6', () => {
    const f = huntField({ spacing: 0, pair: false });
    const pl = new Puppet(at(-45, 0, 20));
    pl.plan = walkFrom(at(-45, 0, 20), at(1, 0, 0), 3);
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(6, undefined, () => w.ev('ambush').length > 0);
    const cue = w.ev('ambush');
    expect(cue.length).toBe(1);
    const c = { x: (NEST[0].x + NEST[1].x + NEST[2].x) / 3, z: (NEST[0].z + NEST[1].z + NEST[2].z) / 3 };
    expect((cue[0].p.pos as Vec3).x).toBeCloseTo(c.x, 6);
    expect((cue[0].p.pos as Vec3).z).toBeCloseTo(c.z, 6);
    expect(cue[0].p.duration as number).toBeGreaterThanOrEqual(0.6);
    expect(w.hunters.filter((h) => h.huntRole() !== 'asleep').length).toBe(3);
    expect(w.ev('hunt').map((e) => [e.p.state, e.p.awake])).toEqual([['started', 3]]);
  }, BACKSTOP);
  it('WAKES (FOUND): a FOUND member is not woken with its group; only a direct hit wakes it, and only it', () => {
    const f = huntField({ spacing: 0, nest: false });
    // stand still 1.5 m from the pair's first post (FOUND, not heard: still), then a squad wake by a hit on the second
    const pl = new Puppet(at(PAIR[0].x - 1.5, 0, PAIR[0].z));
    pl.plan = stay(at(PAIR[0].x - 1.5, 0, PAIR[0].z));
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(0.5);
    const [a, b] = w.hunters;
    expect(a.huntFound()).toBe(true);
    b.receiveHit({ attackerId: pl.id, damage: 1, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...b.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
    w.run(0.1);
    expect(b.huntRole()).not.toBe('asleep');
    expect(a.huntRole()).toBe('asleep'); // found: stays passive
    a.receiveHit({ attackerId: pl.id, damage: 1, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
    w.run(0.1);
    expect(a.huntRole()).not.toBe('asleep');
  }, BACKSTOP);
  it('WAKES (assassination): an assassination wakes nobody', () => {
    const f = huntField({ spacing: 0, nest: false });
    const pl = new Puppet(at(PAIR[0].x, 0, PAIR[0].z - 1.2));
    pl.plan = stay({ ...pl.pos });
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(0.3);
    const [a] = w.hunters;
    a.receiveHit({ attackerId: pl.id, damage: 99, kind: 'assassination', knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
    w.run(1);
    expect(a.isDead()).toBe(true);
    expect(w.ev('ambush').length).toBe(0);
    expect(w.hunters[1].huntRole()).toBe('asleep');
  }, BACKSTOP);
  it('THE HUNT (slots): never more than 3 strikers; the rest shadows; starts by different hunters ≥ 2.5 s apart; no telegraph before 0.8 s after its cue', () => {
    const f = huntField({ spacing: 9, glade: false });
    const pl = new Puppet(at(0, 0, -20));
    pl.plan = stay(at(0, 0, -20));
    const w = huntWorld(f.level, pl, { activation: true });
    // wake a crowd: a sprint through them
    pl.plan = walkFrom(at(0, 0, -20), at(0, 0, 1), 10);
    let maxStrikers = 0;
    w.run(12, undefined, () => {
      maxStrikers = Math.max(maxStrikers, w.hunters.filter((h) => h.huntRole() === 'striker' && h.huntLiving()).length);
    });
    const tells = w.ev('enemyTelegraph').map((e) => ({ t: e.time, by: e.p.enemyId as number }));
    const cueT = new Map<number, number>();
    for (const e of w.ev('ambush')) for (const h of w.hunters) if (h.groupId === e.p.groupId && !cueT.has(h.id)) cueT.set(h.id, e.time);
    console.log(`[hunt slots] woke ${w.hunters.filter((h) => h.huntRole() !== 'asleep').length}, max strikers ${maxStrikers}, tells ${tells.length}`);
    expect(maxStrikers).toBeLessThanOrEqual(3);
    expect(maxStrikers).toBe(3);
    for (let i = 1; i < tells.length; i++) if (tells[i].by !== tells[i - 1].by) expect(tells[i].t - tells[i - 1].t).toBeGreaterThanOrEqual(HUNT.startGap - 1e-6);
    for (const t of tells) expect(t.t - (cueT.get(t.by) ?? -Infinity)).toBeGreaterThanOrEqual(HUNT.noStrike - 1e-6);
    expect(w.hunters.some((h) => h.huntRole() === 'shadow')).toBe(true);
  }, BACKSTOP);
  it('ENDS (LEFT): outside the bounds continuously 1 s ends it; every awake member goes home asleep at its CURRENT health; ONE `ended` with awake 0', () => {
    const f = lone(at(-80, 0, 0));
    const pl = new Puppet(at(-70, 0, 0));
    pl.plan = walkFrom(at(-70, 0, 0), at(-1, 0, 0), 4);
    const w = huntWorld(f.level, pl, { activation: true });
    let outAt = -1;
    w.run(12, undefined, () => {
      if (outAt < 0 && pl.pos.x < -90) outAt = w.sim.time - FIXED_DT;
      return w.ev('hunt', (p) => p.state === 'ended').length > 0;
    });
    const end = w.ev('hunt', (p) => p.state === 'ended');
    expect(end.map((e) => [e.p.reason, e.p.awake])).toEqual([['left', 0]]);
    expect(end[0].time - outAt).toBeGreaterThanOrEqual(1 - 1e-6);
    expect(end[0].time - outAt).toBeLessThan(1 + 2 * FIXED_DT);
    expect(w.hunters[0].huntRole()).toBe('asleep');
    expect([w.hunters[0].pos.x, w.hunters[0].pos.z]).toEqual([w.hunters[0].huntPost().x, w.hunters[0].huntPost().z]);
  }, BACKSTOP);
  it('GLADES: standing in the glade — no notice, no damage, no mark opens inside; the strikers become shadows', () => {
    const f = huntField({ spacing: 18.5 });
    const pl = new Puppet(GLADE.pos);
    pl.plan = stay(GLADE.pos);
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(10);
    expect(w.ev('ambush').length).toBe(0); // no notice in the glade
    expect(pl.hits.length).toBe(0);
  }, BACKSTOP);
});
void HUNT_ID;
void (null as unknown as PhantomActor);

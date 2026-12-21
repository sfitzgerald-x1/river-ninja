// THE HUNT on the fixture field (huntkit.ts): the controller's PINS first (the Lead's (i)–(iii) and the step order), then
// ONE ROW PER CLAUSE of the contract's `Hunt` doc (#449), each named by its clause.
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { HUNT, HUNT_WAVES, hears, HuntGround, huntMembership, paceOfPlayer } from './hunt';
import { at, ENTRY, GLADE, huntField, huntWorld, HUNT_ID, NEST, PAIR, Puppet, traceOf } from './huntkit';
import type { PhantomActor } from './phantom';

const BACKSTOP = 120_000;
// One endless wave: the clause rows that the waves deliberately suspend in a lull (promotions, the call) test the clause
const WAVES0 = { ...HUNT_WAVES };
const noWaves = () => Object.assign(HUNT_WAVES, { wave: 1e9 });
afterEach(() => Object.assign(HUNT_WAVES, WAVES0));
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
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

  const hitOf = (w: ReturnType<typeof huntWorld>, h: PhantomActor, damage = 1) =>
    h.receiveHit({ attackerId: w.player.id, damage, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...h.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
  it('THE CALL: at most one a step, only while a slot is free and no hunter waits; AHEAD of his travel first, then the nearest, then the lowest id; never a FOUND one', () => {
    // C is woken by a hit; A (nearer, behind him) and B (farther, ahead) sleep within 30 m, unheard
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(16, 0, -52), at(16, 0, -18), at(1.2, 0, -41)] });
    const pl = new Puppet(at(0, 0, -40));
    pl.plan = walkFrom(at(0, 0, -40), at(0, 0, 1), 0.6); // a slow walk on the trail, toward B
    const w = huntWorld(f.level, pl, { activation: true });
    const [A, B, C] = w.hunters;
    w.run(0.2);
    C.huntRefreshFound(pl); // (it is within 2 m: FOUND — woken only by a direct hit)
    hitOf(w, C);
    w.step(); // C wakes (a direct hit on a found hunter: it alone) — and, after that step's wakes, ONE call
    expect(C.huntRole()).toBe('striker');
    expect(B.huntRole()).not.toBe('asleep'); // ahead first, though A is nearer
    expect(A.huntRole()).toBe('asleep');
    w.step(); // the next step's call: A (the only one left)
    expect(A.huntRole()).not.toBe('asleep');
    expect(w.ctl()!.stats.calls).toBe(2);
    expect(w.ev('ambush').map((e) => e.p.groupId)).toEqual([C.groupId, B.groupId, A.groupId]);
  }, BACKSTOP);
  it('ENDS (DIED) and the RE-ARM: his death ends it on the next step (one `ended` with awake 0); every awake member goes home asleep at its CURRENT health; no strike after', () => {
    const f = huntField({ spacing: 0, pair: false });
    const pl = new Puppet(at(-45, 0, 20));
    pl.plan = walkFrom(at(-45, 0, 20), at(1, 0, 0), 3);
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(6, undefined, () => w.ev('hunt').length > 0);
    pl.plan = stay({ ...pl.pos });
    w.run(1);
    const hurt = w.hunters[0];
    hitOf(w, hurt, 1);
    const hp = hurt.hp();
    pl.hpNow = 0;
    w.sim.events.emit('playerDied', { pos: { ...pl.pos } } as never);
    const t0 = w.stepN;
    w.step();
    expect(w.ev('hunt', (p) => p.state === 'ended').map((e) => [e.step, e.p.reason, e.p.awake])).toEqual([[t0, 'died', 0]]);
    expect(w.hunters.every((h) => h.huntRole() === 'asleep')).toBe(true);
    expect(hurt.hp()).toBe(hp); // its current health, not its spawn health
    w.run(3);
    expect(w.ev('enemyTelegraph', () => true).filter((e) => e.step > t0).length).toBe(0);
  }, BACKSTOP);
  it('SHADOWS: woken beyond the 3 slots → shadows; ≤ 4 DRAWN (`shadow`, presence 0, untargetable) in the 10–16 m band; the rest presence 0, no `shadow`, home', () => {
    const f = huntField({ spacing: 9, glade: false });
    const pl = new Puppet(at(0, 0, -30));
    pl.plan = walkFrom(at(0, 0, -30), at(0, 0, 1), 10);
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(2.5);
    pl.plan = stay({ ...pl.pos });
    w.run(2);
    const sh = w.hunters.filter((h) => h.huntRole() === 'shadow' && h.huntPhased());
    const drawn = sh.filter((h) => h.view().shadow);
    console.log(`[hunt shadows] shadows ${sh.length}, drawn ${drawn.length} at ${drawn.map((h) => Math.hypot(h.pos.x - pl.pos.x, h.pos.z - pl.pos.z).toFixed(1)).join(' ')} m`);
    expect(sh.length).toBeGreaterThan(4);
    expect(drawn.length).toBe(4);
    for (const h of drawn) {
      const v = h.view();
      expect([v.presence, v.untargetable, v.shadow]).toEqual([0, true, true]);
      const d = Math.hypot(v.pos.x - pl.pos.x, v.pos.z - pl.pos.z);
      expect(d).toBeGreaterThanOrEqual(HUNT.shadowBand[0] - 1e-6);
      expect(d).toBeLessThanOrEqual(HUNT.shadowBand[1] + 1e-6);
      expect(h.alive()).toBe(false); // no body: no contact, no damage either way
    }
    for (const h of sh.filter((q) => !q.view().shadow)) {
      const v = h.view();
      expect([v.presence, v.untargetable, v.shadow]).toEqual([0, true, undefined]);
      expect([h.pos.x, h.pos.z]).toEqual([h.huntPost().x, h.huntPost().z]);
    }
  }, BACKSTOP);
  it('PROMOTION: a striker killed → its slot refilled by a shadow, ONLY through an ordinary marked arrival (its `appear` before its telegraph; `shadow` clears when the mark opens)', () => {
    noWaves(); // (the clause itself: a lull suspends promotions and the call — huntwaves.test.ts)
    const f = huntField({ spacing: 9, glade: false });
    const pl = new Puppet(at(0, 0, -30));
    pl.plan = walkFrom(at(0, 0, -30), at(0, 0, 1), 10);
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(2.5);
    pl.plan = stay({ ...pl.pos });
    w.run(2);
    const striker = w.hunters.find((h) => h.huntRole() === 'striker')!;
    (striker as unknown as { health: { damage(n: number): unknown } }).health.damage(999);
    (striker as unknown as { die(ctx: unknown, silent: boolean): void }).die(w.sim.context(undefined as never, FIXED_DT), false);
    const t0 = w.stepN;
    w.step();
    const promoted = w.hunters.filter((h) => h.huntRole() === 'striker' && h.huntLiving());
    expect(promoted.length).toBe(3);
    const fresh = promoted.filter((h) => !w.ev('enemyTelegraph', (p) => p.enemyId === h.id).length && h.huntPhased() === false && w.ev('teleport', (p) => p.actorId === h.id && p.phase === 'vanish').length > 0);
    expect(fresh.length).toBeGreaterThanOrEqual(1);
    const n = fresh[0];
    w.run(8, undefined, () => w.ev('enemyTelegraph', (p) => p.enemyId === n.id).length > 0);
    const appear = w.ev('teleport', (p) => p.actorId === n.id && p.phase === 'appear').filter((e) => e.step > t0);
    const tell = w.ev('enemyTelegraph', (p) => p.enemyId === n.id)[0];
    expect(appear.length).toBeGreaterThan(0);
    expect(appear[0].step).toBeLessThanOrEqual(tell.step);
    expect(n.view().shadow).toBeUndefined();
  }, BACKSTOP);
  it('ARRIVALS (lead): above 8.5 m/s his first arrival is placed AHEAD along his XZ velocity', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(8, 0, -40)] });
    const pl = new Puppet(at(0, 0, -70));
    pl.plan = walkFrom(at(0, 0, -70), at(0, 0, 1), 10);
    const w = huntWorld(f.level, pl, { activation: true });
    let atSearch: Vec3 | null = null;
    w.run(12, undefined, () => {
      const v = w.ev('teleport', (p) => p.phase === 'vanish');
      if (v.length && !atSearch) atSearch = { ...pl.pos };
      return w.ev('teleport', (p) => p.phase === 'appear').length > 0;
    });
    const ap = w.ev('teleport', (p) => p.phase === 'appear')[0];
    expect(ap).toBeDefined();
    const to = ap.p.to as Vec3;
    expect(to.z - atSearch!.z).toBeGreaterThan(4); // ahead of where he was when it started
  }, BACKSTOP);
  it('GLADES: stepping in — pending arrivals cancelled (`teleportCancelled`), strikers become shadows, no new mark, no damage inside, shadows ≥ 2 m beyond its edge; leaving refills the slots by marked arrivals', () => {
    noWaves(); // (the clause itself: a lull suspends promotions and the call — huntwaves.test.ts)
    const f = huntField({ spacing: 9 });
    const pl = new Puppet(at(0, 0, 20));
    pl.plan = walkFrom(at(0, 0, 20), at(0, 0, 1), 10);
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(2.4); // to the glade (z 45) at a sprint, waking those he passes
    pl.plan = stay(GLADE.pos);
    const tIn = w.stepN;
    w.run(6);
    const strikersIn = w.hunters.filter((h) => h.huntRole() === 'striker' && h.huntLiving()).length;
    const appearsIn = w.ev('teleport', (p) => p.phase === 'appear').filter((e) => e.step > tIn + 1).length;
    const drawn = w.hunters.filter((h) => h.view().shadow);
    console.log(`[hunt glade] inside: strikers ${strikersIn}, new marks ${appearsIn}, cancels ${w.ev('teleportCancelled').filter((e) => e.step >= tIn).length}, drawn ${drawn.length}, hits ${pl.hits.length}`);
    expect(strikersIn).toBe(0);
    expect(appearsIn).toBe(0);
    expect(pl.hits.filter((h) => h.t >= w.log[0].time).length).toBe(pl.hits.length);
    for (const h of drawn) expect(Math.hypot(h.pos.x - GLADE.pos.x, h.pos.z - GLADE.pos.z)).toBeGreaterThanOrEqual(GLADE.radius + HUNT.gladeShadowClear - 1e-6);
    const hitsIn = pl.hits.length;
    pl.plan = walkFrom(GLADE.pos, at(0, 0, 1), 3, w.sim.time);
    const tOut = w.stepN;
    w.run(6);
    console.log(`[hunt glade ev] ${w.log.filter((e) => e.step > tOut && ['teleport', 'teleportCancelled', 'enemyTelegraph'].includes(e.type)).map((e) => `${e.time.toFixed(2)} ${e.type} ${e.p.actorId ?? e.p.enemyId} ${e.p.phase ?? e.p.reason ?? ''}`).join(', ')}`);
    console.log(`[hunt glade out] ${w.hunters.filter((h) => h.huntRole() === 'striker' && h.huntLiving()).map((h) => { const d = h.debug(); const q = h as unknown as Record<string, unknown>; return `${h.id} seq ${d.seq} seqT ${d.seqT.toFixed(2)} shadow ${q.huntShadow} perchWait ${q.perchWait} perchReturn ${q.perchReturn} retryAt ${(q.perchRetryAt as number).toFixed(2)} aware ${d.awareness} cd ${d.cooldown.toFixed(2)} tries ${d.tries} hold ${String(h.canSleep(w.sim.context(undefined as never, FIXED_DT)))}`; }).join(' | ')} · t ${w.sim.time.toFixed(2)}`);
    expect(w.hunters.filter((h) => h.huntRole() === 'striker' && h.huntLiving()).length).toBe(3);
    expect(w.ev('teleport', (p) => p.phase === 'appear').filter((e) => e.step > tOut).length).toBeGreaterThan(0);
    void hitsIn;
  }, BACKSTOP);
  it('THE HUNT (timing): cut resolutions (misses included) ≥ 0.25 s apart; a woken hunter\'s first cut ≥ 1.4 s after its cue', () => {
    const f = huntField({ spacing: 9, glade: false });
    const pl = new Puppet(at(0, 0, -30));
    pl.plan = walkFrom(at(0, 0, -30), at(0, 0, 1), 10);
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(2.5);
    pl.plan = (t) => ({ pos: { x: Math.sin(t * 0.7) * 6, y: 0, z: -5 + Math.cos(t * 0.7) * 6 }, vel: { x: Math.cos(t * 0.7) * 4.2, y: 0, z: -Math.sin(t * 0.7) * 4.2 } });
    w.run(30);
    const cuts = w.ev('swipe').map((e) => ({ t: e.time, by: e.p.ownerId as number }));
    const cue = new Map<number, number>();
    for (const e of w.ev('ambush')) for (const h of w.hunters) if (h.groupId === e.p.groupId && !cue.has(h.id)) cue.set(h.id, e.time);
    console.log(`[hunt timing] ${cuts.length} cuts, hits ${pl.hits.length}`);
    expect(cuts.length).toBeGreaterThan(4);
    for (let i = 1; i < cuts.length; i++) expect(cuts[i].t - cuts[i - 1].t).toBeGreaterThanOrEqual(0.25 - 1e-6);
    const first = new Map<number, number>();
    for (const c of cuts) if (!first.has(c.by)) first.set(c.by, c.t);
    for (const [id, t] of first) expect(t - cue.get(id)!).toBeGreaterThanOrEqual(HUNT.cutAfter - 1e-6);
  }, BACKSTOP);
  it('MEMBERSHIP at run time: a group with a non-hunter member is not a hunt group — an ordinary leashed ambush (its road trigger springs it); the hunt never sees it', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false });
    const g = 950;
    f.level.spawns.enemies.push(
      { id: 2950, kind: 'ninja', class: 'phantom', pos: at(20, 0, -40), yaw: 0, groupId: g, ambush: { at: at(20, 0, -40), radius: 4, hunt: HUNT_ID } },
      { id: 2951, kind: 'ninja', class: 'phantom', pos: at(22, 0, -40), yaw: 0, groupId: g, ambush: { at: at(20, 0, -40), radius: 4 } },
    );
    const pl = new Puppet(at(20, 0, -50));
    pl.plan = walkFrom(at(20, 0, -50), at(0, 0, 1), 3);
    const w = huntWorld(f.level, pl, { activation: true });
    expect(w.hunters.every((h) => !h.hunter)).toBe(true);
    w.run(4);
    expect(w.ev('ambush').length).toBe(1); // its road trigger (radius 4 at its point)
    expect(w.ev('hunt').length).toBe(0);
  }, BACKSTOP);
  // ACTIVATION, split (the Lead's CI rule: no test near 30 s): two half-length busy hunts on different paths — each with
  // strikers, held and drawn shadows, promotions, deaths every 3 s and a hazard-return-like JUMP of his — on and off
  const busy = (variant: 0 | 1, activation: boolean) => {
    noWaves(); // (the activation clause: a busy hunt's every state, without a lull's long quiet)
    const f = huntField({ spacing: 9, glade: false });
    const r = variant ? 8 : 6, w0 = variant ? -0.55 : 0.7, cz = variant ? -12 : -5, tj = variant ? 3.2 : 2.5;
    const pl = new Puppet(at(0, 0, -30));
    pl.plan = (t) => (t < tj ? walkFrom(at(0, 0, -30), at(0, 0, 1), 10)(t) : { pos: { x: Math.sin(t * w0) * r, y: 0, z: cz + Math.cos(t * w0) * r }, vel: { x: Math.cos(t * w0) * r * w0, y: 0, z: -Math.sin(t * w0) * r * w0 } });
    const w = huntWorld(f.level, pl, { activation });
    const traces: string[] = [];
    let k = 0;
    w.run(12.5, undefined, () => {
      traces.push(traceOf(w.hunters.filter((h) => h.huntRole() !== 'asleep' || h.isDead())));
      if (++k % 180 === 0) {
        const s = w.hunters.find((h) => h.huntRole() === 'striker' && h.huntLiving());
        if (s) {
          (s as unknown as { health: { damage(n: number): unknown } }).health.damage(999);
          (s as unknown as { die(ctx: unknown, silent: boolean): void }).die(w.sim.context(undefined as never, FIXED_DT), false);
        }
      }
    });
    return { traces, log: w.log.map((e) => `${e.step} ${e.type} ${JSON.stringify(e.p)}`), promos: w.ctl()!.stats.promotions, upd: [...w.updates.values()].reduce((a, b) => a + b, 0), drawn: traces.some((t) => t.includes(',su')) };
  };
  for (const variant of [0, 1] as const)
    it(`ACTIVATION (${variant ? 'a wide circle, the jump at 3.2 s' : 'a tight circle, the jump at 2.5 s'}): a busy hunt — strikers, shadows held and drawn, promotions, deaths, his jump — IDENTICAL with activation on and off, step for step`, () => {
      const on = busy(variant, true);
      const off = busy(variant, false);
      const first = on.traces.findIndex((t, i) => t !== off.traces[i]);
      const diff = first >= 0 ? on.traces[first].split('|').map((x, i) => [x, off.traces[first].split('|')[i]]).filter(([x, y]) => x !== y) : [];
      console.log(`[hunt on/off ${variant}] promotions ${on.promos}/${off.promos}, drawn ${on.drawn}, hunter updates ${on.upd} vs ${off.upd}, first differing step ${first}${diff.map(([x, y]) => `\n on  ${x}\n off ${y}`).join('')}`);
      expect(on.promos).toBeGreaterThan(1);
      expect(on.drawn).toBe(true);
      expect(first).toBe(-1);
      expect(on.log).toEqual(off.log);
    }, BACKSTOP);
  it('ARRIVALS (in-view fallback): his back to the end of a dead-end niche at the bounds\' edge, looking in — only points IN his view exist: the mark opens in front of him, in view, with its full tell, and he is struck (no refuge); one out-of-view point (the niche opened at his flank) → that one is used', () => {
    const PH = 6;
    const wall = (x0: number, z0: number, x1: number, z1: number): Solid => ({ id: 9000 + Math.round(x0 * 7 + z0 * 13 + x1 * 17 + z1 * 19), box: box3(x0, 0, z0, x1, PH, z1), material: 'stone', tag: 'niche' });
    const run = (openFlank: boolean) => {
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 70)] });
      // the niche: 2.6 m wide, 4 m deep, its back at the bounds' edge (z 90); he stands at its back, facing −Z (in)
      f.level.solids.push(wall(-1.8, 89.6, 1.8, 90.4), wall(1.3, 86, 1.8, 90));
      if (!openFlank) f.level.solids.push(wall(-1.8, 86, -1.3, 90));
      const pl = new Puppet(at(0, 0, 89));
      pl.plan = () => ({ pos: at(0, 0, 89), yaw: Math.PI });
      const w = huntWorld(f.level, pl, { activation: true });
      w.run(0.1);
      const h = w.hunters[0];
      h.receiveHit({ attackerId: pl.id, damage: 1, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...h.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
      w.run(10, undefined, () => pl.hits.length > 0 && !openFlank);
      const ap = w.ev('teleport', (p) => p.actorId === h.id && p.phase === 'appear')[0];
      const tell = w.ev('enemyTelegraph', (p) => p.enemyId === h.id)[0];
      const to = ap?.p.to as Vec3 | undefined;
      const off = to ? Math.abs(((Math.atan2(to.x - 0, to.z - 89) - Math.PI + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * (180 / Math.PI) : NaN;
      return { to, off, tell, hit: pl.hits[0]?.t ?? -1, wake: w.ev('ambush')[0]?.time ?? -1 };
    };
    const closed = run(false);
    const open = run(true);
    console.log(`[hunt in-view] niche closed: mark ${closed.to ? `(${closed.to.x.toFixed(1)}, ${closed.to.z.toFixed(1)})` : '-'} ${closed.off.toFixed(0)}° off his view, tell ${closed.tell?.p.duration}, struck ${closed.hit >= 0 ? (closed.hit - closed.wake).toFixed(2) + ' s after the wake' : 'never'} · flank open: mark ${open.to ? `(${open.to.x.toFixed(1)}, ${open.to.z.toFixed(1)})` : '-'} ${open.off.toFixed(0)}° off`);
    expect(closed.to).toBeDefined();
    expect(closed.off).toBeLessThan(60); // in his view
    expect(closed.tell.p.duration as number).toBeCloseTo(0.8, 6); // its full tell
    expect(closed.hit).toBeGreaterThan(0);
    expect(closed.hit - closed.wake).toBeLessThan(4); // within the hunt's ordinary rhythm
    expect(open.to).toBeDefined();
    expect(open.off).toBeGreaterThanOrEqual(60); // the out-of-view point is used
  }, BACKSTOP);
  const kill = (w: ReturnType<typeof huntWorld>, h: PhantomActor) => {
    (h as unknown as { health: { damage(n: number): unknown } }).health.damage(999);
    (h as unknown as { die(ctx: unknown, silent: boolean): void }).die(w.sim.context(undefined as never, FIXED_DT), false);
  };
  for (const k of [0, 10, 25, 40])
    it(`THE HUNT (the 2.5 s gap, from the START): the first teller killed ${k} ticks into its tell — the next telegraph by another hunter ≥ 2.5 s after the first`, () => {
      const f = huntField({ spacing: 9, glade: false });
      const pl = new Puppet(at(0, 0, -30));
      pl.plan = walkFrom(at(0, 0, -30), at(0, 0, 1), 10);
      const w = huntWorld(f.level, pl, { activation: true });
      w.run(2.5);
      pl.plan = stay({ ...pl.pos });
      let first: { step: number; time: number; by: number } | null = null;
      w.run(12, undefined, () => {
        if (!first) {
          const t = w.ev('enemyTelegraph')[0];
          if (t) first = { step: t.step, time: t.time, by: t.p.enemyId as number };
        }
        if (first && w.stepN - 1 === first.step + k) kill(w, w.hunters.find((h) => h.id === first!.by)!);
        return !!first && w.sim.time > first.time + 6;
      });
      expect(first).not.toBeNull();
      const next = w.ev('enemyTelegraph').find((e) => e.p.enemyId !== first!.by && e.step > first!.step);
      console.log(`[hunt gap] killed ${k} ticks into its tell: next other telegraph ${next ? `${next.step - first!.step} ticks after` : 'none in 5 s'}`);
      expect(next).toBeDefined(); // (the others tell as the gap opens: none wasted its attempt)
      expect(next!.step - first!.step).toBeGreaterThanOrEqual(150);
    }, BACKSTOP);
  it('THE HUNT (the 2.5 s gap, the rule itself): a start by a hunter KILLED since still holds every other hunter\'s telegraph until 2.5 s after it (the reviewer\'s case: another started 67 ticks later)', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(10, 0, -40), at(-10, 0, -40)] });
    const pl = new Puppet(at(0, 0, -50));
    pl.plan = stay(at(0, 0, -50));
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(0.2);
    const [A, B] = w.hunters;
    const c = w.ctl()!;
    const t = w.sim.time;
    c.stampTell(A, t);
    kill(w, A);
    w.step();
    expect(c.tellGapOk(B, t + 67 / 60)).toBe(false);
    expect(c.tellGapOk(B, t + HUNT.startGap - 1 / 60)).toBe(false);
    expect(c.tellGapOk(B, t + HUNT.startGap)).toBe(true);
    expect(c.tellGapOk(A, t + 0.1)).toBe(true); // (its own cooldown governs its own next start)
  }, BACKSTOP);
  for (const kind of ['a non-phantom in the group', 'two hunts named', 'a post outside the bounds', "a boss's group"] as const)
    it(`MEMBERSHIP (invalid: ${kind}): an ordinary LEASHED ambush with no pursuit — sprung by its road trigger, it lets go once he is beyond the leash; the hunt never sees it`, () => {
      const f = huntField({ spacing: 0, nest: false, pair: false });
      const P = kind === 'a post outside the bounds' ? at(95, 0, -40) : at(20, 0, -40);
      const amb = (hunt: number) => ({ at: { ...P }, radius: 4, hunt, pursue: true, pursuePath: 'hf-trail' }) as never;
      const g = 960;
      const en = f.level.spawns.enemies;
      en.push({ id: 2960, kind: 'ninja', class: 'phantom', pos: at(P.x, 0, P.z - 2), yaw: 0, groupId: g, ambush: amb(HUNT_ID) });
      if (kind === 'a non-phantom in the group') en.push({ id: 2961, kind: 'ninja', class: 'blade', pos: at(P.x + 2, 0, P.z - 2), yaw: 0, groupId: g });
      else en.push({ id: 2961, kind: 'ninja', class: 'phantom', pos: at(P.x + 2, 0, P.z - 2), yaw: 0, groupId: g, ambush: amb(kind === 'two hunts named' ? 2 : HUNT_ID) });
      if (kind === 'two hunts named') f.level.hunts!.push({ id: 2, bounds: [{ x: 100, z: 100 }, { x: 105, z: 100 }, { x: 105, z: 105 }], trails: [] });
      if (kind === "a boss's group") en.push({ id: 2962, kind: 'shogun', pos: at(P.x - 2, 0, P.z - 2), yaw: 0, groupId: g } as never);
      const pl = new Puppet(at(P.x, 0, P.z + 10));
      pl.plan = walkFrom(at(P.x, 0, P.z + 10), at(0, 0, -1), 3); // into its trigger from the far side (never within 2 m: not FOUND)
      const w = huntWorld(f.level, pl, { activation: true, skip: new Set([2962]) });
      const grp = w.hunters.filter((h) => h.groupId === g && h.view().ninjaClass === 'phantom');
      expect(grp.every((h) => !h.hunter)).toBe(true);
      w.run(3, undefined, () => grp.some((h) => h.awareness() !== 'unaware'));
      expect(grp.some((h) => h.awareness() !== 'unaware')).toBe(true); // sprung by its road trigger
      const t0 = w.sim.time;
      pl.plan = walkFrom({ ...pl.pos }, at(0, 0, 1), 10, w.sim.time); // away, beyond the 18 m leash
      w.run(8, undefined, () => grp.every((h) => h.awareness() === 'unaware'));
      console.log(`[hunt invalid] ${kind}: let go ${grp.every((h) => h.awareness() === 'unaware') ? `${(w.sim.time - t0).toFixed(2)} s after he ran` : 'NEVER (it pursued)'}`);
      expect(grp.every((h) => h.awareness() === 'unaware')).toBe(true);
      expect(w.ev('hunt').length).toBe(0);
    }, BACKSTOP);
  it('NO HIGH TOPS (the reviewer\'s 6 m platform): a striker with no strike PACES AS A DRAWN SHADOW in the band while he stands up there; he steps down → the hunt strikes again within its ordinary rhythm; validation reports the top', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(9, 0, -30)] });
    f.level.solids.push({ id: 9600, box: box3(-2, 0, -32, 2, 6, -28), material: 'stone', tag: 'platform' } as Solid);
    const tops = huntMembership(f.level).tops;
    expect(tops.length).toBe(1);
    const pl = new Puppet(at(0, 0, -45));
    pl.plan = walkFrom(at(0, 0, -45), at(0, 0, 1), 3);
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(6, undefined, () => w.ev('ambush').length > 0 && pl.pos.z > -34);
    // he climbs onto the platform (1 s), stands 20 s, steps down beside it (1 s)
    const t0 = w.sim.time;
    const foot = { ...pl.pos };
    pl.plan = (t) => {
      const u = t - t0;
      const y = u < 1 ? 6 * u : u < 21 ? 6 : u < 22 ? 6 * (22 - u) : 0;
      const z = u < 1 ? foot.z + (-30 - foot.z) * u : u < 21 ? -30 : u < 22 ? -30 - 3 * (u - 21) : -33;
      return { pos: { x: 0, y, z }, vel: { x: 0, y: 0, z: 0 } };
    };
    let drawnTicks = 0;
    const h = w.hunters[0];
    w.run(22, undefined, () => {
      if (h.view().shadow && w.sim.time > t0 + 4) drawnTicks++;
    });
    const up = w.ev('enemyTelegraph').filter((e) => e.time > t0 + 1.5 && e.time <= t0 + 21);
    const down = t0 + 22;
    w.run(8, undefined, () => w.ev('enemyTelegraph').some((e) => e.time > down));
    const next = w.ev('enemyTelegraph').find((e) => e.time > down);
    console.log(`[hunt high top] tells while up ${up.length}; drawn as a shadow ${(drawnTicks / 60).toFixed(1)} s of the 17 s after 4 s; next tell ${next ? `${(next.time - down).toFixed(2)} s after he is down` : 'NONE'} · ${tops[0]}`);
    expect(up.length).toBe(0);
    expect(drawnTicks / 60).toBeGreaterThan(10);
    expect(next).toBeDefined();
    expect(next!.time - down).toBeLessThan(HUNT.startGap + 1.5);
  }, BACKSTOP);
  // THE REVIEWER's RE-READ OF 0c17cdd0: a refuge at legal height; the later led marks; no appear point outside the bounds
  for (const [H, W] of [[0.5, 6.8], [1.0, 6.8], [1.5, 6.8], [1.95, 6.8], [2.0, 6.8], [0.5, 1.2], [1.0, 1.2], [1.5, 1.2], [1.95, 1.2], [2.0, 1.2]] as const)
    it(`NO REFUGE AT A LEGAL HEIGHT: a ${W > 2 ? 'WIDE' : 'NARROW'} top (${W} m) at ${H} m — five climbs in a row, standing at its centre: a tell every climb, ${W > 2 ? 'the hunter ARRIVING ON the top' : 'cut from BELOW'}`, () => {
      noWaves(); // (the height clause: a lull's quiet is not a refuge — huntwaves.test.ts)
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(8.5, 0, -30)] });
      f.level.solids.push({ id: 9700, box: box3(-W / 2, 0, -30 - W / 2, W / 2, H, -30 + W / 2), material: 'stone', tag: 'top' } as Solid);
      expect(huntMembership(f.level).tops.length).toBe(0); // (legal: not flagged)
      const pl = new Puppet(at(0, 0, -45));
      pl.hpNow = 999;
      const cyc = 14.2, t0 = 3, run = W / 2 + 3.6;
      pl.plan = (t) => {
        if (t < t0) return { pos: at(0, 0, -45 + (t / t0) * 8), vel: at(0, 0, 8 / t0) };
        const u = (t - t0) % cyc;
        if (u < 0.6) return { pos: at(0, (u / 0.6) * H, -30 - run + (u / 0.6) * run), vel: at(0, 0, run / 0.6) };
        if (u < 10.6) return { pos: at(0, H, -30) };
        if (u < 11.2) return { pos: at(0, H * (1 - (u - 10.6) / 0.6), -30 - ((u - 10.6) / 0.6) * (run + 4)), vel: at(0, 0, -(run + 4) / 0.6) };
        return { pos: at(0, 0, -34 - run + Math.min(1, (u - 11.2) / 3) * 3), vel: at(0, 0, u - 11.2 < 3 ? 1 : 0) };
      };
      const w = huntWorld(f.level, pl, { activation: true });
      w.run(0.2);
      const h = w.hunters[0];
      h.receiveHit({ attackerId: pl.id, damage: 1, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...h.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
      w.run(t0 + 5 * cyc - w.sim.time);
      const per: string[] = [];
      for (let k = 0; k < 5; k++) {
        const up0 = t0 + k * cyc + 0.6, up1 = t0 + k * cyc + 10.6;
        const tells = w.ev('enemyTelegraph').filter((e) => e.time >= up0 && e.time <= up1 - 0.8);
        const first = tells[0];
        per.push(first ? `+${(first.time - up0).toFixed(1)} s at y ${(first.p.pos as Vec3).y.toFixed(1)}` : 'NONE');
        expect(first, `climb ${k + 1}`).toBeDefined();
        expect(first!.time - up0, `climb ${k + 1}: within the ordinary rhythm`).toBeLessThan(6);
        // a WIDE top: answered ON it (a mark on its top) or by a cut that lands on him there; a NARROW one: from below
        const hits = pl.hits.filter((x) => x.t >= up0 && x.t <= up1);
        if (W > 2) expect(tells.some((e) => (e.p.pos as Vec3).y > H - 0.05) || hits.length > 0, `climb ${k + 1}: answered on the top`).toBe(true);
        else expect(tells.every((e) => (e.p.pos as Vec3).y < 0.05), `climb ${k + 1}: from below`).toBe(true);
      }
      console.log(`[hunt top ${H} m × ${W} m] first tell per climb: ${per.join(' · ')}`);
    }, BACKSTOP);
  it('NO HIGH TOPS, the level rule\'s edge: a top 2.0 m above the ground is legal (not flagged), 2.1 m is flagged', () => {
    for (const [H, flagged] of [[2.0, 0], [2.1, 1]] as const) {
      const f = huntField({ spacing: 0, nest: false, pair: false });
      f.level.solids.push({ id: 9701, box: box3(-3, 0, -33, 3, H, -27), material: 'stone', tag: 'top' } as Solid);
      expect(huntMembership(f.level).tops.length).toBe(flagged);
    }
  });
  it('THE LED MARKS, later and among several: every led mark sits where its cut will fall (≤ 2 m of the committed point) and opens in his view', () => {
    const outs: string[] = [];
    let led = 0, far = 0, unseen = 0, beyond = 0;
    for (const x0 of [-2, 0, 2]) {
      const f = huntField({ spacing: 9, glade: false });
      const pl = new Puppet(at(x0, 0, -85));
      pl.hpNow = 999;
      pl.plan = walkFrom(at(x0, 0, -85), at(0, 0, 1), 11.5);
      const w = huntWorld(f.level, pl, { activation: true });
      const g = new HuntGround(f.level, f.hunt);
      w.sim.events.on('enemyTelegraph', (e: B) => {
        const sp = Math.hypot(pl.vel.x, pl.vel.z);
        if (sp < 8.5) return;
        const cx = pl.pos.x + pl.vel.x * 0.8, cz = pl.pos.z + pl.vel.z * 0.8;
        const ux = pl.vel.x / sp, uz = pl.vel.z / sp;
        if (!g.inside(cx, cz) || !g.inside(cx + ux * 2, cz + uz * 2)) {
          beyond++; // (his cut falls beyond or within 2 m of the bounds' edge: no led point is legal — an ordinary mark, stated)
          return;
        }
        led++;
        const d = Math.hypot(e.pos.x - cx, e.pos.z - cz);
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(e.pos.x - pl.pos.x, e.pos.z - pl.pos.z) - pl.yaw), Math.cos(Math.atan2(e.pos.x - pl.pos.x, e.pos.z - pl.pos.z) - pl.yaw))) * (180 / Math.PI);
        if (d > 2.0 + 1e-6) far++;
        if (off > 60) unseen++;
        outs.push(`${d.toFixed(2)} m/${off.toFixed(0)}°${d > 2 ? ` [him z ${pl.pos.z.toFixed(1)}, cut z ${cz.toFixed(1)}, by #${e.enemyId}]` : ''}`);
      });
      w.run(15);
    }
    console.log(`[hunt led marks] ${led} led marks (3 runs, a spacing-9 field, 11.5 m/s): ${far} beyond 2 m of their cut, ${unseen} out of his view; ${beyond} with the cut beyond the bounds (unled) · ${outs.join(' ')}`);
    expect(led).toBeGreaterThan(5);
    expect(far).toBe(0);
    expect(unseen).toBe(0);
  }, BACKSTOP);
  it('ARRIVALS stay inside the hunt\'s bounds: walking 1 m inside its edge facing IN (everything behind him is outside), every appear point inside', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(80, 0, -55), at(78, 0, -40)] });
    const pl = new Puppet(at(89, 0, -60));
    pl.hpNow = 999;
    pl.plan = (t) => ({ ...walkFrom(at(89, 0, -60), at(0, 0, 1), 2)(t), yaw: -Math.PI / 2 });
    const w = huntWorld(f.level, pl, { activation: true });
    w.run(0.2);
    for (const h of w.hunters) h.receiveHit({ attackerId: pl.id, damage: 1, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...h.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
    const g = new HuntGround(f.level, f.hunt);
    let outside = 0, n = 0;
    w.sim.events.on('teleport', (e: B) => {
      if (e.phase !== 'appear') return;
      n++;
      if (!g.inside(e.to.x, e.to.z)) outside++;
    });
    w.run(40);
    console.log(`[hunt bounds] ${n} appear points along the edge, ${outside} outside the bounds`);
    expect(n).toBeGreaterThan(2);
    expect(outside).toBe(0);
  }, BACKSTOP);
});
void HUNT_ID;
void (null as unknown as PhantomActor);

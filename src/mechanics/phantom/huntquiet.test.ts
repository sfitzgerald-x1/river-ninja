// QUIET PLACES OF A HUNT (the contract's `Hunt.quiet`, HUNT_QUIET; the Mechanics Lead): disks that bind the hunters only. No strike opens
// or lands there while he is inside, no hunter arrives or stays there; a hit of his from inside makes a survivor vanish and stay away, and it comes
// back without what that hit took (the Mechanics Lead: it buys the hunter's flight, no more); one that kills stands.
// Not a glade: no truce. One row per clause; each says what it would show without the rule.
import { afterEach, describe, expect, it } from 'vitest';
import type { Hunt, SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { denseDepth } from '../shared/growth';
import { COMBAT, MOVE } from '../shared/tuning';
import { HUNT, HUNT_QUIET, HUNT_WAVES, huntMembership } from './hunt';
import { at, GLADE, huntField, huntWorld, huntWorldReal, Puppet, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Quiet = NonNullable<Hunt['quiet']>;
type Where = { pos: Vec3; vel?: Vec3 };
const T = 120_000, W0 = { ...HUNT_WAVES }, POUCH = COMBAT.shurikenMax;
afterEach(() => {
  Object.assign(HUNT_WAVES, W0);
  (COMBAT as B).shurikenMax = POUCH;
});
/** the 10 m place; he stands on the trail south of it (its edge there: z −10) */
const PLACE: Quiet = [{ pos: at(0, 0, 0), radius: 10 }];
const within = (q: { x: number; z: number }, d = PLACE[0]) => Math.hypot(q.x - d.pos.x, q.z - d.pos.z) <= d.radius;
const s = (q: number | undefined) => (q === undefined ? '-' : q.toFixed(2));
/** one endless wave: no lull of its own keeps the hunters off */
const endless = () => Object.assign(HUNT_WAVES, { wave: 1e9 });

/** A hunt of lone hunters round a puppet: every warning and cut, where he was then. `act` runs inside his own update. */
function hunted(o: { quiet?: Quiet; posts: Vec3[]; plan: (t: number) => Where; seconds: number; activation?: boolean; act?: (c: SimContext, w: B, pl: B) => void; each?: (w: B, pl: B) => void }) {
  const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: o.posts });
  if (o.quiet) f.hunt.quiet = o.quiet;
  const pl = new Puppet(o.plan(0).pos) as B;
  Object.assign(pl, { hpNow: 9999, plan: o.plan });
  const w = huntWorld(f.level, pl, { activation: o.activation ?? true }) as B, up = pl.update.bind(pl);
  pl.update = (c: SimContext) => {
    up(c);
    o.act?.(c, w, pl);
  };
  const tells: { t: number; by: number; heIn: boolean }[] = [], cuts: { t: number; by: number; pos: Vec3 }[] = [];
  w.sim.events.on('enemyTelegraph', (e: B) => tells.push({ t: w.sim.time, by: e.enemyId, heIn: within(pl.pos) }));
  w.sim.events.on('swipe', (e: B) => e.ownerId !== pl.id && cuts.push({ t: w.sim.time, by: e.ownerId, pos: { ...e.pos } }));
  w.run(o.seconds, undefined, () => o.each?.(w, pl));
  return { w, pl, tells, cuts };
}
/** his shuriken at `h`, landing now, with no projectile of its own: judged by where he stands */
const strike = (c: SimContext, pl: B, h: B, damage = 8) => deliverHit(c, h, makeHit(pl, h, { kind: 'shuriken' as never, damage, knockback: 0 }));
/** up the trail from z −30 at 10 m/s, then standing at `z` */
const come = (t: number, z: number): Where => (t < (z + 30) / 10 ? { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) } : { pos: at(0, 0, z) });
const TWO = [at(9, 0, -17), at(-9, 0, -20)];

describe('QUIET PLACES OF A HUNT', () => {
  // Without the rule: warnings open on him in there and cuts land there, in every seed.
  it('a. hunted by two, ten times in (3 s) and out (4 s), 10 seeds: nothing opens or lands in there, nobody stays there', () => {
    endless();
    const go = (seed: number, quiet?: Quiet) => {
      // (the first time in: 0 … 0.63 s after a warning has opened, so its tell or its leap is under way)
      const streak = new Map<number, number>();
      let from = Infinity, longest = 0, drawnIn = 0;
      const plan = (t: number): Where => {
        if (t < from) return come(t, -10.5);
        const u = (t - from) % 7, i = u < 3, v = i ? u : u - 3, len = i ? 3 : 4, far = i ? 4.5 : 4;
        return { pos: at(0, 0, -10.5 + (i ? 1 : -1) * Math.min(far, 8 * v, 8 * (len - v))) };
      };
      const r = hunted({
        quiet, posts: TWO, plan, seconds: 85, activation: seed % 2 === 0,
        act: (c, w) => {
          const first = w.told as number | undefined;
          if (from === Infinity && first !== undefined && c.time >= first + seed * 0.07) from = c.time;
        },
        each: (w) => {
          if (w.told === undefined && w.hunters.some((h: B) => h.huntTelling())) w.told = w.sim.time;
          for (const h of w.hunters) {
            const n = h.alive() && within(h.pos) ? (streak.get(h.id) ?? 0) + 1 : 0;
            streak.set(h.id, n);
            longest = Math.max(longest, n / 60);
            if (h.huntDrawn && within(h.huntDrawn)) drawnIn++;
          }
        },
      });
      return { went: from < 15, all: r.tells.length, opened: r.tells.filter((e) => e.heIn).length, landed: r.cuts.filter((e) => within(e.pos)).length, longest, drawnIn };
    };
    const on = Array.from({ length: 10 }, (_, k) => go(k, PLACE)), off = Array.from({ length: 3 }, (_, k) => go(k));
    const sum = (r: typeof on, f: (q: (typeof on)[0]) => number) => r.reduce((n, q) => n + f(q), 0);
    console.log(`[quiet] a: 10 seeds: ${sum(on, (q) => q.all)} warnings in all, ${sum(on, (q) => q.opened)} opened with him inside, ${sum(on, (q) => q.landed)} cuts in there, longest stay ${s(Math.max(...on.map((q) => q.longest)))} s; without the rule (3 seeds) ${sum(off, (q) => q.opened)} and ${sum(off, (q) => q.landed)}`);
    for (const q of on) {
      expect(q.went).toBe(true);
      expect([q.opened, q.landed, q.drawnIn]).toEqual([0, 0, 0]);
      expect(q.longest).toBeLessThanOrEqual(5);
    }
    expect(sum(off, (q) => q.opened)).toBeGreaterThan(0);
    expect(sum(off, (q) => q.landed)).toBeGreaterThan(0);
  }, T);

  // Without the rule: it stands there its whole recovery and stand (4.1 s) and goes only when it next vanishes for a strike.
  it('a2. a hunter pushed into it, and held there, is gone within 5 s, he outside all the time', () => {
    endless();
    let since = NaN, gone = NaN;
    const r = hunted({
      quiet: PLACE, posts: [at(9, 0, -17)], plan: (t) => come(t, -15), seconds: 25,
      each: (w) => {
        const h = w.hunters[0];
        if (Number.isNaN(since) && h.huntStandingAt(w.sim.time)) since = w.sim.time;
        if (Number.isNaN(since) || !Number.isNaN(gone)) return;
        if (!h.alive()) gone = w.sim.time;
        else Object.assign(h.pos, at(0, 0, 2));
      },
    });
    console.log(`[quiet] a2: pushed in at ${s(since)} s, gone ${s(gone - since)} s later; ${r.tells.filter((e) => e.t > gone).length} warnings after that`);
    expect(gone - since).toBeLessThanOrEqual(HUNT_QUIET.leave + 0.3); // (well within the 5 s, and before its stand is over)
    expect(r.tells.some((e) => e.t > gone)).toBe(true); // (a shadow outside, it hunts on)
  }, T);

  // (the Mechanics Lead) An open strike is no switch he can flip at the rim: one that would have hit him outside hits him up to 0.6 m inside too.
  // (The hunter lands about 1.1 m short of him, so still outside.) From 9 s on: the strikes before were laid for his run up and reach him nowhere.
  // Were it void in there, or called off as he steps in, none would hit.
  it('a3. he steps in under an open strike, 12 moments, 5 cm, 20 cm and 60 cm deep: it hits him in there as it does outside, and lands outside', () => {
    endless();
    const go = (deep: number | null, k: number) => {
      let told = NaN, by = 0;
      const wait = 0.3 + k * 0.04; // (after the warning: in its tell or its leap, 0.8 s in all)
      const plan = (t: number): Where => (deep === null || Number.isNaN(told) || t < told + wait ? come(t, -10.2) : { pos: at(0, 0, Math.min(-10 + deep, -10.2 + 8 * (t - told - wait))) });
      const r = hunted({
        quiet: PLACE, posts: TWO, plan, seconds: 13, activation: k % 2 === 0,
        each: (w) => {
          if (!Number.isNaN(told)) return;
          const e = w.ev('enemyTelegraph').find((q: B) => q.step / 60 > 9 && Math.hypot(q.p.pos.x, q.p.pos.z + 10.2) <= 8.5); // (its leap and its reach cover that)
          if (e) [told, by] = [w.sim.time, e.p.enemyId];
        },
      });
      const now = (t: number) => t > told - 0.02 && t < told + 1.3;
      const cut = r.cuts.find((q) => q.by === by && now(q.t));
      return {
        told, tell: r.tells.filter((q) => q.by === by && q.t <= told + 0.02).pop(), cut, heIn: !!cut && within(plan(cut.t).pos), opened: r.tells.filter((q) => q.heIn).length,
        hits: r.w.ev('hit').filter((q: B) => q.p.targetId === r.pl.id && q.p.attackerId === by && now(q.step / 60)).length,
      };
    };
    for (const k of [0, 1]) expect(go(null, k).hits).toBe(1); // (he stays outside: else the rest says nothing)
    const DEEP = [0.05, 0.2, 0.6], reached = DEEP.map(() => 0);
    for (const [d, deep] of DEEP.entries()) for (let k = 0; k < 12; k++) {
      const r = go(deep, k);
      expect(r.told).toBeGreaterThan(9);
      expect([r.tell!.heIn, r.heIn, within(r.cut!.pos), r.opened]).toEqual([false, true, false, 0]);
      reached[d] += r.hits;
    }
    console.log(`[quiet] a3: 12 strikes each that open with him outside, he inside as they cut: hits ${DEEP.join(' / ')} m deep: ${reached.join(' / ')}`);
    expect(reached).toEqual([12, 12, 12]);
  }, T);

  // Without the rule: they come, strike and stand there for him, and some lose far more than one hit's worth.
  it('b. he stands inside and throws as fast as combat lets him for 30 s, a pouch of 3 and of 7: each hunter loses one hit at most', () => {
    const go = (pouch: number, quiet?: Quiet) => {
      (COMBAT as B).shurikenMax = pouch;
      const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 13), at(13, 0, 0), at(0, 0, -13), at(-13, 0, 0)] });
      if (quiet) f.hunt.quiet = quiet;
      const w = huntWorldReal(f.level, at(0, 0, 0), 0, { activation: true }) as B, p = w.player;
      Object.assign(p.health, { hp: 999, max: 999 });
      let thrown = 0;
      const hits = new Map<number, number[]>();
      w.sim.events.on('throw', (e: B) => e.ownerId === p.id && thrown++);
      w.sim.events.on('hit', (e: B) => e.attackerId === p.id && hits.set(e.targetId, [...(hits.get(e.targetId) ?? []), e.damage]));
      const hp0 = w.hunters.map((h: B) => h.hp());
      for (let i = 0; i < 30 * 60; i++) {
        const near = w.hunters.filter((h: B) => h.alive()).sort((a: B, b: B) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z))[0];
        const q = scriptedInput([], ['throw'] as B, [], 0) as B;
        q.cameraPos = at(p.pos.x, p.pos.y + 1.02, p.pos.z);
        const dx = (near?.pos.x ?? 0) - p.pos.x, dz = (near?.pos.z ?? 20) - p.pos.z, l = Math.hypot(dx, dz) || 1;
        q.aimDir = at(dx / l, 0, dz / l);
        w.step(q);
      }
      const lost: number[] = w.hunters.map((h: B, i: number) => hp0[i] - h.hp());
      return { thrown, lost, most: Math.max(0, ...[...hits.values()].map((h) => h.length)), one: Math.max(0, ...[...hits.values()].flat()), dead: w.hunters.filter((h: B) => !h.huntLiving()).length };
    };
    for (const pouch of [3, 7]) {
      const on = go(pouch, PLACE), off = go(pouch);
      console.log(`[quiet] b: a pouch of ${pouch}: ${on.thrown} thrown, lost ${on.lost.join(' ')} (one hit at most ${on.one}), ${on.dead} dead; without the rule lost ${off.lost.join(' ')}, ${off.dead} dead`);
      expect(on.thrown).toBeGreaterThan(pouch);
      expect(on.lost.some((q) => q > 0)).toBe(true);
      expect([on.most, on.dead]).toEqual([1, 0]);
      for (const q of on.lost) expect(q).toBeLessThanOrEqual(on.one);
      expect(off.most).toBeGreaterThan(1);
    }
  }, T);

  // The blue knight's gap: half of its place lies beyond the hunt's bounds. Were it forgotten as the hunt ends (1 s out there), every end
  // would give him one more hit, until it is dead.
  it('b2. he stands in the half of it beyond the bounds, striking every 0.5 s for 20 s: one hit, and out for 4 s it counts again', () => {
    const edge: Quiet = [{ pos: at(0, 0, -90), radius: 10 }];
    const drops: number[] = [];
    const r = hunted({
      quiet: edge, posts: [at(0, 0, -78)], plan: (t) => ({ pos: at(0, 0, t < 20 ? -95 : -95 - Math.min(6, (t - 20) * 8)) }), seconds: 26,
      act: (c, w, pl) => {
        const h = w.hunters[0], hp = h.hp();
        if (Math.round(c.time * 60) % 30 === 12) strike(c, pl, h);
        if (h.hp() < hp) drops.push(c.time);
      },
    });
    const ends = r.w.ev('hunt').filter((e: B) => e.p.state === 'ended').length, inside = drops.filter((t) => t < 20).length;
    console.log(`[quiet] b2: hurt at ${drops.map(s).join(' ')}; the hunt ended ${ends} times`);
    expect(ends).toBeGreaterThan(0);
    expect(inside).toBe(1);
    expect(drops.some((t) => t > 24)).toBe(true); // (outside again it is an ordinary fight)
  }, T);

  // With a glade's truce instead of this rule: the hit is refused, it lives.
  it('c. a hunter with less health than one hit dies of it', () => {
    const r = hunted({
      quiet: PLACE, posts: [at(0, 0, 14)], plan: () => ({ pos: at(0, 0, 0) }), seconds: 1,
      act: (c, w, pl) => {
        if (Math.round(c.time * 60) === 10) (w.hunters[0].health.hp = 5), strike(c, pl, w.hunters[0]);
      },
    });
    console.log(`[quiet] c: 5 health, struck for 8 from inside: ${r.w.hunters[0].huntLiving() ? 'lives' : 'dead'}`);
    expect(r.w.hunters[0].huntLiving()).toBe(false);
  }, T);

  // Judged by where he stands as it lands, the two would be the other way round: the first stays its whole wake cue, the second is gone.
  it('d. a throw is judged by where it was let go: inside, landing after he has stepped out; outside, landing with him inside', () => {
    // (huntsource.test.ts's flight, the glade's disk now a quiet place)
    const disk: Quiet = [{ pos: { ...GLADE.pos }, radius: GLADE.radius }], edge = GLADE.pos.z + GLADE.radius;
    const go = (z0: number, way: 'leave' | 'enter') => {
      const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(0, 0, 82.475)] });
      f.hunt.quiet = disk;
      const w = huntWorldReal(f.level, at(0, 0, z0), 0, { activation: true }) as B, p = w.player, h = w.hunters[0], hp0 = h.hp();
      let released = null as boolean | null, landed = null as boolean | null, hitAt = NaN, stood = 0;
      w.sim.events.on('throw', (e: B) => e.ownerId === p.id && (released = within(p.pos, disk[0])));
      w.sim.events.on('hit', (e: B) => e.targetId === h.id && Number.isNaN(hitAt) && ((hitAt = w.sim.time), (landed = within(p.pos, disk[0]))));
      for (let k = 0; k < 220; k++) {
        const flat = (down: B[] = [], act: B[] = []) => Object.assign(scriptedInput(down, act, [], 0) as B, { cameraPos: at(p.pos.x, p.pos.y + 1.02, p.pos.z), aimDir: at(0, 0, 1) });
        if (k === 12) w.step(flat([], ['throw']));
        else if (released !== null && way === 'leave' && p.pos.z < edge + 0.6) w.step(flat(['forward']));
        else if (released !== null && way === 'enter' && p.pos.z > edge - 0.24) w.step(scriptedInput(['forward', 'sneak'] as B, [], [], Math.PI));
        else w.step(flat());
        if (!Number.isNaN(hitAt) && h.alive()) stood++;
      }
      return { released, landed, lost: hp0 - h.hp(), stood: stood / 60 };
    };
    const inside = go(edge - 0.18, 'leave'), outside = go(edge + 0.22, 'enter');
    console.log(`[quiet] d: let go inside, he ${inside.landed ? 'inside' : 'outside'} as it lands: lost ${inside.lost}, there ${s(inside.stood)} s more; let go outside, he ${outside.landed ? 'inside' : 'outside'}: lost ${outside.lost}, there ${s(outside.stood)} s more`);
    expect([inside.released, inside.landed, outside.released, outside.landed]).toEqual([true, false, false, true]);
    expect(inside.lost).toBeGreaterThan(0);
    expect(outside.lost).toBeGreaterThan(0);
    expect(inside.stood).toBeLessThan(0.3);
    expect(outside.stood).toBeGreaterThanOrEqual(HUNT.coverTell - 0.05);
  }, T);

  // Without the rule: a warning within the 4 s, and many in the 30 s of in and out.
  it('e. out again: nothing opens for 4 s, then a strike does, warned in full; in and out every 2 s for 30 s: nothing ever opens', () => {
    endless();
    const IN = 8, OUT = 11, z = (t: number) => (t < IN ? -10.5 : t < OUT ? -10.5 + Math.min(4.5, 8 * (t - IN), 8 * (OUT - t)) : -10.5 - Math.min(4, 8 * (t - OUT)));
    let last = 0;
    const once = hunted({ quiet: PLACE, posts: TWO, plan: (t) => (t < 3 ? come(t, -10.5) : { pos: at(0, 0, z(t)) }), seconds: 30, act: (c, _w, pl) => void (within(pl.pos) && (last = c.time)) });
    const first = once.tells.find((e) => e.t > IN + 0.1), cut = first && once.cuts.find((e) => e.by === first.by && e.t > first.t);
    const rim = (t: number): Where => {
      if (t < IN) return come(t, -10.5);
      const u = (t - IN) % 4;
      return { pos: at(0, 0, -10.5 + (u < 2 ? 1 : -1) * Math.min(3, 8 * (u % 2), 8 * (2 - (u % 2)))) };
    };
    const go = (quiet?: Quiet) => hunted({ quiet, posts: TWO, plan: rim, seconds: IN + 30 }).tells.filter((e) => e.t > IN + 0.1).length;
    const never = go(PLACE), without = go();
    console.log(`[quiet] e: last inside at ${s(last)} s, the next warning at ${s(first?.t)}, its cut ${s(first && cut && cut.t - first.t)} s later; in and out for 30 s: ${never} warnings, without the rule ${without}`);
    expect(once.tells.some((e) => e.t < IN)).toBe(true); // (he was hunted before)
    expect(first).toBeDefined();
    expect(first!.t - last).toBeGreaterThanOrEqual(HUNT_QUIET.back);
    expect(first!.t - last).toBeLessThan(HUNT_QUIET.back + 6);
    expect(cut!.t - first!.t).toBeGreaterThanOrEqual(0.79);
    expect(never).toBe(0);
    expect(without).toBeGreaterThan(2);
  }, T);

  // Without the rule: his blows go on landing through its wake cue, on every step; healed or reset it would come back with 36; were the hit
  // from inside kept, with 20.
  it('f. hurt outside, then from inside: one hit more and no further; it comes back with the wound from outside alone', () => {
    // (0.2 s: struck from just outside; in at 0.4 s and struck from that very step on, for on the next one a hunter that was coming is called
    //  off and gone; until he goes out again at 4 s)
    const z = (t: number) => (t < 0.35 ? -10.5 : t < 4 ? Math.min(-6, -10.5 + 8 * (t - 0.35)) : Math.max(-14, -6 - 8 * (t - 4)));
    const drops: number[] = [];
    let back = NaN;
    const r = hunted({
      quiet: PLACE, posts: [at(0, 0, -22)], plan: (t) => ({ pos: at(0, 0, z(t)) }), seconds: 16,
      act: (c, w, pl) => {
        const h = w.hunters[0], hp = h.hp();
        if (Math.round(c.time * 60) === 12 || (c.time > 0.3 && within(pl.pos))) strike(c, pl, h);
        if (h.hp() < hp) drops.push(c.time);
      },
      each: (w) => void (Number.isNaN(back) && w.sim.time > 4 && w.hunters[0].huntTelling() && (back = w.hunters[0].hp())),
    });
    console.log(`[quiet] f: hurt at ${drops.map(s).join(' ')}, back at ${s(r.tells[0]?.t)} s with ${back} of 36`);
    expect(drops.length).toBe(2);
    expect(back).toBe(36 - 8);
    expect(r.tells[0].t).toBeGreaterThanOrEqual(8);
  }, T);

  /** four posts round the place, turned a little further in every run */
  const around = (k: number) => [0, 1, 2, 3].map((i) => {
    const a = (i * Math.PI) / 2 + (k * Math.PI) / 40, d = 13 + ((k * 3 + i * 2) % 7);
    return at(Math.sin(a) * d, 0, -Math.cos(a) * d);
  });
  // Without the rule: they stand and strike there, and lose hit after hit.
  it.each([['a star every 3 s at the nearest one in view', 180], ['a star at every one of them on every step', 1]] as [string, number][])('j. hunted, then inside for 20 s, %s, 20 runs: none loses more than one hit, and one he has hit is gone from view', (name, every) => {
    let hit = 0, most = 0, seen = 0;
    for (let k = 0; k < 20; k++) {
      const tIn = 6 + k * 0.35, drops = new Map<number, number[]>();
      hunted({
        quiet: PLACE, posts: around(k), seconds: tIn + 21,
        plan: (t) => (t < tIn ? come(t, -13) : { pos: at(0, 0, Math.min(-5, -13 + 10 * (t - tIn))) }),
        act: (c, w, pl) => {
          if (!within(pl.pos) || c.time > tIn + 20.5) return;
          for (const h of w.hunters) if ((drops.get(h.id)?.[0] ?? Infinity) < c.time - 1 && h.huntStandsAt()) seen++;
          if (Math.round(c.time * 60) % every) return;
          const there = w.hunters.filter((h: B) => h.huntLiving() && h.huntStandsAt()).sort((a: B, b: B) => Math.hypot(a.pos.x - pl.pos.x, a.pos.z - pl.pos.z) - Math.hypot(b.pos.x - pl.pos.x, b.pos.z - pl.pos.z));
          for (const h of every === 1 ? w.hunters : there.slice(0, 1)) {
            const hp = h.hp();
            strike(c, pl, h);
            if (h.hp() < hp) drops.set(h.id, [...(drops.get(h.id) ?? []), c.time]);
          }
        },
      });
      hit += drops.size;
      most = Math.max(most, ...[...drops.values()].map((d) => d.length));
    }
    console.log(`[quiet] j: ${name}, 20 runs: ${hit} hunters hit, at most ${most} times each; one he had hit was in view again on ${seen} steps`);
    expect(hit).toBeGreaterThanOrEqual(20);
    expect(most).toBe(1);
    expect(seen).toBe(0);
  }, 300_000);

  // Were what such a hit took kept: a handful of rounds and a hunter is dead, without one strike it could have answered with.
  it('k. THE LOOP: out for 5 s, in, one star at the nearest in view, out again, for 3 minutes, 20 runs: none dies, none is weaker at the end', () => {
    const P = 6.4, left: number[] = [], stars: number[] = [];
    let dead = 0;
    for (let k = 0; k < 20; k++) {
      const t0 = 6 + k * 0.3, end = t0 + 180;
      /** m along the trail: out at -12, in at -7 for 0.8 s of every 6.4 */
      const z = (t: number) => {
        const u = t > end ? 0 : (t - t0) % P;
        return u < 4.4 ? -12 : u < 4.8 ? -12 + 12.5 * (u - 4.4) : u < 5.6 ? -7 : u < 6 ? -7 - 12.5 * (u - 5.6) : -12;
      };
      let n = 0;
      const r = hunted({
        quiet: PLACE, posts: around(k), seconds: end + 8, plan: (t) => (t < t0 ? come(t, -12) : { pos: at(0, 0, z(t)) }),
        act: (c, w, pl) => {
          if (c.time < t0 || c.time > end || Math.floor(((c.time - t0) % P) * 60 + 1e-6) !== 312) return;
          expect(within(pl.pos)).toBe(true);
          const h = w.hunters.filter((q: B) => q.huntLiving() && q.huntStandsAt()).sort((a: B, b: B) => Math.hypot(a.pos.x - pl.pos.x, a.pos.z - pl.pos.z) - Math.hypot(b.pos.x - pl.pos.x, b.pos.z - pl.pos.z))[0];
          if (!h) return;
          const hp = h.hp();
          strike(c, pl, h);
          if (h.hp() < hp) n++;
        },
      });
      stars.push(n);
      for (const h of r.w.hunters) h.huntLiving() ? left.push(h.hp()) : dead++;
    }
    console.log(`[quiet] k: stars that landed ${stars.join(' ')}; ${dead} of 80 hunters dead, health at the end ${Math.min(...left)} to ${Math.max(...left)}`);
    expect(Math.min(...stars), 'he does hit them, more often than one of them could bear').toBeGreaterThan(5);
    expect(dead).toBe(0);
    expect(Math.min(...left)).toBe(36);
  }, 900_000);

  // Without the rule: it answers within about 3 s, he still inside. Were the debt dropped in there: no warning at all, for the lull has no end here.
  it('g. an owed answer waits while he is inside, and comes once he has been out for 4 s, lull or not', () => {
    Object.assign(HUNT_WAVES, { lull: 1e9, lullTravel: 1e9 });
    const go = (quiet?: Quiet) => {
      let waited = false;
      const r = hunted({
        quiet, posts: [at(0, 0, 14)], plan: (t) => ({ pos: at(0, 0, t < 10 ? 0 : -Math.min(15, (t - 10) * 8)) }), seconds: 22,
        act: (c, w, pl) => {
          if (Math.round(c.time * 60) === 12) strike(c, pl, w.hunters[0]);
        },
        each: (w) => {
          const c = w.ctl();
          if (c && w.sim.time > 0.4 && c.phase === 'wave' && c.waveStarts === 0) Object.assign(c, { phase: 'lull', lullFrom: w.sim.time });
          if (w.sim.time > 9 && w.sim.time < 10) waited ||= !!c?.owed?.waited;
        },
      });
      return { first: r.tells[0]?.t, waited };
    };
    const on = go(PLACE), off = go(), out = 10 + 10 / 8;
    console.log(`[quiet] g: struck at 0.2 s, out at ${s(out)} s: answered at ${s(on.first)} s; without the rule at ${s(off.first)} s`);
    expect(on.waited).toBe(true);
    expect(on.first!).toBeGreaterThanOrEqual(out + HUNT_QUIET.back - 0.02);
    expect(on.first!).toBeLessThan(out + HUNT_QUIET.back + 4);
    expect(off.first!).toBeLessThan(10);
  }, T);

  // Were it cleared as a glade is: no depth in there, a full run, seen from afar.
  it('h. dense growth inside it hides and slows him as outside it', () => {
    const disk: Quiet = [{ pos: at(25, 0, -10), radius: 6 }];
    const go = (quiet?: Quiet) => {
      const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(-80, 0, 80)] });
      f.hunt.denseOffTrail = true;
      if (quiet) f.hunt.quiet = quiet;
      const w = huntWorldReal(f.level, at(25, 0, -24), 0, { activation: true }) as B, p = w.player, trace: string[] = [];
      let fastest = 0, shallowest = Infinity, open = 0, steps = 0;
      for (let k = 0; k < 6 * 60; k++) {
        w.step(scriptedInput(['forward'] as B, [], [], 0));
        const st = p.stealth(), depth = denseDepth(w.sim, p.pos);
        trace.push(`${p.pos.x},${p.pos.z},${st.hidden},${st.hiddenRange},${st.noiseRadius}`);
        if (!within(p.pos, disk[0])) continue;
        steps++;
        fastest = Math.max(fastest, Math.hypot(p.vel.x, p.vel.z));
        shallowest = Math.min(shallowest, depth);
        open += Number(!st.hidden);
      }
      return { trace: trace.join('|'), fastest, shallowest, open, steps };
    };
    const on = go(disk), off = go();
    console.log(`[quiet] h: ${on.steps} steps inside: at most ${s(on.fastest)} m/s, depth ${s(on.shallowest)} m at least, unhidden on ${on.open}; the same without the list: ${on.trace === off.trace}`);
    expect(on.steps).toBeGreaterThan(60);
    expect(on.fastest).toBeLessThanOrEqual(MOVE.dense.run + 0.1);
    expect(on.shallowest).toBeGreaterThan(0);
    expect(on.open).toBe(0);
    expect(on.trace).toBe(off.trace);
  }, T);

  // Any new draw, search or changed order would part them; that the trace can tell is shown by a real place, which does.
  it('i. no list and an empty one: 60 s step for step the same, both activation modes', () => {
    const walk = (t: number): Where => {
      if (t < 2) return { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) };
      const u = (t - 2) * 0.7;
      return { pos: at(Math.sin(u) * 6, 0, -16 + Math.cos(u) * 6), vel: at(Math.cos(u) * 4.2, 0, -Math.sin(u) * 4.2) };
    };
    const go = (activation: boolean, key: 'none' | 'undefined' | 'empty' | 'place') => {
      const f = huntField({ spacing: 15 });
      if (key === 'undefined') f.hunt.quiet = undefined;
      if (key === 'empty') f.hunt.quiet = [];
      if (key === 'place') f.hunt.quiet = [{ pos: at(0, 0, -16), radius: 5 }, { pos: at(0, 0, -10), radius: 2 }];
      const pl = new Puppet(walk(0).pos);
      Object.assign(pl, { hpNow: 9999, plan: walk });
      const w = huntWorld(f.level, pl, { activation });
      let h = 0;
      const add = (q: string) => {
        for (let i = 0; i < q.length; i++) h = (Math.imul(h, 31) + q.charCodeAt(i)) | 0;
      };
      w.run(60, undefined, () => add(traceOf(w.hunters.filter((q) => q.huntRole() !== 'asleep' || q.isDead()))));
      add(w.log.map((e) => `${e.step} ${e.type} ${JSON.stringify(e.p)}`).join('\n'));
      return { h: h >>> 0, tells: w.ev('enemyTelegraph').length };
    };
    for (const activation of [false, true]) {
      const none = go(activation, 'none'), undef = go(activation, 'undefined'), empty = go(activation, 'empty'), place = go(activation, 'place');
      console.log(`[quiet] i: activation ${activation ? 'on' : 'off'}: ${none.tells} warnings; no key ${none.h}, no list ${undef.h}, an empty one ${empty.h}; with a place ${place.h}`);
      expect(none.tells).toBeGreaterThan(2);
      expect([undef, empty]).toEqual([none, none]);
      expect(place.h).not.toBe(none.h);
    }
  }, T);

  // Without the check: no report, and a glade's truce and a quiet place would hold at one spot.
  it('the authoring check: a radius above 0, and no overlap with a glade', () => {
    const errors = (quiet: Quiet) => {
      const f = huntField({ spacing: 0, pair: false });
      f.hunt.quiet = quiet;
      return huntMembership(f.level).errors.filter((e) => e.includes('quiet'));
    };
    const found = [errors(PLACE), errors([{ pos: at(0, 0, 0), radius: 0 }]), errors([{ pos: at(0, 0, 30), radius: 8 }])];
    console.log(`[quiet] authoring: ${found.map((e) => e.join('; ') || 'none').join(' | ')}`);
    expect(found.map((e) => e.length)).toEqual([0, 1, 1]);
  }, T);
});

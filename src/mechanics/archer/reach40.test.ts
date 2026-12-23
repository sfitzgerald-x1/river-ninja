// THE 40 m BOW (the user: "Reduce to 40 m and increase archer range equally"): the rules. She draws up to ARCHER.maxRange and
// sees a little past it ONCE ALERT; unalerted she notices exactly what she did; a thrown hit turns her toward the place it was
// let go from; the draw's sign is there at 40 m too; without a post she still walks in to her band. The fairness of the arrow at
// that range is measured in reach40.fair.test.ts.
//
// Distances are feet to feet. Her range is measured from the bow (ARCHER_AI.bowForward in front of her) to his chest, so a
// player 40.4 m off is just inside it and one at 40.5 m just outside. A posted lookout may shuffle 2.5 m on her post toward her
// band; where the distance itself is under test she is held on the spot (`held`).
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { angleDiff, box3, distXZ, forwardFromYaw } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { ARCHER, NINJA } from '../shared/tuning';
import { ARCHER_AI, type ArcherActor } from './archer';
import { arena, archerSpawn, at, flatLevel, solid, type Arena, type PlayerKind } from './testkit';

const PI = Math.PI;
const T = { timeout: 120_000 };
const OLD = { maxRange: 30, visionRangeAlert: 34 };
/** Runs `fn` with the bow's old numbers in the tuning table (the archer reads them live). */
function withOld<R>(fn: () => R): R {
  const was = { maxRange: ARCHER.maxRange, visionRangeAlert: ARCHER.visionRangeAlert };
  Object.assign(ARCHER, OLD);
  try {
    return fn();
  } finally {
    Object.assign(ARCHER, was);
  }
}

/** A posted lookout `d` m north of the player at the origin, facing (and watching) him. */
function posted(d: number, id = 4000, player: PlayerKind = 'real'): Arena {
  return arena([archerSpawn(id, at(0, 0, d), PI, { watch: [at(0, 1.2, 0)] })], at(0, 0, 0), { player });
}
/** An input that also puts the archer back on (0, d) before the step: the distance under test stays the distance. */
const held = (w: Arena, d: number) => (): InputState => {
  const a = w.archers[0];
  a.pos.x = 0;
  a.pos.z = d;
  a.vel.x = 0;
  a.vel.z = 0;
  return w.input();
};
const draws = (w: Arena) => w.events('enemyTelegraph', (p) => p.kind === 'shoot');

describe('1. reach', () => {
  it('a posted lookout, alert, draws and looses at 29, 31 and 39.5 m and never draws at 40.5 m; the arrow reaches a player who stands still at 39.5 m', T, () => {
    const shoot = (d: number, seconds: number) => {
      const w = posted(d);
      w.run(0.1);
      w.alertAll();
      let blind = 0;
      w.run(seconds, held(w, d), () => {
        if (w.archers[0].debug().sinceSeen > 0) blind++;
      });
      return { drawn: draws(w).length, loosed: w.releases().length, hits: w.arrowHits().length, blind };
    };
    const rows = [29, 31, 39.5].map((d) => ({ d, ...shoot(d, 4) }));
    const out = shoot(40.5, 10);
    // the lever really is the rule: with the old numbers she does not draw at 31 m
    const old = withOld(() => shoot(31, 4));
    console.log(`[reach40] reach: ${rows.map((r) => `${r.d} m ${r.drawn} drawn / ${r.loosed} loosed / ${r.hits} hit`).join(' · ')} · 40.5 m ${out.drawn} drawn in 10 s · old numbers at 31 m ${old.drawn} drawn`);
    for (const r of rows) {
      expect(r.drawn, `${r.d} m: draws`).toBeGreaterThan(0);
      expect(r.loosed, `${r.d} m: looses`).toBeGreaterThan(0);
    }
    expect(rows[2].hits, 'the arrow reaches 39.5 m').toBeGreaterThan(0);
    expect(out.blind, 'at 40.5 m she sees him all along: the range alone holds her').toBe(0);
    expect(out.drawn).toBe(0);
    expect(old.drawn).toBe(0);
  });
});

/** The distance at which an unalerted archer at z 40 first notices a real player walking / sprinting at her from 60 m (-1: never). */
function noticedAt(gait: 'walk' | 'sprint', watch: Vec3[]): number {
  const w = arena([archerSpawn(4020, at(0, 0, 40), PI, { watch })], at(0, 0, -20));
  const a = w.archers[0];
  let d = -1;
  w.run(
    60, // (a walk of stick 0.45 takes its time from 60 m off)
    () => {
      const i = w.input(gait === 'sprint' ? ['forward', 'sprint'] : ['forward']);
      if (gait === 'walk') i.move = { x: 0, y: 0.45 };
      return i;
    },
    () => {
      if (a.awareness() !== 'unaware') d = distXZ(a.pos, w.player.pos);
      return d >= 0;
    },
  );
  return d;
}
/** The distances (every 2 m) at which she notices a player who stands there, within 3 s. */
function noticedStanding(watch: Vec3[]): number[] {
  const out: number[] = [];
  for (let d = 6; d <= 42; d += 2) {
    const w = arena([archerSpawn(4021, at(0, 0, 40), PI, { watch })], at(0, 0, 40 - d));
    w.run(3, undefined, () => w.archers[0].awareness() !== 'unaware');
    if (w.archers[0].awareness() !== 'unaware') out.push(d);
  }
  return out;
}

describe('2. sight', () => {
  it('alert she sees at 43 m and not at 45 m; unalerted she notices a standing, walking and sprinting player where she always did', T, () => {
    const seenShare = (d: number) => {
      const w = posted(d, 4010);
      w.run(0.1);
      w.alertAll();
      let seen = 0;
      let n = 0;
      w.run(1, held(w, d), () => {
        n++;
        if (w.archers[0].debug().sinceSeen === 0) seen++;
      });
      return seen / n;
    };
    const near = seenShare(43);
    const far = seenShare(45);
    // on no route (NINJA.visionRange) and with the player's way watched (ARCHER.watchRange, within watchRadius of the point)
    const all = () => {
      const lane = [at(0, 1.2, 15)]; // 25 m in front of her
      return { plain: { stand: noticedStanding([]), walk: noticedAt('walk', []), sprint: noticedAt('sprint', []) }, lane: { stand: noticedStanding(lane), walk: noticedAt('walk', lane), sprint: noticedAt('sprint', lane) } };
    };
    const now = all();
    const old = withOld(all);
    const say = (r: ReturnType<typeof all>['plain']) => `stands ≤ ${Math.max(...r.stand)} m, walks ${r.walk.toFixed(2)}, sprints ${r.sprint.toFixed(2)}`;
    console.log(`[reach40] sight: alert, seen ${near * 100} % of 1 s at 43 m, ${far * 100} % at 45 m · unalerted: no route ${say(now.plain)}; watched route ${say(now.lane)} (old numbers: ${say(old.plain)}; ${say(old.lane)})`);
    expect(near).toBe(1);
    expect(far).toBe(0);
    expect(now).toEqual(old);
    // (the comparison compares something: each was noticed, off a route within the plain sight, on one from further)
    for (const r of [now.plain, now.lane]) for (const d of [Math.max(...r.stand), r.walk, r.sprint]) expect(d).toBeGreaterThan(0);
    expect(Math.max(...now.plain.stand)).toBeLessThanOrEqual(NINJA.visionRange);
    expect(Math.max(...now.lane.stand)).toBeGreaterThan(NINJA.visionRange);
    expect(Math.max(...now.lane.stand)).toBeLessThanOrEqual(ARCHER.watchRange);
  });
});

/** Her post's yaw in the throws: 115° away from the player, whom she therefore neither sees nor watches. */
const ASIDE = PI - 2;
const asideWatch = (post: Vec3): Vec3[] => {
  const f = forwardFromYaw(ASIDE);
  return [at(post.x + f.x * 10, 1.2, post.z + f.z * 10)];
};
/**
 * The REAL player at the origin throws a REAL shuriken that hits the unaware lookout `d` m off. Beyond the auto-target's range
 * it flies straight along the look and drops, so the look is raised a little: the first lift that hits is taken (each try is a
 * fresh arena). `onRelease` runs on the step the shuriken leaves the hand.
 */
function thrownHit(d: number, o: { level?: () => ReturnType<typeof flatLevel>; onRelease?: (w: Arena) => void; hold?: boolean } = {}) {
  for (const lift of [1, 0.8, 1.2, 0.6, 1.4, 0.4, 0.2, 0]) {
    const post = at(0, 0, d);
    const w = arena([archerSpawn(4030, post, ASIDE, { watch: asideWatch(post) })], at(0, 0, 0), { level: o.level?.() });
    const a = w.archers[0];
    const idle = o.hold ? held(w, d) : () => w.input();
    w.run(0.2, idle);
    const look = (press: boolean): InputState => {
      const i = idle();
      if (press) {
        i.pressed.throw = true;
        i.down.throw = true;
      }
      const c = { x: w.player.pos.x, y: w.player.pos.y + 1.02, z: w.player.pos.z };
      const v = { x: a.pos.x - c.x, y: a.pos.y + 0.85 + lift - c.y, z: a.pos.z - c.z };
      const l = Math.hypot(v.x, v.y, v.z);
      i.cameraPos = c;
      i.aimDir = { x: v.x / l, y: v.y / l, z: v.z / l };
      return i;
    };
    const thrown = () => w.events('throw', (p) => p.ownerId === w.player.id);
    w.step(look(true));
    w.run(0.5, () => look(false), () => thrown().length > 0);
    if (!thrown().length) continue;
    const from = { ...(thrown()[0].p.pos as Vec3) };
    o.onRelease?.(w);
    const hits = () => w.events('hit', (p) => p.targetId === a.id && p.kind === 'shuriken');
    w.run(1.6, idle, () => hits().length > 0);
    if (hits().length) return { w, a, from, post, idle, hitAt: w.sim.time };
  }
  throw new Error(`no throw from ${d} m hit her: the fixture is broken`);
}
const offDeg = (a: ArcherActor, to: Vec3) => (Math.abs(angleDiff(a.yaw, yawToward(a.pos, to))) * 180) / PI;

describe('3. a thrown hit turns her toward the place it was let go from', () => {
  it('from 35 m: within 1 s she faces that place within 10°, stays on her post, and shoots within 5 s at a player who still stands there', T, () => {
    const { w, a, from, post, hitAt } = thrownHit(35);
    const before = offDeg(a, from);
    let faced = Infinity;
    let atOne = Infinity;
    let strayed = 0;
    w.run(5, undefined, () => {
      const off = offDeg(a, from);
      if (off <= 10 && faced === Infinity) faced = w.sim.time - hitAt;
      if (w.sim.time - hitAt <= 1 + 1e-6) atOne = off;
      strayed = Math.max(strayed, distXZ(a.pos, post));
    });
    const shot = w.releases(a.id)[0];
    console.log(`[reach40] thrown hit from 35 m: ${before.toFixed(0)}° off at the hit, within 10° after ${faced.toFixed(2)} s (${atOne.toFixed(1)}° at 1 s); at most ${strayed.toFixed(2)} m from her post; first arrow ${shot ? (shot.time - hitAt).toFixed(2) : '—'} s after the hit`);
    expect(before, 'the fixture: she looked elsewhere').toBeGreaterThan(NINJA.visionHalfAngleDeg);
    expect(faced).toBeLessThanOrEqual(1);
    expect(atOne).toBeLessThanOrEqual(10);
    expect(strayed).toBeLessThanOrEqual(ARCHER_AI.postRadius + 0.5);
    expect(shot, 'she shoots within 5 s').toBeDefined();
  });

  it('a player who has moved 15 m aside is not known to her: she holds the place of the throw as his last known one', T, () => {
    // 15 m aside is only 23° off her look at 35 m, inside her cone: there a wall hides him. From 8 m it is 62°: out of the cone.
    const aside = (x: number) => (w: Arena) => void Object.assign(w.player.pos, at(x, 0, 0));
    const wall = () => flatLevel([solid(box3(11, 0, 2, 17, 6, 3))]);
    const rows = [
      { name: '35 m, behind a wall', r: thrownHit(35, { level: wall, onRelease: aside(15) }) },
      // (to the side she does not turn through: on the other she would see him in passing, and rightly know him)
      { name: '8 m, out of the cone', r: thrownHit(8, { onRelease: aside(-15), hold: true }) },
    ];
    for (const { name, r } of rows) {
      let seen = 0;
      let worst = 0;
      let nearest = Infinity;
      r.w.run(2, r.idle, () => {
        const g = r.a.debug();
        if (g.sinceSeen === 0) seen++;
        worst = Math.max(worst, distXZ(g.perceived!, r.from));
        nearest = Math.min(nearest, distXZ(g.perceived!, r.w.player.pos));
      });
      console.log(`[reach40] moved aside (${name}): seen on ${seen} steps in 2 s, believed at most ${worst.toFixed(2)} m from the throw's place and never nearer than ${nearest.toFixed(1)} m to him; ${draws(r.w).length} draws; ${offDeg(r.a, r.from).toFixed(1)}° off that place`);
      expect(r.a.awareness(), name).toBe('alert');
      expect(seen, name).toBe(0);
      expect(worst, name).toBeLessThan(0.1);
      expect(nearest, name).toBeGreaterThan(14);
      expect(draws(r.w).length, name).toBe(0);
      expect(offDeg(r.a, r.from), name).toBeLessThanOrEqual(10);
    }
  });

  it('a hit that carries no `thrownFrom` leaves her exactly as before, step for step against the old rule', T, () => {
    /** 6 s after a shuriken's hit from `d` m. `old`: the hit carries a place, but the belief it gives is the OLD rule's, written
     *  out by hand (his place within hitRevealRange, else where it struck her). */
    const trace = (d: number, how: 'bare' | 'old' | 'thrown') => {
      const post = at(0, 0, d);
      const w = arena([archerSpawn(4040, post, ASIDE, { watch: asideWatch(post) })], at(0, 0, 0), { player: 'stub' });
      w.run(0.1);
      const a = w.archers[0];
      const hit = makeHit(w.player, a, { kind: 'shuriken', damage: 8, knockback: 2.5, lift: 0.2 });
      if (how !== 'bare') hit.thrownFrom = { x: w.player.pos.x, y: w.player.pos.y + 1.02, z: w.player.pos.z };
      if (how === 'old') {
        const believed = distXZ(w.player.pos, a.pos) <= ARCHER_AI.hitRevealRange ? { ...w.player.pos } : { x: hit.pos.x, y: a.pos.y, z: hit.pos.z };
        const g = a as unknown as { becomeAlert(c: unknown, reason: string, at: Vec3 | null, ...rest: unknown[]): void };
        const real = g.becomeAlert.bind(a);
        g.becomeAlert = (c, reason, p, ...rest) => real(c, reason, reason === 'hit' ? believed : p, ...rest);
      }
      deliverHit(w.ctx(), a, hit);
      const steps: string[] = [];
      w.run(6, undefined, () => void steps.push(JSON.stringify([a.pos, a.vel, a.debug(), a.view()])));
      return steps;
    };
    const differs = (x: string[], y: string[]) => x.findIndex((s, i) => s !== y[i]);
    const far = differs(trace(35, 'bare'), trace(35, 'old'));
    const near = differs(trace(3, 'bare'), trace(3, 'old'));
    const control = differs(trace(35, 'thrown'), trace(35, 'old'));
    console.log(`[reach40] no thrownFrom against the old rule: first differing step at 35 m ${far}, at 3 m ${near} (-1: none); with thrownFrom at 35 m ${control}`);
    expect(far).toBe(-1);
    expect(near).toBe(-1);
    expect(control, 'the comparison can tell the two rules apart').toBeGreaterThanOrEqual(0);
  });
});

describe('4. the sign', () => {
  it("at 40 m `telegraph: 'shoot'` and 'bowDraw' are in her view from the step of the event until the release, 0.9 s", T, () => {
    const w = posted(40);
    const a = w.archers[0];
    w.run(0.1);
    w.alertAll();
    let steps = 0;
    let last = -1;
    w.run(4, held(w, 40), () => {
      const v = a.view();
      if (!draws(w).length) {
        expect(v.telegraph, 'no sign before the event').toBeUndefined();
        return;
      }
      if (w.releases().length) {
        expect(v.telegraph, 'gone with the arrow').toBeUndefined();
        return true;
      }
      steps++;
      expect(v.telegraph).toBe('shoot');
      expect(v.anim).toBe('bowDraw');
      expect(v.animProgress).toBeGreaterThan(last);
      expect(v.animProgress).toBeLessThanOrEqual(1);
      last = v.animProgress;
      expect(v.aim).not.toBeNull();
      expect(Math.hypot(v.aim!.x, v.aim!.y, v.aim!.z)).toBeCloseTo(1, 6);
      expect(v.aim!.z, 'the bow points at him').toBeLessThan(-0.9);
    });
    expect(draws(w)).toHaveLength(1);
    expect(w.releases()).toHaveLength(1);
    const e = draws(w)[0];
    const warned = w.releases()[0].time - e.time;
    console.log(`[reach40] the sign at 40 m: event duration ${e.p.duration} s, in the view on ${steps} steps (${(steps * FIXED_DT).toFixed(3)} s), release ${warned.toFixed(3)} s after the event`);
    expect(e.p.enemyId).toBe(a.id);
    expect(e.p.duration).toBe(0.9);
    expect(warned).toBeCloseTo(0.9, 6);
    expect(steps * FIXED_DT).toBeCloseTo(0.9, 6);
  });
});

describe('5. without watch points', () => {
  it('an archer 38 m off still closes in to her band, as with the old numbers (and may now shoot on the way)', T, () => {
    const go = () => {
      const w = arena([archerSpawn(4060, at(0, 0, 38), PI)], at(0, 0, 0));
      const a = w.archers[0];
      w.run(0.1);
      w.alertAll();
      let inBand = Infinity;
      const t0 = w.sim.time;
      w.run(12, undefined, () => {
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5); // (he only stands there: what is measured is her walk)
        if (inBand === Infinity && distXZ(a.pos, w.player.pos) <= ARCHER.preferMax + 1.5) inBand = w.sim.time - t0;
      });
      return { inBand, end: distXZ(a.pos, w.player.pos), early: w.releases().filter((e) => e.time - t0 < inBand).length };
    };
    const now = go();
    const old = withOld(go);
    const say = (r: ReturnType<typeof go>) => `in her band after ${r.inBand.toFixed(2)} s, ${r.end.toFixed(1)} m off at 12 s, ${r.early} arrows on the way`;
    console.log(`[reach40] no watch points, from 38 m: ${say(now)} (old numbers: ${say(old)})`);
    for (const r of [now, old]) {
      expect(r.inBand).toBeLessThan(12);
      expect(r.end).toBeLessThanOrEqual(ARCHER.preferMax + 1.5); // (the band is bow to chest, and she stops within ARCHER_AI.arrive)
      expect(r.end).toBeGreaterThanOrEqual(ARCHER.preferMin - 1);
    }
  });
});

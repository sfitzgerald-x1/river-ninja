// Regressions for the enemies v2 review (B9–B12 climbing, S16–S21, awareness reasons, the flinch rule).
import { describe, expect, it } from 'vitest';
import type { Actor, Solid, ZoneKind } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { STAR_RULE_OFF } from '../shared/starGuard';
import { NINJA } from '../shared/tuning';
import { stubShuriken } from '../shared/testing/stubs';
import { CLIMB, createNinja, NINJA_AI, NinjaActor, squadFor } from './index';
import { PURSUIT } from './nav';
import { at, flatLevel, setup, setupReal, solid, spawn, zone } from './testkit';

const PI = Math.PI;
const R = 0.35;
const climbable = (b: ReturnType<typeof box3>): Solid => ({ ...solid(b), climbable: true });
/** The reviewer's common fixture: flat level, a climbable 5 m wall z 4…18, ninja at the origin, player on top. */
const WALL = () => climbable(box3(-9, 0, 4, 9, 5, 18));

type W = ReturnType<typeof setup> | ReturnType<typeof setupReal>;
const alertAll = (w: W) => {
  w.run(0.05);
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
};
const overlapsVertically = (a: Actor, b: Actor) => Math.abs(a.pos.y - b.pos.y) < 1.7;

describe('B9 — the climb never passes through solid geometry', () => {
  const run = (extra: Solid[]) => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(0, 5, 9), flatLevel([WALL(), ...extra]));
    alertAll(w);
    const n = w.ninjas[0];
    let free = true;
    const anims = new Set<string>();
    const frontX: number[] = []; // x of every climb / mantle frame on the overhung front face (z < 4)
    w.run(8, emptyInput(), () => {
      const a = n.view().anim;
      anims.add(a);
      if ((a === 'climb' || a === 'mantle') && n.pos.z < 4) frontX.push(n.pos.x);
      if (!w.sim.physics.isFree(n.bounds())) free = false;
    });
    return { n, free, anims, frontX };
  };
  it('a full-width lip just past the edge refuses every column of that face; the body is free on every step', () => {
    const r = run([solid(box3(-9, 5.5, 4.05, 9, 6, 4.25))]);
    expect(r.free).toBe(true);
    expect(r.frontX).toEqual([]); // (v3 pursuit may still use a clear column on a side face)
  });
  it('a partial lip: climbs a clear column beside it, free on every step', () => {
    const r = run([solid(box3(-9, 5.5, 4.05, 0.5, 6, 4.25))]);
    expect(r.free).toBe(true);
    expect(r.frontX.length).toBeGreaterThan(0);
    expect(Math.min(...r.frontX)).toBeGreaterThan(0.5 + R);
  });
  it('an ordinary full-width overhang and a blocked landing stay refused (the ninja may use a clear side face)', () => {
    const over = run([solid(box3(-9, 4.6, 3.0, 9, 5.0, 4))]);
    expect(over.frontX).toEqual([]);
    expect(over.free).toBe(true);
    const landing = run([solid(box3(-9, 5, 4, 9, 7, 5.5))]);
    expect(landing.frontX).toEqual([]);
    expect(landing.free).toBe(true);
  });
});

describe('B10 — a climber never mantles into a living body', () => {
  const barrier = () => solid(box3(-9, 5, 5.01, 9, 7, 5.3));
  const check = (w: W, climber: NinjaActor, others: Actor[]) => {
    let min = Infinity;
    let topAt = -1;
    let climbFrames = 0;
    let wasClimbing = false;
    w.run(9, emptyInput(), () => {
      // the climb itself (hop, face, mantle) and the first grounded frame after the mantle: kinematic and validated
      // against bodies; once on its feet the shared soft body separation applies
      const climbing = ['climbJump', 'climb', 'mantle'].includes(climber.debug().action);
      const landing = wasClimbing && !climbing && climber.view().grounded;
      if (climbing) climbFrames++;
      for (const o of others) if ((climbing || landing) && o.alive() && overlapsVertically(climber, o)) min = Math.min(min, distXZ(climber.pos, o.pos));
      if (topAt < 0 && climber.pos.y > 4.9 && climber.view().grounded) topAt = w.sim.time;
      wasClimbing = climbing;
    });
    expect(climbFrames).toBeGreaterThanOrEqual(1);
    return { min, topAt };
  };
  for (const withBarrier of [true, false]) {
    it(`the real player pinned on the landing${withBarrier ? ' against a barrier' : ''}: separation ≥ 0.68 m throughout`, () => {
      const w = setupReal([spawn(900, at(0, 0, 0), 0)], at(0, 5, 4.65), flatLevel(withBarrier ? [WALL(), barrier()] : [WALL()]));
      alertAll(w);
      const r = check(w, w.ninjas[0], [w.player]);
      expect(r.min).toBeGreaterThanOrEqual(2 * R - 0.02);
      expect(r.topAt).toBeGreaterThan(0); // it used an adjacent clear column
    });
    it(`a standing squad-mate on the landing${withBarrier ? ' against a barrier' : ''}: separation ≥ 0.68 m throughout`, () => {
      const w = setup([spawn(900, at(0, 0, 0), 0), spawn(901, at(0, 5, 4.65), PI)], at(0, 5, 9), flatLevel(withBarrier ? [WALL(), barrier()] : [WALL()]));
      w.run(0.05);
      w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
      const r = check(w, w.ninjas[0], [w.ninjas[1], w.player]);
      expect(r.min).toBeGreaterThanOrEqual(2 * R - 0.02);
      expect(r.topAt).toBeGreaterThan(0);
    });
  }
  it('a body stepping onto the landing mid-climb: the climber holds below the edge ≤ 1 s, then drops and releases the token', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(0, 5, 9), flatLevel([WALL(), barrier()]));
    alertAll(w);
    const n = w.ninjas[0];
    for (let i = 0; i < 600 && !(n.view().anim === 'climb' && n.pos.y > 2); i++) w.step();
    expect(n.view().anim).toBe('climb');
    // a body appears right on the landing of its column
    const blocker = createNinja(spawn(950, at(n.pos.x, 5, 4.65), PI, { groupId: 7 }), w.sim.level, { shuriken: stubShuriken });
    w.sim.add(blocker);
    let min = Infinity;
    let dropped = -1;
    const t0 = w.sim.time;
    w.run(2, emptyInput(), () => {
      if (overlapsVertically(n, blocker)) min = Math.min(min, distXZ(n.pos, blocker.pos));
      if (dropped < 0 && n.view().anim !== 'climb' && n.view().anim !== 'mantle') dropped = w.sim.time - t0;
    });
    expect(min).toBeGreaterThanOrEqual(2 * R - 0.02);
    expect(dropped).toBeGreaterThan(0);
    expect(dropped).toBeLessThanOrEqual(CLIMB.blockedHold + 0.6);
    expect(squadFor(w.sim.physics, 1).climbers.size).toBe(0);
  });
});

describe('B11 — no climbing into deep water or kill volumes', () => {
  for (const kind of ['deepWater', 'killVolume'] as ZoneKind[]) {
    it(`${kind} over the whole front edge: no climb into it (and never inside it)`, () => {
      const w = setup([spawn(900, at(0, 0, -6), 0)], at(0, 5, 9), flatLevel([WALL()], [zone(kind, box3(-9, 5, 4, 9, 7, 5.5))]));
      alertAll(w);
      const n = w.ninjas[0];
      const front: number[] = [];
      w.run(8, emptyInput(), () => {
        const a = n.view().anim;
        if ((a === 'climb' || a === 'mantle') && n.pos.z < 4) front.push(n.pos.x);
        expect(w.sim.physics.inZone(n.bounds(), kind)).toBe(false);
      });
      expect(front).toEqual([]);
      expect(n.alive()).toBe(true);
    });
    it(`${kind} over part of the top: it uses a safe neighbouring column`, () => {
      const w = setup([spawn(900, at(0, 0, 0), 0)], at(4, 5, 9), flatLevel([WALL()], [zone(kind, box3(-9, 5, 4, 1, 7, 5.5))]));
      alertAll(w);
      const n = w.ninjas[0];
      let landedX = NaN;
      w.run(8, emptyInput(), () => {
        expect(w.sim.physics.inZone(n.bounds(), kind)).toBe(false);
        if (Number.isNaN(landedX) && n.pos.y > 4.9 && n.view().grounded) landedX = n.pos.x;
      });
      expect(n.alive()).toBe(true);
      expect(landedX).toBeGreaterThan(1 + R);
    });
  }
});

describe('B12 — a blocked approach never hogs the climb token', () => {
  it('the ninja cut off by deep water gives way: the second is up the 3 m wall within 6 s of the alert', () => {
    const level = flatLevel([climbable(box3(-40, 0, 5, 40, 3, 15))], [zone('deepWater', box3(-6, -1, 1.5, 6, 1, 2))]);
    const w = setup([spawn(900, at(0, 0, 0), 0), spawn(901, at(10, 0, 2), 0)], at(0, 3, 5.38), level);
    alertAll(w);
    const t0 = w.sim.time;
    let second = -1;
    const sq = squadFor(w.sim.physics, 1);
    w.run(6, emptyInput(), () => {
      const n = w.ninjas[1];
      if (second < 0 && n.pos.y > 2.9 && n.view().grounded) second = w.sim.time - t0;
      // a token is only held by a ninja approaching or on its way up — never by one stuck in place (bounded)
      for (const id of sq.climbers) expect(w.ninjas.find((m) => m.id === id)!.debug().role).toBe('climb');
    });
    expect(second).toBeGreaterThan(0);
    expect(second).toBeLessThan(6);
  });
});

describe('S16 — backing away from a perch never walks down a near-vertical terrain drop', () => {
  it('a 12 m terrain drop behind the throw band: nobody descends', () => {
    const h = (_x: number, z: number) => (z >= -3 ? 0 : z <= -4 ? -12 : (z + 3) * 12);
    const w = setup(
      [spawn(960, at(-2, 0, 2), PI), spawn(961, at(2, 0, 2), PI), spawn(962, at(-4, 0, 0), PI), spawn(963, at(4, 0, 0), PI)],
      at(0, 5, 6),
      flatLevel([solid(box3(-9, 0, 4, 9, 5, 18))], [], h),
    );
    alertAll(w);
    let minY = Infinity;
    w.run(12, emptyInput(), () => {
      for (const n of w.ninjas) minY = Math.min(minY, n.pos.y);
    });
    expect(minY).toBeGreaterThan(-0.5);
  });
});

describe('S19 — the perch throw band and its goal stay inside the alert vision range', () => {
  const tower = (h: number) => {
    const w = setup([spawn(900, at(10, 0, 0), -PI / 2)], at(0, h, 0), flatLevel([solid(box3(-2, 0, -2, 2, h, 2))]));
    alertAll(w);
    const n = w.ninjas[0];
    let maxGoal = 0;
    let maxPos = 0;
    let throwGoals = 0;
    w.run(8, emptyInput(), () => {
      const d = n.debug();
      if (d.goal) maxGoal = Math.max(maxGoal, distXZ(d.goal, w.player.pos));
      if (d.goal && (d.role === 'throw' || d.role === 'hold')) throwGoals++;
      maxPos = Math.max(maxPos, distXZ(n.pos, w.player.pos));
    });
    return { maxGoal, maxPos, throwGoals, n };
  };
  // (S43: alert throwers look up to NINJA_AI.alertUpDeg, so the impossible perch is now ~30 m, not 16 m)
  it('a 30 m tower (sight angle impossible): no throw-band destination is requested; goals and position ≤ 23 m', () => {
    const r = tower(30);
    expect(r.throwGoals).toBe(0);
    expect(r.maxGoal).toBeLessThanOrEqual(NINJA.visionRangeAlert - 1 + 1e-6);
    expect(r.maxPos).toBeLessThanOrEqual(NINJA.visionRangeAlert - 1 + 0.5);
  });
  it('an 8 m tower: the requested destination and the position stay inside the capped band', () => {
    const r = tower(8);
    expect(r.throwGoals).toBeGreaterThan(0);
    expect(r.maxGoal).toBeLessThanOrEqual(NINJA.visionRangeAlert - 1 + 1e-6);
    expect(r.maxPos).toBeLessThanOrEqual(NINJA.visionRangeAlert - 1 + 0.5);
  });
});

describe('S17 / S18 / S21 — body discovery', () => {
  const kill = (w: W, n: NinjaActor) => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'assassination', damage: NINJA.hp, knockback: 0, heavy: true }));
  it('S17: a body beyond deep water is never "found": suspicious (body), look-around, no alarm, no shout', () => {
    const level = flatLevel([], [zone('deepWater', box3(-50, -1, 3, 50, 1, 4.5))]);
    const w = setup([spawn(900, at(0, 0, 0), 0), spawn(901, at(0, 0, 7), 0), spawn(902, at(8, 0, -6), PI)], at(-50, 0, -50), level);
    w.sim.player = null;
    w.run(0.05);
    kill(w, w.ninjas[1]);
    w.run(20);
    const seq = w.events('awareness', (p) => p.enemyId === 900).map((e) => `${e.p.level}:${e.p.reason}`);
    expect(seq[0]).toBe('suspicious:body');
    expect(seq).not.toContain('alert:body');
    expect(w.awarenessOf(902)).toEqual([]);
  });
  it('S18: a SEARCHING ninja that discovers a corpse raises the body alarm on arrival, with exactly one delayed shout', () => {
    const w = setup([spawn(900, at(0, 0, 0), PI), spawn(901, at(0, 0, 7), 0), spawn(902, at(8, 0, -6), PI)], at(-50, 0, -50), flatLevel());
    w.sim.player = null;
    w.run(0.05);
    const a = w.ninjas[0];
    a.notice(w.ctx(), at(0, 0, -3), 'group'); // alerted by a relayed position: no shout of its own
    for (let i = 0; i < 600 && a.awareness() !== 'searching'; i++) w.step();
    expect(a.awareness()).toBe('searching');
    kill(w, w.ninjas[1]);
    a.yaw = 0; // facing the corpse
    w.step();
    expect(a.debug().bodiesSeen).toEqual([901]);
    w.run(8);
    const alarm = w.events('awareness', (p) => p.enemyId === 900 && p.level === 'alert' && p.reason === 'body');
    expect(alarm).toHaveLength(1);
    expect(distXZ(a.pos, at(0, 0, 7))).toBeLessThan(NINJA_AI.bodyFoundRange + 0.5);
    // exactly one delayed shout: 902 (facing away from the body) is alerted once, by the group, shoutDelay later
    const alerts902 = w.events('awareness', (p) => p.enemyId === 902 && p.level === 'alert');
    expect(alerts902).toHaveLength(1);
    expect(alerts902[0].p.reason).toBe('group');
    expect(alerts902[0].time - alarm[0].time).toBeGreaterThanOrEqual(NINJA.shoutDelay - 1e-6);
  });
  it('S21: discovery only looks at the squad (a corpse of another group is ignored)', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0), spawn(901, at(0, 0, 7), 0, { groupId: 9 })], at(-50, 0, -50), flatLevel());
    w.sim.player = null;
    w.run(0.05);
    kill(w, w.ninjas[1]);
    w.run(2);
    expect(w.awarenessOf(900)).toEqual([]);
  });
});

describe('S20 — the climb token', () => {
  it('a 3-ninja squad at the 12 m cliff: real attaches (≤ PURSUIT.maxInTransit) + landing; the three token sets are pairwise disjoint on every frame', () => {
    const w = setup([spawn(900, at(12, 0, 74), 0), spawn(901, at(14, 0, 74), 0), spawn(902, at(10, 0, 74), 0)], at(12, 12, 86));
    alertAll(w);
    const sq = squadFor(w.sim.physics, 1);
    let attached = 0;
    let landed = false;
    w.run(9, emptyInput(), () => {
      const sets = [sq.melee, sq.throwers, sq.climbers];
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) for (const id of sets[i]) expect(sets[j].has(id)).toBe(false);
      expect(sq.climbers.size).toBeLessThanOrEqual(PURSUIT.maxInTransit);
      attached = Math.max(attached, w.ninjas.filter((n) => n.view().anim === 'climb').length);
      if (w.ninjas.some((n) => n.pos.y > 11.9 && n.view().grounded)) landed = true;
    });
    expect(attached).toBeGreaterThanOrEqual(1);
    expect(attached).toBeLessThanOrEqual(PURSUIT.maxInTransit);
    expect(landed).toBe(true);
  });
  it('a visible 5 m perch: another squad member throws while the first one climbs', () => {
    // four: two may pursue (PURSUIT.maxInTransit), the others cover from below
    const w = setup([spawn(900, at(0, 0, 0), 0), spawn(901, at(-4, 0, -6), 0), spawn(902, at(4, 0, -6), 0), spawn(903, at(0, 0, -9), 0)], at(0, 5, 4.8), flatLevel([WALL()]));
    alertAll(w);
    let throwsWhileClimbing = 0;
    w.run(8, emptyInput(), () => {
      const climber = w.ninjas.find((n) => n.debug().role === 'climb'); // approaching its column or on the wall
      if (!climber) return;
      const t = w.sim.time;
      // a throw started (telegraph) or released by another member on this very step
      throwsWhileClimbing += w.events('enemyTelegraph', (p) => p.kind === 'throw' && p.enemyId !== climber.id).filter((e) => e.time > t - 1 / 60 - 1e-9 && e.time <= t + 1e-9).length;
      throwsWhileClimbing += w.events('throw', (p) => p.ownerId !== climber.id).filter((e) => e.time > t - 1 / 60 - 1e-9 && e.time <= t + 1e-9).length;
    });
    expect(throwsWhileClimbing).toBeGreaterThanOrEqual(1);
  });
});

describe('A — every awareness event carries its reason', () => {
  it('sight, noise, hit, group shout, body', () => {
    // sight: standing in front at close range
    const s = setup([spawn(900, at(0, 0, 0), 0)], at(0, 0, 3), flatLevel());
    s.run(2);
    expect(s.events('awareness', (p) => p.enemyId === 900).map((e) => `${e.p.level}:${e.p.reason}`).slice(0, 2)).toEqual(['suspicious:sight', 'alert:sight']);
    // noise: a noise notice
    const n = setup([spawn(900, at(0, 0, 0), 0)], at(-50, 0, -50), flatLevel());
    n.run(0.05);
    n.ninjas[0].notice(n.ctx(), at(0, 0, -5), 'noise');
    expect(n.events('awareness')[0].p.reason).toBe('noise');
    // hit + the group shout it triggers
    const h = setup([spawn(900, at(0, 0, 0), 0), spawn(901, at(4, 0, 0), 0)], at(-50, 0, -50), flatLevel());
    h.run(0.05);
    deliverHit(h.ctx(), h.ninjas[0], makeHit(h.player, h.ninjas[0], { kind: 'shuriken', damage: 1, knockback: 0 }));
    h.run(NINJA.shoutDelay + 0.1);
    expect(h.events('awareness', (p) => p.enemyId === 900)[0].p.reason).toBe('hit');
    expect(h.events('awareness', (p) => p.enemyId === 901)[0].p.reason).toBe('group');
    // every event of a full episode carries a reason
    h.run(15);
    for (const e of h.events('awareness')) expect(['sight', 'noise', 'hit', 'group', 'body', 'boss']).toContain(e.p.reason);
  });
});

describe('B — the flinch rule (anti-stunlock)', () => {
  const duel = () => {
    const w = setup([spawn(900, at(0, 0, 3), PI)], at(0, 0, 1.5), flatLevel());
    w.run(0.05);
    return { w, n: w.ninjas[0] };
  };
  // light hits by shuriken: the base flinch rule (a sword hit may trigger the TACTICS back-step instead)
  const light = (w: W, n: NinjaActor, dmg = 1) => {
    STAR_RULE_OFF.add('blade'); // (a second star so soon is evaded: starGuard.test.ts. Here they stand for any light hit)
    try {
      return deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: dmg, knockback: 0 }));
    } finally {
      STAR_RULE_OFF.delete('blade');
    }
  };
  const heavy = (w: W, n: NinjaActor) => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 0, heavy: true }));
  const hurtFrames = (w: W, n: NinjaActor) => {
    let f = 0;
    w.run(2, emptyInput(), () => {
      if (n.debug().action === 'hurt') f++;
    });
    return f;
  };
  it('a light hit starts a hurt of NINJA.hurtTime', () => {
    const { w, n } = duel();
    light(w, n);
    expect(n.debug().action).toBe('hurt');
    expect(Math.abs(hurtFrames(w, n) - Math.round(NINJA.hurtTime * 60))).toBeLessThanOrEqual(1);
  });
  it('a light hit during an active hurt deals damage but neither restarts nor extends it', () => {
    const { w, n } = duel();
    light(w, n);
    w.run(NINJA.hurtTime / 2);
    const hp = n.health.hp;
    light(w, n, 2);
    expect(n.health.hp).toBe(hp - 2);
    let more = 0;
    w.run(1, emptyInput(), () => {
      if (n.debug().action === 'hurt') more++;
    });
    expect(more).toBeLessThanOrEqual(Math.round((NINJA.hurtTime / 2) * 60) + 1);
  });
  it('within the immunity after a hurt, light hits deal damage but the wind-up continues and the slash comes out', () => {
    const { w, n } = duel();
    n.notice(w.ctx(), w.player.pos, 'group');
    light(w, n); // hurt at once (before any attack: no melee re-arm pending)
    expect(n.debug().action).toBe('hurt');
    for (let i = 0; i < 120 && n.debug().action !== 'windup'; i++) w.step();
    // the hurt is over and it winds up again inside the immunity window (still in melee range)
    expect(n.debug().action).toBe('windup');
    expect(n.debug().flinchImmunity).toBeGreaterThan(0);
    const swipes0 = w.events('swipe', (p) => p.ownerId === 900).length;
    const hp = n.health.hp;
    light(w, n);
    expect(n.health.hp).toBe(hp - 1);
    expect(n.debug().action).toBe('windup');
    w.run(NINJA.slashTelegraph + NINJA.slashActive + 0.1);
    expect(w.events('swipe', (p) => p.ownerId === 900).length).toBeGreaterThan(swipes0);
  });
  it('inside the immunity window a light hit never interrupts; once it lapses, light hits flinch again', () => {
    const { w, n } = duel();
    light(w, n);
    w.run(NINJA.hurtTime + 0.02);
    expect(n.debug().action).not.toBe('hurt');
    expect(n.debug().flinchImmunity).toBeGreaterThan(0);
    const hp = n.health.hp;
    light(w, n);
    expect(n.health.hp).toBe(hp - 1);
    expect(n.debug().action).not.toBe('hurt');
    w.run(0.6);
    expect(n.debug().flinchImmunity).toBe(0);
    light(w, n);
    expect(n.debug().action).toBe('hurt');
  });
  it('heavy hits always stagger — during a hurt and inside the immunity — and clear the immunity; none follows a stagger (S25)', () => {
    const { w, n } = duel();
    light(w, n);
    heavy(w, n); // during a hurt
    expect(n.debug().action).toBe('stagger');
    expect(n.debug().flinchImmunity).toBe(0);
    w.run(NINJA.staggerTime + 0.02);
    // the player earned the opening: no immunity after a stagger, the next light hit flinches normally
    expect(n.debug().flinchImmunity).toBe(0);
    light(w, n);
    expect(n.debug().action).toBe('hurt');
    w.run(NINJA.hurtTime + 0.02);
    expect(n.debug().flinchImmunity).toBeGreaterThan(0);
    heavy(w, n); // inside the immunity
    expect(n.debug().action).toBe('stagger');
    expect(n.debug().flinchImmunity).toBe(0);
  });
  it('S25: a light hit during a stagger deals damage and leaves the stagger and its timer untouched; a heavy restarts it', () => {
    const { w, n } = duel();
    heavy(w, n);
    w.run(0.1);
    const hp = n.health.hp;
    light(w, n, 2);
    expect(n.health.hp).toBe(hp - 2);
    expect(n.debug().action).toBe('stagger');
    let frames = 0;
    w.run(1, emptyInput(), () => {
      if (n.debug().action === 'stagger') frames++;
    });
    expect(Math.abs(frames - Math.round((NINJA.staggerTime - 0.1) * 60))).toBeLessThanOrEqual(1);
    // heavy restarts it
    const b = duel();
    heavy(b.w, b.n);
    b.w.run(0.3);
    heavy(b.w, b.n);
    let f2 = 0;
    b.w.run(1.2, emptyInput(), () => {
      if (b.n.debug().action === 'stagger') f2++;
    });
    expect(Math.abs(f2 - Math.round(NINJA.staggerTime * 60))).toBeLessThanOrEqual(1);
  });
  it('a climber is knocked off by any hit, even inside the immunity window', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(0, 5, 9), flatLevel([WALL()]));
    w.run(0.05);
    const n = w.ninjas[0];
    light(w, n); // hurt → immunity; then the relayed player position (newer than the hit estimate)
    w.run(NINJA.hurtTime + 0.02);
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 600 && n.view().anim !== 'climb'; i++) w.step();
    expect(n.view().anim).toBe('climb');
    w.run(0.2);
    n['flinchImmunity'] = 0.4; // inside the window (forced: the approach outlasts the real one)
    light(w, n);
    expect(n.debug().action).toBe('fall'); // v3: knocked off, it falls and staggers on landing
    expect(n.debug().holdsClimb).toBe(false);
  });
});

describe('climbs start from the AIR (user rule)', () => {
  it('every climb starts with a hop: jump event, airborne attach (12 m cliff, 8 m fort wall, 5 m wall)', () => {
    const fixtures: [ReturnType<typeof setup>, string][] = [
      [setup([spawn(900, at(12, 0, 74), 0)], at(12, 12, 86)), 'cliff'],
      [setup([spawn(900, at(12, 0, 146), 0)], at(15, 8, 150.75)), 'fort wall'],
      [setup([spawn(900, at(0, 0, 0), 0)], at(0, 5, 9), flatLevel([WALL()])), '5 m wall'],
    ];
    for (const [w, name] of fixtures) {
      alertAll(w);
      let attachY = -1;
      const n = w.ninjas[0];
      w.run(8, emptyInput(), () => {
        if (attachY < 0 && n.view().anim === 'climb') attachY = n.pos.y;
      });
      // the testkit invariant throws on any attach without a hop; here: it happened, and the column starts in the air
      expect(w.climbStarts(), name).toBeGreaterThanOrEqual(1);
      expect(attachY, name).toBeGreaterThan(1.5);
    }
  });
  it('a ninja in a 0.9 m slot flush against the face (no standing room to jump) does not climb', () => {
    const slotWall = solid(box3(-9, 0, 2.2, 9, 3, 3.1)); // 0.9 m in front of the climbable face at z 4
    // Close both ends of the 0.9 m slot so the test actually tests the slot (with open ends, the ninja walked out x = −9.38 and jumped from the open)
    const endW = solid(box3(-9.6, 0, 2.2, -9, 3, 4));
    const endE = solid(box3(9, 0, 2.2, 9.6, 3, 4));
    const w = setup([spawn(900, at(0, 0, 3.55), 0)], at(0, 5, 9), flatLevel([WALL(), slotWall, endW, endE]));
    alertAll(w);
    const anims = new Set<string>();
    w.run(6, emptyInput(), () => anims.add(w.ninjas[0].view().anim));
    expect(anims.has('climb')).toBe(false);
    expect(w.climbStarts()).toBe(0);
  });
  for (const [hTrunk, tagged] of [[9, false], [1.8, true]] as const)
  it(`tree trunks (${hTrunk} m${tagged ? ", tag 'trunk'" : ''}): a patrol through a dense grove of 0.6–1.1 m trunks keeps looping (never stuck)`, () => {
    const trunks: Solid[] = [];
    for (let x = -12; x <= 12; x += 3)
      for (let z = -12; z <= 12; z += 3) {
        const w = 0.6 + (((x * 7 + z * 13) % 6) + 6) % 6 * 0.1; // 0.6…1.1 m
        const ox = ((z / 3) % 2) * 1.2; // staggered rows
        const t = solid(box3(x + ox - w / 2, 0, z - w / 2, x + ox + w / 2, hTrunk, z + w / 2), 'wood');
        trunks.push(tagged ? { ...t, tag: 'trunk' } : t);
      }
    const route = [at(-10, 0, -10.5), at(10, 0, 10.5), at(10, 0, -10.5), at(-10, 0, 10.5)];
    const w = setup([spawn(900, route[0], 0, { patrol: route })], at(-50, 0, -50), flatLevel(trunks));
    w.sim.player = null;
    const n = w.ninjas[0];
    let still = 0;
    let maxStill = 0;
    let last = { ...n.pos };
    let visited = 0;
    let idx = -1;
    w.run(90, emptyInput(), () => {
      const moved = distXZ(n.pos, last) > 0.02;
      last = { ...n.pos };
      still = moved ? 0 : still + 1 / 60;
      maxStill = Math.max(maxStill, still);
      const d = n.debug();
      if (d.routeIdx !== idx) {
        idx = d.routeIdx;
        visited++;
      }
    });
    expect(n.debug().route).not.toBeNull(); // no point was given up as unreachable
    expect(visited).toBeGreaterThanOrEqual(8); // two full loops
    expect(maxStill).toBeLessThan(2.5); // patrol pauses are 1.5 s
  });
});

// THE BLUE KNIGHT's ENTRANCE (`enter` / `skipEnter` / `restart`): Summer's keeper walks out of his door and raises his guard, harmless and
// unharmed, never within 6 m of the player; and nothing of it for a heavy nobody calls it on. The real heavy against the stub player.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { squadFor } from '../enemies';
import { setCompanyWaits } from '../shared/battle';
import { deliverHit, makeHit, NO_HIT } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { HEAVY } from '../shared/tuning';
import { HEAVY_ENTRANCE, type HeavyActor } from './heavy';
import { at, flatLevel, setup, solid, spawn } from './testkit';

const G = 78, ID = 8001, X = 43.5, PI = Math.PI;
const POST = at(X, 80, 832); // behind his door
const FROM = at(X, 80, 835.3), TO = at(X, 80, 843);
const FAR = at(X, 80, 860);
const CLEAR = 6;
const RAISE = Math.round(HEAVY_ENTRANCE.raise / FIXED_DT);

type World = ReturnType<typeof setup>;
const entranceOf = (h: HeavyActor) => (h as unknown as { entrance: object | null }).entrance;
const steps = (secs: number) => Math.ceil(secs / FIXED_DT - 1e-6);

/** Summer's floor at y 80, his door (3 m wide) at z 835, and the battle's ground round all of it. */
function garden(playerAt: Vec3 = FAR, extraSolids: Level['solids'] = []) {
  const battles: Battle[] = [{ groupId: G, gap: 0.4, ground: [box3(20, 0, 826, 67, 0, 874)] }];
  const level: Level = {
    ...flatLevel([solid(box3(30, 80, 834.5, 42, 85, 835.5)), solid(box3(45, 80, 834.5, 57, 85, 835.5)), ...extraSolids]),
    bounds: box3(0, 50, 780, 100, 140, 880),
    terrain: terrainFromFn(0, 780, 1, 101, 101, () => 80),
    battles,
  };
  const s = spawn(ID, POST, 0, 'heavy', { groupId: G });
  level.spawns = { player: { ...playerAt }, playerYaw: PI, enemies: [s] };
  const w = setup([s], playerAt, level, PI);
  w.step(); // (everybody is placed)
  return { w, h: w.heavies[0] };
}
const put = (w: World, x: number, z: number) => {
  Object.assign(w.player.pos, { x, z });
  Object.assign(w.player.vel, at(0, 0, 0));
};
const turnOf = (w: World) => squadFor(w.sim.physics, G).turn?.current() ?? null;
const tells = (w: World) => w.events('enemyTelegraph', (p) => p.enemyId === ID);

/** Nothing of an attack is about him, he has no turn, and nobody can aim at him. */
function harmless(w: World, h: HeavyActor, why: string): void {
  const v = h.view(), d = h.debug();
  expect([v.telegraph, v.telegraphCommitted, v.untargetable, h.untargetableNow()], why).toEqual([undefined, false, true, true]);
  expect([d.action, d.attack, d.volume, d.holdsMelee, d.shoveQueued], why).toEqual(['none', null, null, false, false]);
  expect(h.alive(), why).toBe(true);
  expect(turnOf(w), why).not.toBe(ID);
}
/** He stands ready to fight. */
function ready(w: World, h: HeavyActor, why = ''): void {
  const v = h.view();
  expect(entranceOf(h), why).toBeNull();
  expect([v.anim, v.guard, v.grounded, v.awareness, v.untargetable], why).toEqual(['idle', 'deflect', true, 'alert', undefined]);
  expect(v.vel, why).toEqual(at(0, 0, 0));
  expect([h.debug().action, h.debug().attack], why).toEqual(['none', null]);
  expect([h.hp(), h.poise], why).toEqual([HEAVY.hp, HEAVY.poise]);
  expect(turnOf(w), why).not.toBe(ID);
}

// ------------------------------------------------------------------------------------------------------------------ 1
describe('1. the walk and the guard', () => {
  it('7.7 m at 3 m/s and 0.4 s of raising his guard: under 3 s, facing north, no warning', () => {
    const { w, h } = garden();
    const secs = h.enter(w.ctx(), FROM, TO);
    expect(secs).toBeCloseTo(7.7 / 3 + 0.4, 6);
    expect(secs).toBeLessThanOrEqual(3);
    expect(distXZ(h.pos, FROM)).toBeLessThan(1e-9);
    const all = steps(secs), stops = all - RAISE;
    let z = h.pos.z;
    for (let i = 1; i <= all; i++) {
      const why = `step ${i}`;
      harmless(w, h, why);
      w.step();
      const v = h.view(), went = h.pos.z - z;
      z = h.pos.z;
      expect(v.yaw, why).toBeCloseTo(0, 9);
      expect(v.guard, why).toBe('deflect');
      expect(h.pos.x, why).toBeCloseTo(X, 6);
      if (i <= stops) expect(went, why).toBeCloseTo(3 * FIXED_DT, 4); // (even steps, no jump)
      else expect(went, why).toBeCloseTo(0, 9);
      if (i < all) expect(v.anim, why).toBe(i < stops ? 'walk' : 'alerted');
    }
    expect(distXZ(h.pos, TO)).toBeLessThan(1e-9);
    expect(h.pos.y).toBeCloseTo(80, 1);
    ready(w, h);
    expect(tells(w)).toEqual([]);
  });

  it('a longer way is walked faster: 3 s all the same; a dead one does not come', () => {
    const { w, h } = garden();
    const to = at(X, 80, 847.3), secs = h.enter(w.ctx(), FROM, to);
    expect(secs).toBeLessThanOrEqual(3 + 1e-9);
    w.run(secs);
    expect(distXZ(h.pos, to)).toBeLessThan(1e-9);
    ready(w, h);
    h.receiveHit(makeHit(w.player, h, { kind: 'drop', damage: 9999, heavy: true, knockback: 0 }), w.ctx());
    expect(h.alive()).toBe(false);
    expect(h.enter(w.ctx(), FROM, TO)).toBe(0);
    expect(entranceOf(h)).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------------------------ 2
describe('2. harmless and unharmed', () => {
  /** Every kind of blow, all through his entrance. */
  const beaten = () => {
    const { w, h } = garden();
    const all = steps(h.enter(w.ctx(), FROM, TO));
    const kinds = ['swipe', 'heavy', 'spin', 'drop', 'legSweep', 'shuriken', 'fire', 'finisher'] as const;
    for (let i = 0; i < all; i++) {
      const kind = kinds[i % kinds.length];
      const hit = makeHit(w.player, h, { kind, damage: 40, knockback: 8, heavy: kind === 'heavy' || kind === 'drop', poiseDamage: 55 });
      expect(h.receiveHit(hit, w.ctx()), `step ${i} ${kind}`).toBe(NO_HIT);
      harmless(w, h, `step ${i} ${kind}`);
      w.step();
    }
    ready(w, h); // (whole, and staggered by nothing)
    return { w, h };
  };
  it('no blow costs him health or poise, and none is counted for his riposte', () => {
    const { w, h } = beaten();
    const swipe = () => h.receiveHit(makeHit(w.player, h, { kind: 'swipe', damage: 10, knockback: 0 }), w.ctx());
    // (the second turned blow is the one he answers: a counted one from before would make it the first)
    expect(swipe()).toMatchObject({ applied: false, deflected: true });
    expect(h.debug().shoveQueued).toBe(false);
    expect(swipe()).toMatchObject({ applied: false, deflected: true });
    expect(h.debug().shoveQueued).toBe(true);
  });
  it('nor does he answer them afterwards: he fights, but shoves nobody', () => {
    const { w, h } = beaten();
    for (let i = 0; i < steps(5); i++) {
      put(w, X, h.pos.z + 2.2);
      w.player.health.hp = w.player.health.max;
      w.step();
    }
    expect(tells(w).length, 'he fights').toBeGreaterThan(0);
    expect(tells(w).filter((e) => e.p.kind === 'slash')).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 3
describe('3. never within 6 m of the player', () => {
  /** Plays it with the player standing still at `he`; how far he came (m), the nearest he was, and how far the player was moved. */
  const play = (he: Vec3) => {
    const { w, h } = garden(he);
    const was = { ...w.player.pos }, secs = h.enter(w.ctx(), FROM, TO);
    let near = distXZ(h.pos, w.player.pos);
    for (let i = 0; i < steps(secs); i++) {
      expect(entranceOf(h), `step ${i}`).not.toBeNull();
      w.step();
      near = Math.min(near, distXZ(h.pos, w.player.pos));
    }
    ready(w, h);
    return { came: h.pos.z - FROM.z, near, moved: distXZ(w.player.pos, was), secs };
  };
  it.each([['on his line, 8 m out', 0, 8, 2], ['beside his line', 3, 7, 7 - Math.sqrt(36 - 9)]])('%s: he stops 6 m off', (_, dx, dz, room) => {
    const r = play(at(X + dx, 80, FROM.z + dz));
    expect(r.near).toBeGreaterThanOrEqual(CLEAR);
    expect(r.came).toBeGreaterThan(room - 0.05);
    expect(r.came).toBeLessThanOrEqual(room);
    expect(r.secs).toBeCloseTo(r.came / 3 + 0.4, 3);
    expect(r.moved).toBeLessThan(1e-9);
  });
  it.each([['3 m past the door', 0, 3], ['5.9 m past it', 0, 5.9], ['beside it', 4, 2]])('%s: he stays in the doorway, and only raises his guard', (_, dx, dz) => {
    const r = play(at(X + dx, 80, FROM.z + dz));
    expect(r.secs).toBeCloseTo(0.4, 9);
    expect(Math.abs(r.came)).toBeLessThan(1e-9);
    expect(r.moved).toBeLessThan(1e-9);
  });
  it('the player runs at him meanwhile: he stops 6 m off, is not moved by a body in him, and is done in the same time', () => {
    const { w, h } = garden();
    const all = steps(h.enter(w.ctx(), FROM, TO));
    for (let i = 1; i <= all; i++) {
      if (i >= 60 && i < 110) put(w, X, 845);
      if (i >= 110) put(w, X, h.pos.z + 0.3); // (into his very body)
      const z = h.pos.z;
      w.step();
      if (i >= 60 && i < 110) expect(distXZ(h.pos, w.player.pos), `step ${i}`).toBeGreaterThanOrEqual(CLEAR);
      if (i >= 110) expect(Math.abs(h.pos.z - z), `step ${i}`).toBeLessThan(1e-9);
    }
    expect(845 - h.pos.z).toBeGreaterThanOrEqual(CLEAR);
    expect(845 - h.pos.z).toBeLessThan(CLEAR + 0.05);
    ready(w, h);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 4
describe('4. skipEnter', () => {
  const state = (w: World, h: HeavyActor) => ({ ...h.view(), poise: h.poise, turn: turnOf(w), entrance: entranceOf(h), debug: h.debug() });
  const PLAYERS: [string, Vec3][] = [['far off', FAR], ['on his way', at(X, 80, FROM.z + 8)], ['at the door', at(X, 80, FROM.z + 3)]];
  it.each(PLAYERS)('the player %s: skipped at any moment he is exactly as if it had run out; again, it does nothing', (_, he) => {
    const full = garden(he), secs = full.h.enter(full.w.ctx(), FROM, TO);
    for (let i = 0; i < steps(secs); i++) full.w.step();
    const done = state(full.w, full.h);
    full.h.skipEnter(full.w.ctx()); // (after its end)
    expect(state(full.w, full.h)).toEqual(done);
    const all = steps(secs);
    for (const after of [0, 1, Math.floor(all / 2), all - RAISE, all - 10, all - 1]) {
      const { w, h } = garden(he);
      h.enter(w.ctx(), FROM, TO);
      for (let i = 0; i < after; i++) w.step();
      expect(entranceOf(h), `after ${after}`).not.toBeNull();
      h.skipEnter(w.ctx());
      ready(w, h, `after ${after}`);
      expect(state(w, h), `after ${after}`).toEqual(done);
      const n = w.log.length;
      h.skipEnter(w.ctx());
      expect(state(w, h), `twice, after ${after}`).toEqual(done);
      expect(w.log.length).toBe(n);
    }
  });
  it('without an entrance it does nothing', () => {
    const { w, h } = garden(), was = state(w, h), n = w.log.length;
    h.skipEnter(w.ctx());
    expect(state(w, h)).toEqual(was);
    expect(w.log.length).toBe(n);
  });
  it('held on after its end (the runner lets him go later): he waits where he came to, not at his post', () => {
    // (fails if keepPost goes to his post: he would walk back in through his door)
    const { w, h } = garden();
    setCompanyWaits(w.sim.physics, ID, true); // (as holdEntrance does)
    w.run(h.enter(w.ctx(), FROM, TO) + 2);
    expect(distXZ(h.pos, TO)).toBeLessThan(0.01);
    expect(tells(w)).toEqual([]);
    setCompanyWaits(w.sim.physics, ID, false);
    h.skipEnter(w.ctx());
    expect(distXZ(h.pos, TO)).toBeLessThan(0.01);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 5
describe('5. restart', () => {
  it('he is behind his door again, whole and unaware, and the next entrance is the first one over again', () => {
    const { w, h } = garden();
    const play = (cut = Infinity) => {
      const secs = h.enter(w.ctx(), FROM, TO), trace = [`${secs}`];
      for (let i = 0; i < Math.min(steps(secs), cut); i++) {
        w.step();
        const v = h.view();
        trace.push(JSON.stringify([v.pos, v.vel, v.yaw, v.anim, v.animProgress, v.guard, v.hp]));
      }
      return trace;
    };
    const again = (why: string) => {
      h.restart(w.ctx());
      put(w, FAR.x, FAR.z);
      expect(entranceOf(h), why).toBeNull();
      expect([distXZ(h.pos, POST), h.yaw, h.hp(), h.poise, h.awareness()], why).toEqual([0, 0, HEAVY.hp, HEAVY.poise, 'unaware']);
      expect([h.debug().action, h.debug().shoveQueued, turnOf(w)], why).toEqual(['none', false, null]);
      w.step();
      expect(distXZ(h.pos, POST), why).toBeLessThan(1e-9);
    };
    const first = play();
    w.run(1); // (he fights on, and is hurt)
    h.health.damage(50);
    h.poise = 20;
    again('after a fight');
    expect(play()).toEqual(first);
    again('after an entrance');
    play(60);
    again('in the middle of one');
    expect(play()).toEqual(first);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 6
describe('6. where nobody calls it', () => {
  /** 15 s of two heavies against a player who comes up, circles, rolls and strikes; every step and every event of it. */
  const hash = (skips: boolean) => {
    const w = setup([spawn(8001, at(-2, 0, 8), PI), spawn(8002, at(2, 0, 9), PI)], at(0, 0, 0), flatLevel());
    let v = 2166136261 >>> 0, read = 0;
    const mix = (s: string) => {
      for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 16777619) >>> 0;
    };
    w.step();
    for (const h of w.heavies) h.notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let k = 0; k < 900; k++) {
      const p = w.player, t = k / 60, foe = w.heavies[Math.floor(t / 5) % 2], d = distXZ(p.pos, foe.pos), to = yawToward(p.pos, foe.pos);
      p.health.hp = p.health.max;
      const yaw = d > 6 || (d > 2.4 && t % 6 < 3) ? to : d < 1.6 ? to + PI : to + PI / 2;
      if (skips) for (const h of w.heavies) h.skipEnter(w.ctx());
      w.step(scriptedInput(['forward'], k % 200 === 150 ? ['dodge'] : [], [], yaw));
      if (k % 23 === 0 && distXZ(p.pos, foe.pos) < 3) deliverHit(w.ctx(), foe, makeHit(p, foe, { kind: 'swipe', damage: 8, knockback: 0 }));
      for (const h of w.heavies) {
        if (h.hp() < 60) h.health.hp = h.health.max;
        mix(`${h.pos.x},${h.pos.y},${h.pos.z},${h.yaw},${h.hp()},${h.poise},${h.awareness()};`);
        expect(entranceOf(h)).toBeNull();
        expect('untargetable' in h.view()).toBe(false);
      }
      for (; read < w.log.length; read++) mix(`${w.log[read].type}@${w.log[read].time}${JSON.stringify(w.log[read].p)}`);
    }
    return { hash: v.toString(16), tells: w.events('enemyTelegraph').length };
  };
  it('a fight of 15 s is the same step for step', () => {
    // (the hash is for the owner: the fight without skips must print the same one on the old heavy.ts)
    const plain = hash(false), skipped = hash(true);
    console.log(`[heavy entrance] 6: 15 s without it ${plain.hash}, skipEnter called every step ${skipped.hash}; ${plain.tells} attacks`);
    expect(plain.tells, 'it was a fight').toBeGreaterThan(0);
    expect(skipped).toEqual(plain);
  });

  it('on a stair when the battle is put back (restart): back behind his door whole, active climbRoute cleared, asks afresh', () => {
    const upper = at(43.5, 84.5, 848);
    const { w, h } = garden(upper, [solid(box3(40, 84, 845, 47, 84.5, 851))]);
    let asks = 0;
    h.wayPlanner = () => ({ path: () => (++asks, [at(43.5, 81.0, 844), at(43.5, 82.0, 845), at(43.5, 83.0, 846), at(43.5, 84.0, 847), { ...upper }]) });
    h.enter(w.ctx(), FROM, TO);
    h.skipEnter(w.ctx());
    h.notice(w.ctx(), upper, 'group');
    for (let i = 0; i < 60; i++) {
      Object.assign(w.player.pos, upper);
      w.step();
    }
    expect(asks, 'asked for a climb route').toBeGreaterThanOrEqual(1);
    expect((h as unknown as { climbRoute: unknown }).climbRoute, 'climbRoute active before restart').not.toBeNull();
    // Put the battle back: restart() must put him behind his door whole with no climbRoute left
    h.restart(w.ctx());
    expect((h as unknown as { climbRoute: unknown }).climbRoute, 'climbRoute cleared by dropAll on restart').toBeNull();
    expect(distXZ(h.pos, POST), 'back at post behind door').toBeLessThan(0.1);
    expect(h.hp(), 'whole').toBe(h.maxHp());
    // Enter and alert again: asks afresh
    const before = asks;
    h.enter(w.ctx(), FROM, TO);
    h.skipEnter(w.ctx());
    h.notice(w.ctx(), upper, 'group');
    for (let i = 0; i < 60; i++) {
      Object.assign(w.player.pos, upper);
      w.step();
    }
    expect(asks, 'asks afresh after restart').toBeGreaterThan(before);
  });
});

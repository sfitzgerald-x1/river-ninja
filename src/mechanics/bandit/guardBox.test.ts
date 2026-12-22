// GUARD BOX (EnemySpawn.guardBox): a bandit who stays on his own ground, lets a player go who has left it, and is not killed
// from its edge without an answer. The scenes hold a stand-in player to a path; THE MEASURE at the end is the real one.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, Rng, type Box3, type Vec3 } from '../../core/math';
import { GameEye, senseFor } from '../combat/fighter';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT, COMBAT } from '../shared/tuning';
import type { BanditActor } from './bandit';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

const PI = Math.PI;
const BOX: Box3 = box3(-8, 0, 0, 8, 0, 16);
const BIG: Box3 = box3(-14, 0, 0, 14, 0, 38);
/** From the edge a swing lands on a player this far outside: the blade and his half-width. */
const REACH = BANDIT.swing.bladeReach + 0.35;
const inside = (p: Vec3, b: Box3) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
type W = ReturnType<typeof setup>;

/** One step with the player held at `p`, alive; with `box`, every bandit's centre inside it. */
function step(w: W, p: Vec3, box: Box3 | null): void {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, 0));
  w.player.health.hp = w.player.health.max;
  w.step();
  if (box) for (const b of w.bandits()) if (!inside(b.pos, box)) throw new Error(`t ${w.sim.time.toFixed(2)}: ${b.id} outside at ${JSON.stringify(b.pos)}`);
}
/** He is walked in a straight line to `to` at a run. */
function walk(w: W, to: Vec3, box: Box3 | null, each: () => void = () => {}): void {
  const p = { ...w.player.pos };
  for (let d = distXZ(p, to); d > 1e-6; d = distXZ(p, to)) {
    const s = Math.min(d, 8.5 * FIXED_DT);
    p.x += ((to.x - p.x) / d) * s;
    p.z += ((to.z - p.z) / d) * s;
    step(w, p, box);
    each();
  }
}
const tells = (w: W, from = -Infinity) => w.events('enemyTelegraph').filter((e) => e.time > from).length;

const POSTS = [at(-3, 0, 12), at(0, 0, 13), at(3, 0, 12)];
/** Three after a player who runs past them and out over the far side, and stands 6 m outside in plain view: 20 s. */
function chase(extra: Partial<EnemySpawn>, box: Box3 | null) {
  const w = setup(POSTS.map((p, i) => spawn(9101 + i, p, 0, { groupId: 91, ...extra })), at(6.5, 0, 4));
  step(w, at(6.5, 0, 4), box);
  for (const b of w.bandits()) alertOn(w, b);
  for (let i = 0; i < 30; i++) step(w, at(6.5, 0, 4), box);
  let outAt = NaN;
  let farthest = -Infinity;
  const trace: number[] = [];
  const note = () => {
    if (Number.isNaN(outAt) && w.player.pos.z > BOX.max.z + REACH) outAt = w.sim.time;
    for (const b of w.bandits()) {
      farthest = Math.max(farthest, b.pos.z);
      trace.push(b.pos.x, b.pos.y, b.pos.z);
    }
  };
  walk(w, at(6.5, 0, 22), box, note);
  for (let i = 0; i < 20 * 60; i++) {
    step(w, at(6.5, 0, 22), box);
    note();
  }
  return { w, outAt, farthest, trace };
}

describe('a bandit with a guard box', () => {
  it('chases to the edge, lets him go 1.5 s after he is out, and walks home; nothing is begun at him out there', () => {
    const { w, outAt } = chase({ guardBox: BOX }, BOX);
    for (const [i, b] of w.bandits().entries()) {
      const after = w.events('awareness', (p) => p.enemyId === b.id).filter((e) => e.time > outAt);
      expect(after.map((e) => e.p.level), `${b.id}: let go once, and never noticed again`).toEqual(['unaware']);
      expect(after[0].time - outAt).toBeGreaterThan(1.4);
      expect(after[0].time - outAt).toBeLessThan(1.8);
      expect(b.awareness()).toBe('unaware');
      expect(distXZ(b.pos, POSTS[i]), `${b.id} home`).toBeLessThan(0.6);
    }
    expect(tells(w, outAt)).toBe(0);
  });
  it('once he is gone for 10 s it is an ordinary bandit at its post again: it may sleep; while he stands in view it may not', () => {
    const { w } = chase({ guardBox: BOX }, BOX);
    for (const b of w.bandits()) expect(b.canSleep(w.ctx()), `${b.id}, he in view`).toBe(false);
    const gone = at(6.5, 0, 58);
    for (let i = 0; i < 9 * 60; i++) step(w, gone, BOX);
    for (const b of w.bandits()) expect(b.canSleep(w.ctx()), `${b.id}, 9 s`).toBe(false);
    for (let i = 0; i < 3 * 60; i++) step(w, gone, BOX);
    for (const b of w.bandits()) expect(b.canSleep(w.ctx()), `${b.id}, 12 s`).not.toBe(false);
  });
  it('a swing begun before he left still finishes', () => {
    const w = setup([spawn(9111, at(0, 0, 11), 0, { groupId: 91, guardBox: BOX })], at(0, 0, 14.5));
    step(w, at(0, 0, 14.5), BOX);
    alertOn(w, w.bandits()[0]);
    for (let i = 0; i < 5 * 60 && tells(w) === 0; i++) step(w, at(0, 0, 14.5), BOX);
    expect(tells(w)).toBe(1);
    walk(w, at(0, 0, 22), BOX);
    for (let i = 0; i < 60; i++) step(w, at(0, 0, 22), BOX);
    expect(w.events('swipe', (p) => p.ownerId === 9111)).toHaveLength(1);
    expect(tells(w)).toBe(1);
  });
  it('he comes back in: they are after him again, and nothing begins in the first half second', () => {
    const { w } = chase({ guardBox: BOX }, BOX);
    walk(w, at(0, 0, 22), BOX);
    for (const b of w.bandits()) expect(b.awareness()).toBe('unaware');
    const before = w.sim.time;
    let backAt = NaN;
    const back = () => {
      if (Number.isNaN(backAt) && w.player.pos.z <= BOX.max.z + REACH) backAt = w.sim.time;
    };
    walk(w, at(0, 0, 14), BOX, back);
    for (let i = 0; i < 5 * 60; i++) {
      step(w, at(0, 0, 14), BOX);
      if (i === 60) for (const b of w.bandits()) expect(b.awareness(), `${b.id}`).toBe('alert');
    }
    const first = w.events('enemyTelegraph').find((e) => e.time > before);
    expect(first, 'they do fight him').toBeDefined();
    // (the event carries its own step's time, which may be one behind the clock read after that step)
    expect(first!.time - backAt).toBeGreaterThanOrEqual(0.5 - 1.5 * FIXED_DT);
  });
  it('a knockback, a push and a shove at the edge stop there as at a wall', () => {
    const him = at(6, 0, 8);
    for (const how of ['knockback', 'push', 'shove'] as const) {
      const w = setup([spawn(9121, at(7.4, 0, 8), -PI / 2, { groupId: 91, guardBox: BOX })], him);
      step(w, him, BOX);
      const b = w.bandits()[0];
      if (how === 'knockback') deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 1, knockback: 22, heavy: true }));
      if (how === 'push') b.debugPush(at(22, 0, 5));
      let most = -Infinity;
      for (let i = 0; i < 90; i++) {
        // (the shove: he presses his body into the bandit's from inside)
        step(w, how === 'shove' ? at(Math.min(7.9, b.pos.x - 0.3), 0, 8) : him, BOX);
        most = Math.max(most, b.pos.x);
      }
      expect(most, `${how}: it did reach the edge`).toBeGreaterThan(7.9);
    }
  });
  it('a player outside within reach of the edge is struck from inside', () => {
    const w = setup([spawn(9131, at(0, 0, 9), 0, { groupId: 91, guardBox: BOX })], at(0, 0, 17.5));
    for (let i = 0; i < 8 * 60; i++) step(w, at(0, 0, 17.5), BOX);
    expect(tells(w)).toBeGreaterThan(0);
    expect(w.events('hit', (p) => p.attackerId === 9131 && p.targetId === w.player.id).length).toBeGreaterThan(0);
  });
  it('hurt from outside, it goes where he cannot see it; with nothing to hide behind, out of his throwing range, and stays there', () => {
    const him = at(0, 0, -3);
    const stand = (solids: Parameters<typeof flatLevel>[0]) => {
      const w = setup([spawn(9141, at(0, 0, 7), PI, { groupId: 91, guardBox: BIG })], him, flatLevel(solids));
      for (let i = 0; i < 3; i++) step(w, him, BIG);
      const b = w.bandits()[0];
      deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'shuriken', damage: COMBAT.shurikenDamage, knockback: 0 }));
      for (let i = 0; i < 8 * 60; i++) step(w, him, BIG);
      return { w, b };
    };
    const walled = stand([solid(box3(-4, 0, 10, 4, 3, 10.6), 'stone')]);
    for (const y of [0.3, 1, 1.6]) expect(walled.w.sim.physics.lineOfSight(at(him.x, 1.2, him.z), { x: walled.b.pos.x, y: walled.b.pos.y + y, z: walled.b.pos.z }), `${y} m up, at ${JSON.stringify(walled.b.pos)}`).toBe(false);
    const open = stand([]);
    expect(distXZ(open.b.pos, him)).toBeGreaterThan(COMBAT.throwAutoRange);
    for (let i = 0; i < 15 * 60; i++) step(open.w, him, BIG);
    expect(distXZ(open.b.pos, him), 'he is still there: so is it').toBeGreaterThan(COMBAT.throwAutoRange);
  });
  it('without the field: today\'s bandit, who follows him out', () => {
    const without = chase({}, null);
    const unset = chase({ guardBox: undefined }, null);
    expect(unset.trace).toEqual(without.trace);
    expect(without.farthest).toBeGreaterThan(BOX.max.z + 1);
  });
});

/** One minute: the real player `out` m outside the middle of the side z 0, throwing at the nearest in sight as fast as his hand
 *  refills; knocked away he walks back to his place. */
function stand(seed: number, out: number) {
  const rng = new Rng(0x6b0c + seed * 131);
  const place = at(0, 0, -out);
  const w = setupReal([-4, 0, 4].map((x, i) => spawn(9201 + i, at(x + rng.range(-1.5, 1.5), 0, rng.range(7, 9)), PI, { groupId: 92, guardBox: BIG })), place, flatLevel(), 0, { check: false, autoRespawn: false });
  const foes: BanditActor[] = w.bandits();
  const eye = new GameEye(w.sim.physics, w.player, 0);
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  let next = 0;
  for (let i = 0; i < 60 * 60; i++) {
    health.hp = health.max;
    const s = senseFor(w.sim, w.player, foes, []);
    const mark = s.enemies.filter((e) => w.sim.physics.lineOfSight(at(w.player.pos.x, w.player.pos.y + 1.2, w.player.pos.z), s.chest(e))).sort((a, b) => s.dist(a) - s.dist(b))[0];
    const go = !!mark && s.t >= next && s.ammo > 0;
    if (go) next = s.t + COMBAT.throwCooldown + 0.02;
    const aim = mark ? s.chest(mark) : at(0, 1, 10);
    const keys: string[] = [];
    if (distXZ(w.player.pos, place) > 0.3) {
      const a = Math.atan2(place.x - w.player.pos.x, place.z - w.player.pos.z) - Math.atan2(aim.x - w.player.pos.x, aim.z - w.player.pos.z);
      if (Math.abs(Math.cos(a)) > 0.38) keys.push(Math.cos(a) > 0 ? 'forward' : 'back');
      if (Math.abs(Math.sin(a)) > 0.38) keys.push(Math.sin(a) > 0 ? 'left' : 'right');
    }
    w.step(eye.see(s.aim(aim, keys as never, go ? ['throw'] : [])));
    for (const b of foes) if (!inside(b.pos, BIG)) throw new Error(`seed ${seed}, t ${w.sim.time.toFixed(2)}: ${b.id} outside at ${JSON.stringify(b.pos)}`);
  }
  const swung = (id: number) => w.events('enemyTelegraph', (p) => p.enemyId === id).length > 0;
  return {
    fallen: foes.filter((b) => !b.alive()).length,
    silent: foes.filter((b) => !b.alive() && !swung(b.id)).length,
    lost: Math.max(...foes.map((b) => b.maxHp() - Math.max(0, b.hp()))),
    throws: w.events('throw', (p) => p.ownerId === w.player.id).length,
    hits: w.events('hit', (p) => p.attackerId === w.player.id && p.kind === 'shuriken').length,
  };
}

describe('the edge is no place to kill him from', () => {
  // 1.5 m out he stands within their reach (a fair fight, and they do fight it); from 3 m on no swing can answer him
  for (const out of [1.5, 3, 8])
    it(`THE MEASURE: 20 stands of a minute ${out} m outside the edge, 3 shurikens: none falls without having begun a swing`, () => {
      const kit = COMBAT as { shurikenMax: number };
      const had = kit.shurikenMax;
      kit.shurikenMax = 3;
      try {
        const rows = Array.from({ length: 20 }, (_, k) => stand(k + 1, out));
        const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
        console.log(`[guardBox] ${out} m outside: fallen ${sum((r) => r.fallen)} of 60, without an answer ${sum((r) => r.silent)} | most health lost by one ${Math.max(...rows.map((r) => r.lost))} | throws ${sum((r) => r.throws)} | hits ${sum((r) => r.hits)}`);
        expect(sum((r) => r.throws)).toBeGreaterThan(0);
        expect(sum((r) => r.silent)).toBe(0);
        if (out > REACH) expect(sum((r) => r.fallen), 'nobody dies to a player none of them can reach').toBe(0);
      } finally {
        kit.shurikenMax = had;
      }
    }, 300_000);
});

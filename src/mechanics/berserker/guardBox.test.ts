// THE BERSERKER'S OWN BOX (EnemySpawn.guardBox): his centre never leaves it by any motion, nobody kills him from outside it, and
// he comes forward as soon as the player is back in it.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { GameEye, senseFor } from '../combat/fighter';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { COMBAT } from '../shared/tuning';
import { BERSERKER as B, type BerserkerActor } from './index';
import { alert, at, flat, setup, solid, spawn, zone, type World } from './testkit';

const BOX = box3(-4.5, -1, -8, 12.5, 4, 8.5); // 17 × 16.5 m, his post at 0, 0, 0
const EAST = Math.PI / 2; // facing +X
/** His spawn with a guardBox. (Built by a cast: the field is not in this branch's contract yet.) */
const boxed = (pos: Vec3 = at(0, 0, 0), yaw = EAST, guardBox: Box3 | undefined = BOX): EnemySpawn => ({ ...spawn(701, pos, yaw), guardBox }) as EnemySpawn;
const inside = (p: Vec3, slack = 1e-6) => p.x >= BOX.min.x - slack && p.x <= BOX.max.x + slack && p.z >= BOX.min.z - slack && p.z <= BOX.max.z + slack;
const attacks = (b: BerserkerActor) => b.stats.rush + b.stats.chop + b.stats.combo;

/** One step of a player who cannot die, walking to `to` at 8 m/s (never the 6 m jump he takes for a respawn). */
function walk(w: World, to: Vec3): void {
  const p = w.player.pos;
  const d = distXZ(p, to);
  const k = d > 1e-9 ? Math.min(1, (8 * FIXED_DT) / d) : 1;
  w.player.health.hp = w.player.health.max;
  Object.assign(p, at(p.x + (to.x - p.x) * k, to.y, p.z + (to.z - p.z) * k));
  Object.assign(w.player.vel, at(0, 0, 0));
}
/** Steps until `ok`, or throws. */
function until(w: World, ok: () => boolean, max: number, each: () => void): void {
  for (let t = 0; t < max; t += FIXED_DT) {
    if (ok()) return;
    each();
    w.step();
  }
  throw new Error('never happened');
}
/** A fight with one boxed berserker, already alert. */
function fight(playerAt: Vec3, s: EnemySpawn = boxed(), level = flat()) {
  const w = setup([s], playerAt, level);
  const b = w.berserkers()[0];
  w.step();
  alert(w, b);
  return { w, b };
}
const shuriken = (w: World, b: BerserkerActor, damage: number = COMBAT.shurikenDamage): HitResultEx =>
  deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'shuriken', damage, knockback: 2.5 }));

it('without the field nothing changes: `guardBox: undefined` and no key at all give the same fight', () => {
  const trace = (s: EnemySpawn) => {
    const { w, b } = fight(at(7, 0, 0), s);
    const spots = [at(7, 0, 0), at(1, 0, 3), at(14, 0, 0)];
    const steps: number[][] = [];
    let n = 0;
    w.run(30, () => {
      walk(w, spots[Math.floor(n++ / 300) % spots.length]);
      steps.push([b.pos.x, b.pos.y, b.pos.z, b.yaw, b.hp()]);
      if (n % 400 === 0) shuriken(w, b);
    });
    expect(attacks(b)).toBeGreaterThan(3);
    return { steps, log: JSON.stringify(w.log) };
  };
  const bare = trace(spawn(701, at(0, 0, 0), EAST));
  const undef = trace({ ...spawn(701, at(0, 0, 0), EAST), guardBox: undefined } as EnemySpawn);
  expect(undef.steps).toEqual(bare.steps);
  expect(undef.log === bare.log).toBe(true); // (compared here: a difference would print both logs whole)
});

describe('he never leaves it', () => {
  it('in 90 s against a player who goes in, to the edge, just outside and far off', () => {
    const { w, b } = fight(at(5, 0, 0));
    const spots = [at(5, 0, 0), at(12.5, 0, 4), at(13.6, 0, 4), at(2, 0, -6), at(2, 0, -8.7), at(2, 0, -13), at(-3, 0, 2), at(-6, 0, 2), at(-22, 0, 6), at(0, 0, 8)];
    let n = 0;
    w.run(90, () => {
      expect(inside(b.pos), `at ${b.pos.x}, ${b.pos.z} (${b.debug().action})`).toBe(true);
      walk(w, spots[Math.floor(n++ / 540) % spots.length]);
    });
    expect(inside(b.pos)).toBe(true);
    expect(attacks(b)).toBeGreaterThanOrEqual(5);
  });

  const SIDES: [string, Vec3, Vec3][] = [
    ['+x', at(1, 0, 0), at(BOX.max.x, 0, 0)],
    ['-x', at(-1, 0, 0), at(BOX.min.x, 0, 0)],
    ['+z', at(0, 0, 1), at(0, 0, BOX.max.z)],
    ['-z', at(0, 0, -1), at(0, 0, BOX.min.z)],
  ];
  /** `m` m out from the edge point `e` (negative: inside), `side` m along the edge. */
  const from = (e: Vec3, d: Vec3, m: number, side = 0) => at(e.x + d.x * m + d.z * side, 0, e.z + d.z * m + d.x * side);
  const post = (p: Vec3) => solid(p.x - 0.3, 0, p.z - 0.3, p.x + 0.3, 3, p.z + 0.3);

  it.each(SIDES)('knocked against its %s edge at 9 and 22 m/s, with and without a post standing on it', (_name, d, e) => {
    for (const speed of [9, 22])
      for (const posted of [false, true]) {
        // (the post stands half in his way: he glances off it along the edge)
        const start = from(e, d, -1);
        const { w, b } = fight(from(e, d, -4), boxed(start), flat(posted ? [post(from(e, d, 0, 0.5))] : []));
        let farthest = -Infinity;
        for (let i = 0; i < 180; i++) {
          if (i % 60 === 0) {
            const hit: HitInfo = { attackerId: w.player.id, kind: 'swipe', damage: 1, knockback: at(d.x * speed, 0, d.z * speed), pos: { ...b.pos }, heavy: true };
            expect(b.receiveHit(hit, w.ctx()).applied).toBe(true);
          }
          walk(w, from(e, d, -4));
          w.step(); // (throws for a body in a solid)
          expect(inside(b.pos), `${speed} m/s, step ${i}: ${b.pos.x}, ${b.pos.z}`).toBe(true);
          farthest = Math.max(farthest, (b.pos.x - e.x) * d.x + (b.pos.z - e.z) * d.z);
        }
        if (!posted) expect(farthest).toBeGreaterThan(-0.45); // he did get there: within one step of the edge
      }
  });

  it('the edge never puts him into a kill zone that lies along it: he is set back where the step began', () => {
    const edge = BOX.max.x;
    const w = setup([boxed(at(edge - 3, 0, 0))], at(edge - 6, 0, 0), flat([], [zone('killVolume', edge - 0.3, -1, -8, edge + 0.3, 3, 8)]));
    const b = w.berserkers()[0];
    w.step();
    const from = at(edge - 1.2, b.pos.y, 0);
    const keep = b as unknown as { keepInBox(c: unknown, x: number, y: number, z: number): void };
    Object.assign(b.pos, at(edge + 1.5, b.pos.y, 0)); // (beyond both: the place straight in from here lies in the zone)
    keep.keepInBox(w.ctx(), from.x, from.y, from.z);
    expect([b.pos.x, b.pos.z]).toEqual([from.x, from.z]);
    // without the zone he is held at the edge itself
    const w2 = setup([boxed(at(edge - 3, 0, 0))], at(edge - 6, 0, 0));
    const b2 = w2.berserkers()[0];
    w2.step();
    Object.assign(b2.pos, at(edge + 1.5, b2.pos.y, 0));
    (b2 as unknown as typeof keep).keepInBox(w2.ctx(), from.x, from.y, from.z);
    expect(b2.pos.x).toBe(edge);
  });

  it.each(SIDES)('pushed over its %s edge by a body pressed against him, with and without a post beside him', (_name, d, e) => {
    for (const posted of [false, true]) {
      const { w, b } = fight(from(e, d, -0.3), boxed(from(e, d, -0.02)), flat(posted ? [post(from(e, d, 0, 0.8))] : []));
      for (let i = 0; i < 120; i++) {
        walk(w, from(e, d, -0.3));
        w.step();
        expect(inside(b.pos), `step ${i}: ${b.pos.x}, ${b.pos.z}`).toBe(true);
      }
    }
  });
});

describe('the rush', () => {
  it('at a player inside, near the edge: he runs and stops at the edge, open', () => {
    const { w, b } = fight(at(12, 0, 0), boxed(at(4, 0, 0)));
    const keep = () => walk(w, at(12, 0, 0));
    until(w, () => b.debug().action === 'rush', 4, keep);
    until(w, () => b.debug().action !== 'rush', 2, keep);
    expect(b.debug().action).toBe('recover');
    expect(b.pos.x).toBeLessThanOrEqual(BOX.max.x + 1e-6);
    expect(b.pos.x).toBeGreaterThan(BOX.max.x - 0.5); // (his centre: a gate's court would hold him a body's breadth short)
  });

  it.each([13.2, 14, 15, 24])('at a player outside (x = %s) none ever starts; one within his swing he fights from the edge', (x) => {
    const { w, b } = fight(at(x, 0, 0), boxed(at(4, 0, 0)));
    w.run(15, () => walk(w, at(x, 0, 0)));
    expect(b.stats.rush).toBe(0);
    if (x <= BOX.max.x + B.combo.range) expect(attacks(b)).toBeGreaterThan(0);
    else expect(w.events('enemyTelegraph')).toEqual([]);
  });

  it('an 11 m straight inside the box is run in full', () => {
    const { w, b } = fight(at(6.2, 0, 0), boxed(at(-4.4, 0, 0)));
    const keep = () => walk(w, at(6.2, 0, 0));
    until(w, () => b.debug().action === 'rush', 4, keep);
    const start = { ...b.pos };
    until(w, () => b.debug().action !== 'rush', 2, keep);
    expect(distXZ(start, b.pos)).toBeGreaterThan(B.rush.maxDistance - 0.3);
  });
});

it("a gate's court is ignored when he has a guardBox, and holds him when he has none", () => {
  const reach = (s: EnemySpawn) => {
    const level = flat();
    level.barredGates = [{ id: 1, bar: [], court: solid(-3, -0.5, -3, 3, 3, 3).box, groups: [71] }];
    const { w, b } = fight(at(9, 0, 0), s, level);
    let x = -Infinity;
    w.run(20, () => {
      walk(w, at(9, 0, 0));
      x = Math.max(x, b.pos.x);
    });
    return x;
  };
  expect(reach(boxed())).toBeGreaterThan(4);
  expect(reach(spawn(701, at(0, 0, 0), EAST))).toBeLessThanOrEqual(3 - B.radius + 1e-6);
});

describe('nobody kills him from outside', () => {
  it('twenty stands round it, a minute each, the real player throwing all he has: 24 health at most', () => {
    const sx = BOX.max.x - BOX.min.x;
    const sz = BOX.max.z - BOX.min.z;
    const stands = [2, 4, 7, 10, 14].flatMap((d, i) => {
      const f = 0.1 + 0.2 * i;
      return [
        at(BOX.max.x + d, 0, BOX.min.z + sz * f), at(BOX.min.x - d, 0, BOX.max.z - sz * f),
        at(BOX.min.x + sx * f, 0, BOX.max.z + d), at(BOX.max.x - sx * f, 0, BOX.min.z - d),
      ];
    });
    expect(stands.length).toBe(20);
    let reached = 0;
    for (const p of stands) {
      const w = setup([boxed()], p, flat(), { real: true });
      const b = w.berserkers()[0];
      const eye = new GameEye(w.sim.physics, w.player, Math.atan2(b.pos.x - p.x, b.pos.z - p.z));
      w.run(60, () => {
        w.player.health.hp = w.player.health.max;
        const s = senseFor(w.sim, w.player, [b], []);
        const him = s.enemies[0];
        return eye.see(him ? s.aim(s.chest(him), [], s.ammo > 0 ? ['throw'] : []) : null);
      });
      const where = `from ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`;
      expect(b.alive(), where).toBe(true);
      expect(B.hp - b.hp(), where).toBeLessThanOrEqual(B.edge.maxLoss + 1e-9);
      expect(w.events('enemyTelegraph'), where).toEqual([]);
      reached += w.events('hit', (e) => e.targetId === b.id).length + w.events('deflect', (e) => e.targetId === b.id).length;
    }
    expect(reached).toBeGreaterThan(0);
  }, 600_000);

  /** Three shurikens land, the fourth is turned and moves nothing. */
  function threeThenTurned(w: World, b: BerserkerActor): void {
    const hp = b.hp();
    const turned = w.events('deflect').length;
    for (let i = 1; i <= 3; i++) {
      expect(shuriken(w, b)).toMatchObject({ applied: true, damage: 8 });
      expect(b.hp()).toBe(hp - 8 * i);
    }
    const was = { action: b.debug().action, vel: { ...b.vel }, pos: { ...b.pos } };
    expect(shuriken(w, b)).toEqual({ applied: false, damage: 0, killed: false, deflected: true });
    expect(b.hp()).toBe(hp - B.edge.maxLoss);
    expect({ action: b.debug().action, vel: { ...b.vel }, pos: { ...b.pos } }).toEqual(was);
    const deflects = w.events('deflect').slice(turned);
    expect(deflects.length).toBe(1);
    expect(deflects[0].p).toMatchObject({ targetId: b.id, guard: true, kind: 'shuriken' });
  }

  it('three shurikens land and the fourth is turned; once he has attacked the player inside, the count is fresh', () => {
    const { w, b } = fight(at(15, 0, 0));
    w.step();
    threeThenTurned(w, b);
    // in and out again without an attack begun gains nothing
    until(w, () => w.player.pos.x < 13.95, 2, () => walk(w, at(13.9, 0, 0)));
    until(w, () => w.player.pos.x > 14.95, 2, () => walk(w, at(15, 0, 0)));
    expect(attacks(b)).toBe(0);
    expect(shuriken(w, b).applied).toBe(false);
    until(w, () => attacks(b) > 0, 20, () => walk(w, at(6, 0, 0)));
    until(w, () => w.player.pos.x > 14.95, 10, () => walk(w, at(15, 0, 0)));
    w.step();
    threeThenTurned(w, b);
  });

  it('off a corner, near by each side but out of his reach, he is as safe: no swing at the air, 24 health at most', () => {
    const p = at(BOX.max.x + 1.55, 0, BOX.max.z + 1.55); // (2.19 m from the corner)
    const { w, b } = fight(p, boxed(at(6, 0, 4)));
    let n = 0;
    w.run(30, () => {
      walk(w, p);
      if (n++ % 40 === 0) shuriken(w, b);
    });
    expect(w.events('enemyTelegraph')).toEqual([]);
    expect(B.hp - b.hp()).toBe(B.edge.maxLoss);
  });

  it('hopping in and out over the edge every 0.4 s and throwing at each hop: 24 health until he gets an attack in', () => {
    const { w, b } = fight(at(15, 0, 0), boxed(at(8, 0, 0)));
    w.run(1, () => walk(w, at(15, 0, 0)));
    let n = 0;
    w.run(20, () => {
      const i = n++ % 48;
      walk(w, at(i < 24 ? 14.6 : 13.8, 0, 0)); // (his reach ends at 14.2)
      if (i % 12 === 0) shuriken(w, b);
      if (attacks(b) === 0) expect(B.hp - b.hp()).toBeLessThanOrEqual(B.edge.maxLoss);
    });
    expect(n).toBeGreaterThan(1000);
  });

  it('and nobody stands safe just outside: a player 1.6 m over the edge is cut from inside it', () => {
    for (const p of [at(BOX.max.x + 1.6, 0, 0), at(3, 0, BOX.min.z - 1.6)]) {
      const { w, b } = fight(p);
      w.run(12, () => walk(w, p));
      expect(w.events('hit', (e) => e.targetId === w.player.id).length).toBeGreaterThan(0);
      expect(inside(b.pos)).toBe(true);
    }
  });

  it('the last of what he may lose never kills him: he keeps 1 health', () => {
    const { w, b } = fight(at(15, 0, 0));
    w.step();
    b.health.hp = 5;
    expect(shuriken(w, b)).toMatchObject({ applied: true, damage: 4, killed: false });
    expect(shuriken(w, b)).toMatchObject({ applied: false, deflected: true });
    expect(b.hp()).toBe(1);
    expect(b.alive()).toBe(true);
  });

  it('a turned throw still wakes him', () => {
    const { w, b } = fight(at(15, 0, 0));
    w.step();
    expect(shuriken(w, b, 40)).toMatchObject({ applied: true, damage: B.edge.maxLoss });
    // (one jump far away, meant: he loses the player)
    Object.assign(w.player.pos, at(50, 0, -50));
    until(w, () => b.awareness() === 'unaware', 40, () => walk(w, at(50, 0, -50)));
    expect(shuriken(w, b)).toMatchObject({ applied: false, deflected: true });
    expect(b.awareness()).toBe('alert');
    expect(b.hp()).toBe(B.hp - B.edge.maxLoss);
  });
});

describe('the player comes back in', () => {
  it('after 10 s outside: he comes at once, starts nothing for half a second, and attacks within 6 s', () => {
    const { w, b } = fight(at(15, 0, 0));
    w.run(10, () => walk(w, at(15, 0, 0)));
    expect(w.events('enemyTelegraph')).toEqual([]);
    Object.assign(w.player.pos, at(10.2, 0, 0)); // (4.8 m in one step: under the respawn jump)
    const t0 = w.sim.time;
    let toward = 0;
    for (let i = 0; i < Math.round(B.edge.settle / FIXED_DT); i++) {
      walk(w, at(10.2, 0, 0));
      w.step();
      const p = w.player.pos;
      toward = Math.max(toward, ((p.x - b.pos.x) * b.vel.x + (p.z - b.pos.z) * b.vel.z) / (distXZ(p, b.pos) || 1));
      expect(b.debug().action).not.toBe('hop');
    }
    expect(toward).toBeGreaterThan(1);
    expect(w.events('enemyTelegraph')).toEqual([]);
    until(w, () => w.events('enemyTelegraph').length > 0, 6 - B.edge.settle, () => walk(w, at(10.2, 0, 0)));
    expect(w.events('enemyTelegraph')[0].time - t0).toBeGreaterThanOrEqual(B.edge.settle - 1e-6);
  });

  it('a fight that begins with the player inside has no such wait', () => {
    const first = (s: EnemySpawn) => {
      const { w } = fight(at(7, 0, 0), s);
      until(w, () => w.events('enemyTelegraph').length > 0, 5, () => walk(w, at(7, 0, 0)));
      return w.events('enemyTelegraph')[0].time;
    };
    expect(first(boxed())).toBe(first(spawn(701, at(0, 0, 0), EAST)));
  });
});

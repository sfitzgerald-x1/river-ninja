// GUARD BOX (EnemySpawn.guardBox, the palace's yard and last stair): a blade that stays on its own ground. THE REAL PLAYER on
// real input. A yard 16 × 12 m with a 3 m gap in its south wall; he stands outside, in the gap, or inside.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { anyEngaged } from '../shared/engagement';
import { NINJA } from '../shared/tuning';
import { at, flatLevel, setupReal, spawn, type World } from './testkit';

const PI = Math.PI;
const BOX: Box3 = box3(-7.5, 0, 0.6, 7.5, 0, 11.4);
const wall = (id: number, x0: number, z0: number, x1: number, z1: number): Solid => ({ id, box: box3(x0, 0, z0, x1, 5, z1), material: 'stone' }) as Solid;
/** The yard: x −8…8, z 0…12; its south wall (z −1…0) open at x −1.5…1.5. */
const yard = (): Level => flatLevel([wall(1, -9, -1, -1.5, 0), wall(2, 1.5, -1, 9, 0), wall(3, -9, 0, -8, 13), wall(4, 8, 0, 9, 13), wall(5, -9, 12, 9, 13)]);
const guard = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => spawn(id, at(x, 0, z), PI, { groupId: 61, guardBox: BOX, ...extra });
const inside = (p: Vec3, b = BOX, eps = 1e-9) => p.x >= b.min.x - eps && p.x <= b.max.x + eps && p.z >= b.min.z - eps && p.z <= b.max.z + eps;
const build = (sp: EnemySpawn[], player: Vec3, yaw = 0) => setupReal(sp, player, yard(), yaw) as unknown as World;
/** Every blade inside its box, on every step; the player kept alive. */
function step(w: World, input = scriptedInput(), keep = true): void {
  if (keep) w.player.health.hp = w.player.health.max;
  w.step(input);
  for (const n of w.ninjas) if (!inside(n.pos)) throw new Error(`t ${w.sim.time.toFixed(2)}: ${n.id} at ${JSON.stringify(n.pos)}`);
}
const look = (w: World, to: Vec3) => Math.atan2(to.x - w.player.pos.x, to.z - w.player.pos.z);
const throwsBy = (w: World, id: number) => w.events('enemyTelegraph', (p) => p.enemyId === id && p.kind === 'throw').length;

describe('a red with a guard box', () => {
  it('fights a player inside its yard, and does not follow him out', () => {
    const w = build([guard(6101, -2, 6), guard(6102, 2, 8)], at(0, 0, 3), 0);
    for (let i = 0; i < 240; i++) step(w);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'slash').length, 'it fights him inside').toBeGreaterThan(0);
    // he runs out through the gap and on
    for (let i = 0; i < 200; i++) step(w, scriptedInput(['forward'], [], [], Math.atan2(0 - w.player.pos.x, -20 - w.player.pos.z)));
    expect(w.player.pos.z).toBeLessThan(-8);
    for (let i = 0; i < 900; i++) step(w);
    for (const n of w.ninjas) {
      expect(n.awareness()).toBe('unaware');
      expect(distXZ(n.pos, n.spawnPos), 'home').toBeLessThan(0.6);
    }
  });
  // GUARDS guardReaches(): the blade's own reach from the edge (NINJA.slashRadius), not the lunge's. With slashReach() there lay a strip outside in which it did nothing at all while he threw at
  // it (the palace bench d7cf74cc; the palace owner 0e68e43e), or slashed without ever hitting him (Sol on cb1796c3). So these rows ask for HITS.
  const outside = (d: number, x: number | 'corner') => {
    const box = box3(-8, 0, 0, 8, 0, 12), he = x === 'corner' ? at(8 + d * Math.SQRT1_2, 0, -d * Math.SQRT1_2) : at(x, 0, -d);
    const w = setupReal([spawn(6190, at(0, 0, 6), PI, { groupId: 61, guardBox: box })], { ...he }, flatLevel([]), 0) as unknown as World, n = w.ninjas[0];
    const star = () => deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 0 }), thrownFrom: { ...he } });
    const hits: number[] = [];
    const go = (secs: number, each: (i: number) => void) => {
      for (let i = 0; i < Math.round(secs * 60); i++) {
        w.player.health.hp = w.player.health.max;
        n.health.hp = n.health.max;
        Object.assign(w.player.pos, he);
        each(i);
        const was = w.events('playerDamaged').length;
        w.step(scriptedInput());
        Object.assign(w.player.pos, he);
        if (w.events('playerDamaged').length > was) hits.push(w.sim.time);
        expect(inside(n.pos, box), `${d.toFixed(1)} m: it stays in its box`).toBe(true);
      }
    };
    n.notice(w.ctx(), { ...he }, 'group');
    return { w, he, star, hits, go };
  };
  const PLACES = Array.from({ length: 31 }, (_, k) => 1 + k / 10).flatMap((d) => ([-1, 0, 1, 'corner'] as const).map((x) => ({ d, x })));
  it('a player standing 1.0 to 4.0 m outside its edge or its corner, a star every 3 s: it hits him at least every 5 s', () => {
    const bad: string[] = [];
    for (const { d, x } of PLACES) {
      const s = outside(d, x);
      s.go(20, (i) => void (i % 180 === 30 && s.star()));
      const at0 = [2, ...s.hits.filter((t) => t > 2), 20], idle = Math.max(...at0.slice(1).map((t, i) => t - at0[i]));
      if (idle > 5) bad.push(`${d.toFixed(1)} m, x ${x}: ${idle.toFixed(1)} s, ${s.hits.length} hits`);
    }
    expect(bad).toEqual([]);
  }, 180_000);
  it('one star after 4 s of quiet, then none: it has hit him within 4 s, from every one of those places', () => {
    const bad: string[] = [];
    for (const { d, x } of PLACES) {
      const s = outside(d, x);
      s.go(4, () => {});
      const t0 = s.w.sim.time;
      s.star();
      s.go(6, () => {});
      const first = s.hits.find((t) => t > t0);
      if (first === undefined || first - t0 > 4) bad.push(`${d.toFixed(1)} m, x ${x}: ${first === undefined ? 'never' : (first - t0).toFixed(1) + ' s'}`);
    }
    expect(bad).toEqual([]);
  }, 180_000);
  it('he steps 1.0 to 2.5 m aside along the edge and stands there, one star: it goes with him and has hit him within 4 s, never slashing on at nothing from where it stood', () => {
    const bad: string[] = [];
    for (const { d, x } of PLACES) for (const aside of [1, 1.5, 2, 2.5]) {
      if (x !== 0) continue;
      const s = outside(d, 0);
      s.go(5, () => {});
      s.he.x = aside;
      s.go(1, () => {});
      const t0 = s.w.sim.time;
      s.star();
      s.go(6, () => {});
      const first = s.hits.find((t) => t > t0);
      if (first === undefined || first - t0 > 4) bad.push(`${d.toFixed(1)} m, ${aside} m aside: ${first === undefined ? 'never' : (first - t0).toFixed(1) + ' s'}`);
    }
    expect(bad).toEqual([]);
  }, 180_000);
  it('in plain view through the gap: it faces him from the edge for 4 s, walks home, and has let him go 12 s after he was noticed; he can heal', () => {
    const w = build([guard(6111, 0, 8)], at(0, 0, -5), 0);
    let alertAt = NaN, homeAt = NaN, calmAt = NaN;
    for (let i = 0; i < 40 * 60; i++) {
      step(w);
      const n = w.ninjas[0], t = w.sim.time;
      if (Number.isNaN(alertAt) && n.awareness() !== 'unaware') alertAt = t;
      if (!Number.isNaN(alertAt) && Number.isNaN(homeAt) && t > alertAt + 3 && distXZ(n.pos, n.spawnPos) < 0.6) homeAt = t;
      if (!Number.isNaN(alertAt) && Number.isNaN(calmAt) && n.awareness() === 'unaware') calmAt = t;
      if (!Number.isNaN(calmAt)) expect(n.awareness(), `noticed again at ${t.toFixed(1)} s`).toBe('unaware');
    }
    expect(alertAt).toBeLessThan(3);
    expect(homeAt - alertAt).toBeGreaterThan(4);
    expect(calmAt - alertAt).toBeGreaterThan(11.5);
    expect(calmAt - alertAt).toBeLessThan(12.8);
    expect(anyEngaged(w.ctx(), w.player)).toBe(false);
    expect(throwsBy(w, 6111), 'no throw at a player outside who did nothing').toBe(0);
  });
  it('he comes back in after it let him go: it fights him at once', () => {
    const w = build([guard(6121, 0, 8)], at(0, 0, -5), 0);
    for (let i = 0; i < 20 * 60; i++) step(w);
    expect(w.ninjas[0].awareness()).toBe('unaware');
    for (let i = 0; i < 90; i++) step(w, scriptedInput(['forward'], [], [], look(w, at(0, 0, 4))));
    expect(w.ninjas[0].awareness()).toBe('alert');
  });
  it('the doorway is no safe spot: a player within a slash of the edge is struck from inside', () => {
    const w = build([guard(6131, 0, 6)], at(0, 0, -1.2), 0);
    for (let i = 0; i < 300; i++) step(w);
    expect(w.events('playerDamaged').length).toBeGreaterThan(0);
  });
  it('hurt from outside it throws back within 3 s, and stops when he stops', () => {
    const w = build([guard(6141, 0, 8)], at(0, 0, -5), 0);
    for (let i = 0; i < 90; i++) step(w);
    expect(throwsBy(w, 6141)).toBe(0);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 0 }));
    for (let i = 0; i < 180; i++) step(w);
    const answered = throwsBy(w, 6141);
    expect(answered).toBeGreaterThan(0);
    for (let i = 0; i < 600; i++) step(w);
    expect(throwsBy(w, 6141) - answered, 'at most the one begun inside the 3 s').toBeLessThanOrEqual(1);
  });
  it('knocked at the gap by his hardest hits it stops at the edge as at a wall: no extra damage, no stun, never in a solid', () => {
    for (const [x, kb] of [[0, 9], [0, 22], [-1.2, 22], [1.4, 22], [-3, 22]] as const) {
      const w = build([guard(6151, x, 1.4)], at(x, 0, 4), PI);
      for (let i = 0; i < 10; i++) step(w);
      const n = w.ninjas[0];
      const before = n.health.hp;
      deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 6, knockback: kb, heavy: true }));
      const after = n.health.hp;
      for (let i = 0; i < 90; i++) {
        step(w);
        expect(w.sim.physics.isFree({ min: { x: n.pos.x - 0.34, y: n.pos.y + 0.05, z: n.pos.z - 0.34 }, max: { x: n.pos.x + 0.34, y: n.pos.y + 1.6, z: n.pos.z + 0.34 } })).toBe(true);
      }
      expect(before - after).toBeLessThanOrEqual(6);
      expect(n.health.hp, 'the edge itself does no damage').toBe(after);
    }
  });
  it('stopped at the edge where a post stands: it goes back to where the step began, never into the post', () => {
    const post: Solid = { id: 9, box: box3(3, 0, 0.1, 5, 5, 1.6), material: 'stone' } as Solid; // (it straddles the edge, z 0.6)
    const l = yard();
    const w = setupReal([guard(6155, 2, 3)], at(0, 0, -30), { ...l, solids: [...l.solids, post] }, 0) as unknown as World;
    w.run(0.1);
    const n = w.ninjas[0];
    const from = at(2.4, n.pos.y, 1);
    n.pos.x = 4; // behind the post, off its ground: the place straight in from here is inside the post
    n.pos.z = -0.5;
    (n as unknown as { keepInBox(c: unknown, b: Box3, f: Vec3): void }).keepInBox(w.ctx(), BOX, from);
    expect(inside(n.pos)).toBe(true);
    expect([n.pos.x, n.pos.z]).toEqual([2.4, 1]);
  });
  it('a noise outside brings it to look, only as far as the edge', () => {
    const w = build([guard(6161, 5, 8)], at(6, 0, -30), 0);
    w.ninjas[0].notice(w.ctx(), at(0, 0, -6), 'noise');
    let nearest = Infinity;
    for (let i = 0; i < 600; i++) {
      step(w);
      nearest = Math.min(nearest, distXZ(w.ninjas[0].pos, at(0, 0, BOX.min.z)));
    }
    expect(nearest).toBeLessThan(1.2);
    expect(w.ninjas[0].awareness()).toBe('unaware');
  });
  // ——— the reviewer's four, and the two that woke each other ———
  it('throws nothing at a player just outside who never touched it, whatever its role: four of them, he within a slash of the edge', () => {
    const w = build([guard(6201, 0, 3.6), guard(6202, 1, 6), guard(6203, -1, 7), guard(6204, 0, 9)], at(0, 0, -1.3), 0);
    for (let i = 0; i < 18 * 60; i++) step(w);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'slash').length, 'they do cut him').toBeGreaterThan(0);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'throw').length).toBe(0);
  });
  it('a player it cannot cut (2.4 m up a ledge, 1.9 m outside) is let go on the usual clock', () => {
    const ledge: Solid = { id: 9, box: box3(-2.2, 0, -4, 2.2, 2.4, -0.25), material: 'stone' } as Solid;
    const w = setupReal([guard(6211, 0, 3.6)], at(0, 2.401, -1.3), flatLevel([ledge]), 0) as unknown as World;
    let alertAt = NaN, calmAt = NaN;
    for (let i = 0; i < 30 * 60; i++) {
      step(w);
      const a = w.ninjas[0].awareness();
      if (Number.isNaN(alertAt) && a === 'alert') alertAt = w.sim.time;
      if (!Number.isNaN(alertAt) && Number.isNaN(calmAt) && a === 'unaware') calmAt = w.sim.time;
      if (!Number.isNaN(calmAt)) expect(a, `noticed again at ${w.sim.time.toFixed(1)} s`).toBe('unaware');
    }
    expect(calmAt - alertAt).toBeLessThan(13);
    expect(anyEngaged(w.ctx(), w.player)).toBe(false);
  });
  it('a moving wall pushes it off its ground with no free place inside: it stays where physics put it, never in the wall, and walks home', () => {
    const box = box3(-5, 0, -5, 0, 0, 5);
    const w = setupReal([spawn(6221, at(-0.06, 0, 0), PI / 2, { groupId: 61, guardBox: box })], at(-30, 0, -30), flatLevel([]), 0) as unknown as World;
    const n = w.ninjas[0], free = () => w.sim.physics.isFree({ min: { x: n.pos.x - 0.34, y: n.pos.y + 0.05, z: n.pos.z - 0.34 }, max: { x: n.pos.x + 0.34, y: n.pos.y + 1.6, z: n.pos.z + 0.34 } });
    w.step(scriptedInput());
    w.sim.physics.setDynamicSolids([{ id: 9, box: box3(-2, 0, -2, 0.09, 4, 2), material: 'stone' } as Solid]);
    for (let i = 0; i < 60; i++) {
      w.step(scriptedInput());
      expect(free(), `t ${w.sim.time.toFixed(2)} at ${JSON.stringify(n.pos)}`).toBe(true);
    }
    w.sim.physics.setDynamicSolids([]);
    w.run(10);
    expect(inside(n.pos, box)).toBe(true);
    expect(distXZ(n.pos, n.spawnPos)).toBeLessThan(0.6);
  });
  /** One at the edge x 0 of its box (its post `postX`, just inside), he on open ground beyond it; `wall` pushes it out. */
  const atTheEdge = (playerX: number, postX = -0.06) => {
    const box = box3(-5, 0, -5, 0, 0, 5);
    const w = setupReal([spawn(6225, at(postX, 0, 0), PI / 2, { groupId: 61, guardBox: box })], at(playerX, 0, 0), flatLevel([]), -PI / 2) as unknown as World;
    const keep = () => { w.player.health.hp = w.player.health.max; w.step(scriptedInput()); };
    const wall = () => w.sim.physics.setDynamicSolids([{ id: 9, box: box3(-2, 0, -5, 0.09, 4, 5), material: 'stone' } as Solid]);
    return { w, n: w.ninjas[0], keep, wall };
  };
  it('pushed off its ground while winding up a cut, it does not land it from outside', () => {
    const { w, n, keep, wall } = atTheEdge(1.45);
    let cuts = 0;
    for (let i = 0; i < 240; i++) {
      if (!cuts && w.events('enemyTelegraph', (p) => p.kind === 'slash').length) { cuts = 1; wall(); }
      const before = w.events('playerDamaged').length;
      keep();
      if (n.pos.x > 0) expect(w.events('playerDamaged').length, `t ${w.sim.time.toFixed(2)}, from x ${n.pos.x.toFixed(2)}`).toBe(before);
    }
    expect(cuts, 'it did wind one up').toBe(1);
    expect(n.pos.x, 'and it was pushed out').toBeGreaterThan(0);
  });
  it('held outside by a wall it cannot walk round: hurt, it throws back within 3 s; left alone, it throws nothing; it cuts at nobody', () => {
    for (const hurt of [true, false]) {
      const { w, n, keep } = atTheEdge(6);
      keep();
      w.sim.physics.setDynamicSolids([{ id: 9, box: box3(-2, 0, -40, 0.09, 6, 40), material: 'stone' } as Solid]);
      const blows: { kind: string; since: number; x: number }[] = [];
      let hurtAt = -Infinity;
      w.sim.events.on('enemyTelegraph', (e) => void blows.push({ kind: e.kind, since: w.sim.time - hurtAt, x: n.pos.x }));
      for (let i = 0; i < 12 * 60; i++) {
        if (hurt && i % 150 === 30 && i < 500) {
          deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 8, knockback: 0 }));
          hurtAt = w.sim.time;
        }
        keep();
        expect(n.pos.x, `t ${w.sim.time.toFixed(2)}: it is outside`).toBeGreaterThan(0);
      }
      expect(blows.filter((b) => b.kind !== 'throw'), 'no cut').toEqual([]);
      expect(blows.filter((b) => b.since > 3.05), 'no throw but at one who just hurt it').toEqual([]);
      if (hurt) expect(blows.length, 'it does throw back').toBeGreaterThan(0);
      else expect(blows.length).toBe(0);
    }
  });
  it('just outside, with its post just inside: it comes all the way back in (near its post is not home)', () => {
    for (const postX of [0, -0.001, -0.004, -0.02, -0.06, -0.3])
      for (const x of [0.001, 0.004, 0.02, 0.1, 0.4])
        for (const z of [0, 0.003, 0.15]) {
          const { w, n, keep } = atTheEdge(-30, postX);
          keep();
          n.pos.x = x;
          n.pos.z = z;
          for (let i = 0; i < 5 * 60; i++) keep();
          expect(n.pos.x, `post x ${postX}, from ${x}, ${z}`).toBeLessThanOrEqual(0);
          expect(w.events('enemyTelegraph').length).toBe(0);
        }
  });
  it('outside its box it walks back in, never in one step, and neither cuts nor throws on the way', () => {
    for (const z of [-1.8, -5]) {
      const w = build([spawn(6231, at(0, 0, 6), 0, { groupId: 61, guardBox: BOX })], at(0, 0, z - 1.5), 0);
      const n = w.ninjas[0];
      w.step(scriptedInput());
      n.pos.x = 0;
      n.pos.z = z;
      let last = { ...n.pos }, back = -1;
      for (let i = 0; i < 12 * 60; i++) {
        w.player.health.hp = w.player.health.max;
        const out = !inside(n.pos), before = w.events('enemyTelegraph').length;
        w.step(scriptedInput());
        expect(distXZ(n.pos, last), `from z ${z}, t ${w.sim.time.toFixed(2)}`).toBeLessThan(0.3);
        if (out) expect(w.events('enemyTelegraph').length, 'no blow begun outside').toBe(before);
        last = { ...n.pos };
        if (back < 0 && inside(n.pos)) back = w.sim.time;
      }
      expect(back, `back inside from z ${z}`).toBeGreaterThan(0.3);
    }
  });
  /** He is inside with them for a second, leaves by the gap and stands still at `spot`; then `each` on every step. */
  const leaves = (w: World, spot: Vec3, seconds: number, each: (sinceLeft: number) => void): void => {
    for (let i = 0; i < 60; i++) step(w);
    let left = NaN;
    for (let i = 0; i < seconds * 60; i++) {
      const p = w.player.pos;
      step(w, distXZ(p, spot) > 0.5 ? scriptedInput(['forward'], [], [], look(w, p.z > -2.5 ? at(0, 0, -3) : spot)) : scriptedInput());
      if (Number.isNaN(left) && w.player.pos.z < BOX.min.z) left = w.sim.time;
      if (!Number.isNaN(left)) each(w.sim.time - left);
    }
    expect(distXZ(w.player.pos, spot), 'he got there').toBeLessThan(0.6);
  };
  it('two that see him in turn from the gap, not from their posts, do not wake each other: forgotten within 15 s, and for the next 120', () => {
    const w = build([guard(6241, 0, 4), guard(6242, -6, 9)], at(0, 0, 2.5), 0);
    leaves(w, at(4.5, 0, -4), 135, (t) => {
      if (t > 15) for (const n of w.ninjas) expect(n.awareness(), `${n.id}, ${t.toFixed(1)} s after he left`).toBe('unaware');
    });
    for (const n of w.ninjas) expect(distXZ(n.pos, n.spawnPos), `${n.id} home`).toBeLessThan(0.6);
  });
  it('in view of a post: noticed afresh from there at most once, then let go for good (its own walk home is not him going away)', () => {
    const w = build([guard(6245, 0, 4), guard(6246, -6, 9)], at(0, 0, 2.5), 0);
    leaves(w, at(3.2, 0, -4), 180, (t) => {
      if (t > 45) for (const n of w.ninjas) expect(n.awareness(), `${n.id}, ${t.toFixed(1)} s after he left`).toBe('unaware');
    });
  });
  it('a mate\'s shout about a player nobody can reach does not wake one that let him go; about one inside, it does', () => {
    const w = build([guard(6251, 5, 9)], at(0, 0, 4), 0), n = w.ninjas[0];
    n.notice(w.ctx(), at(0, 0, 4), 'group');
    expect(n.awareness()).toBe('alert');
    w.player.pos.z = -30;
    for (let i = 0; i < 25 * 60; i++) step(w);
    expect(n.awareness()).toBe('unaware');
    n.relay(w.ctx(), at(0, 0, -6), w.sim.time);
    n.notice(w.ctx(), at(0, 0, -6), 'group');
    expect(n.awareness()).toBe('unaware');
    n.relay(w.ctx(), at(0, 0, 4), w.sim.time + 0.01);
    expect(n.awareness()).toBe('alert');
  });
  it('without a guard box the same red follows him out (today\'s rule)', () => {
    const w = build([spawn(6171, at(0, 0, 8), PI, { groupId: 62 })], at(0, 0, -5), 0);
    let out = false;
    for (let i = 0; i < 300; i++) {
      w.player.health.hp = w.player.health.max;
      w.step(scriptedInput());
      out = out || w.ninjas[0].pos.z < -1;
    }
    expect(out).toBe(true);
    expect(NINJA.throwRangeMax).toBe(18);
  });
});

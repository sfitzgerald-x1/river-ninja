// ARCHER 2051's BORDER, AND ANOTHER GROUP's GROUND AT ANY DISTANCE (the captain 4d1f225d; the Mechanics Lead a36d7fe8).
//  1. She holds her fire at a player who fights one of the left path's others on their ground, and shoots in her own fight.
//  2. She never leaves her `guardBox`; set down outside it she walks back; harried round it she turns and shoots.
//  3. The pairs exempt by name (OTHER_GROUND_EXEMPT), by the PAIR: 115 shoots over group 91 and is silent over 342.
//  4. Unless he has hit her: a blade or a star of his, and she answers him there for that fight.
// The pairs are played on a FLAT copy of the real level's spawns (their places, triggers, leashes and boxes; no hill, wall or tree): there nothing
// but the rule can keep her silent, and with the other group taken away the same place is the control. That the rule covers every sampled point of
// those grounds on the real level: src/world/journey/archerFields.test.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI, type ArcherActor, herGrounds, holdsFire, onGround, onHerGround, OTHER_GROUND_EXEMPT, otherGrounds } from './archer';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, type Arena } from './testkit';

const T = { timeout: 300_000 };
const PI = Math.PI;
let J: Level;
beforeAll(() => {
  J = buildJourney(1);
}, 300_000);

const spawnOf = (id: number): EnemySpawn => {
  const e = J.spawns.enemies.find((q) => q.id === id);
  if (!e) throw new Error(`archer ${id} is not on the journey`);
  return e;
};
const inside = (b: Box3, p: Vec3, slack = 1e-6) => p.x >= b.min.x - slack && p.x <= b.max.x + slack && p.z >= b.min.z - slack && p.z <= b.max.z + slack;
const heal = (w: Arena) => void (w.player as unknown as { health: { heal(n: number): void } }).health.heal(99);
const draws = (w: Arena, id: number) => w.events('enemyTelegraph', (p) => p.kind === 'shoot' && p.enemyId === id).length;
type Weapon = 'blade' | 'star';
const strike = (w: Arena, a: ArcherActor, how: Weapon) => {
  const hit = makeHit(w.player, a, { kind: how === 'blade' ? 'swipe' : 'shuriken', damage: 1, knockback: 0, lift: 0 });
  if (how === 'star') hit.thrownFrom = { x: w.player.pos.x, y: w.player.pos.y + 1.02, z: w.player.pos.z };
  return deliverHit(w.ctx(), a, hit);
};

/** The real spawns of `groups` and of her own group, moved so that she stands at the origin, all on flat ground at 0. */
function flatCopy(id: number, groups: readonly number[]): { level: Level; her: EnemySpawn } {
  const real = spawnOf(id), o = real.pos;
  const p0 = (p: Vec3): Vec3 => at(p.x - o.x, 0, p.z - o.z);
  const b0 = (b: Box3): Box3 => box3(b.min.x - o.x, -1, b.min.z - o.z, b.max.x - o.x, 6, b.max.z - o.z);
  const level = flatLevel();
  level.forts = J.forts.filter((f) => f.id === real.fortId); // (its `shortBows`: 113 to 115 are played with the bow they have)
  level.spawns.enemies = J.spawns.enemies
    .filter((e) => e.groupId === real.groupId || groups.includes(e.groupId))
    .map((e) => ({
      ...structuredClone(e),
      pos: p0(e.pos),
      ...(e.patrol ? { patrol: e.patrol.map(p0) } : {}),
      ...(e.watch ? { watch: e.watch.map(p0) } : {}),
      ...(e.guardBox ? { guardBox: b0(e.guardBox) } : {}),
      ...(e.ambush ? { ambush: { ...structuredClone(e.ambush), at: p0(e.ambush.at), ...(e.ambush.leash ? { leash: b0(e.ambush.leash) } : {}) } } : {}),
    }));
  return { level, her: level.spawns.enemies.find((e) => e.id === id)! };
}
/** A place on the ground of `group` 12 to 28 m from her (nearer she would run from him, farther the older rule of the 40 m bow holds her too), as near
 *  as may be to one of its men or its trigger, and on no ground of her own. */
function placeOn(level: Level, her: EnemySpawn, group: number): Vec3 {
  const G = herGrounds(level, her);
  const grounds = otherGrounds(level, her.groupId).filter((g) => g.groupId === group);
  expect(grounds.length, `group ${group} has ground`).toBeGreaterThan(0);
  for (const r of [0, 2, 4, 6, 8, 9.5])
    for (const g of grounds)
      for (let k = 0; k < 16; k++) {
        const p = at(g.x + r * Math.sin((k * PI) / 8), 0, g.z + r * Math.cos((k * PI) / 8));
        const d = distXZ(p, her.pos);
        if (d >= 12 && d <= 28 && !onHerGround(G, p)) return p;
      }
  throw new Error(`no place on group ${group}'s ground 12 to 28 m from archer ${her.id}`);
}
/** She alone in the world, told of him all the while; he stands at `p` for `secs`. Her draws. */
function stand(level: Level, her: EnemySpawn, p: Vec3, secs: number, hit?: Weapon): number {
  const w = arena([structuredClone(her)], p, { level, player: 'stub' });
  const a = w.archers[0];
  w.run(0.05);
  w.alertAll();
  if (hit) expect(strike(w, a, hit).applied, `the ${hit} lands`).toBe(true);
  w.run(secs, undefined, () => {
    Object.assign(w.player.pos, { x: p.x, z: p.z });
    heal(w);
    w.alertAll();
  });
  expect(a.alive()).toBe(true);
  return draws(w, her.id);
}

// ------------------------------------------------------------------------------------------------------------------ 1
describe('1. 2051 and the others of the left path', () => {
  const OTHERS = [[2050, 213], [2052, 215], [2053, 216], [2055, 217]] as const;
  it('are where this file takes them to be: each a group of his own, she 214 with her box', T, () => {
    for (const [id, g] of OTHERS) expect([id, spawnOf(id).groupId]).toEqual([id, g]);
    expect(spawnOf(2051).groupId).toBe(214);
    expect(inside(spawnOf(2051).guardBox!, spawnOf(2051).pos)).toBe(true);
  });
  it.each([216, 215, 217, 213])('he fights group %i on its ground, in her clear view: not one draw; the same place without that group: she draws', T, (g) => {
    const { level, her } = flatCopy(2051, [g]);
    const p = placeOn(level, her, g);
    const alone = flatCopy(2051, []);
    const row = { theirs: stand(level, her, p, 10), nobodys: stand(alone.level, alone.her, p, 10) };
    console.log(`[border] 2051, he on group ${g}'s ground, ${distXZ(p, her.pos).toFixed(1)} m off: draws in 10 s ${row.theirs}; without that group ${row.nobodys}`);
    expect(row.theirs).toBe(0);
    expect(row.nobodys).toBeGreaterThan(0);
  });
  it('in her own fight, anywhere in her box 9 m or more from her, she shoots, also where the first sentry’s ground reaches into it', T, () => {
    const { level, her } = flatCopy(2051, OTHERS.map(([, g]) => g));
    const b = her.guardBox!, others = otherGrounds(level, her.groupId, her.id);
    let shared = 0, open = 0;
    for (let x = b.min.x + 0.5; x < b.max.x; x += 4)
      for (let z = b.min.z + 0.5; z < b.max.z; z += 4) {
        const p = at(x, 0, z);
        if (distXZ(p, her.pos) < 9) continue;
        onGround(others, p) ? shared++ : open++;
        expect(stand(level, her, p, 8), `(${x.toFixed(1)}, ${z.toFixed(1)}) from her`).toBeGreaterThan(0);
      }
    console.log(`[border] 2051 in her box: she draws at all ${open + shared} places, ${shared} of them on another group's ground too`);
    expect(shared, 'the overlap is played').toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 2
describe('2. her box, with no battle on the level', () => {
  const BOX = box3(-6, 0, 5, 6, 0, 17);
  const boxed = (on = true) => archerSpawn(10, at(0, 0, 11), PI, on ? { guardBox: BOX } : {});
  /** He keeps after her, never nearer than `gap`; `ground`: the height he stands at. */
  const after = (w: Arena, a: ArcherActor, gap: number, ground: (x: number, z: number) => number = () => 0) => {
    const me = w.player.pos, dx = a.pos.x - me.x, dz = a.pos.z - me.z, d = Math.hypot(dx, dz) || 1;
    const go = Math.min(8.5 * FIXED_DT, Math.max(0, d - gap));
    me.x += (dx / d) * go;
    me.z += (dz / d) * go;
    me.y = ground(me.x, me.z);
    heal(w);
  };
  /** s from the first step on which she runs from him to her first draw and to its arrow. */
  const clock = (w: Arena, a: ArcherActor) => {
    const c = { from: Infinity, draw: Infinity, loosed: Infinity };
    return {
      c,
      look() {
        if (c.from === Infinity && ['retreat', 'cornered'].includes(a.debug().role)) c.from = w.sim.time;
        if (c.from === Infinity) return;
        const d = w.events('enemyTelegraph', (p) => p.kind === 'shoot').find((e) => e.time >= c.from), r = w.releases(a.id).find((e) => e.time >= c.from);
        if (d) c.draw = Math.min(c.draw, d.time - c.from);
        if (r) c.loosed = Math.min(c.loosed, r.time - c.from);
      },
    };
  };

  it('driven for 30 s, and cut away from him again and again, she never leaves it; without one she does (the control)', T, () => {
    const drive = (on: boolean, cuts: boolean) => {
      const w = arena([boxed(on)], at(0, 0, 7), { player: 'stub' }), a = w.archers[0];
      let out = 0, went = 0, k = 0, was = { ...a.pos };
      w.run(0.05);
      w.alertAll();
      w.run(30, undefined, () => {
        after(w, a, 3);
        w.alertAll();
        a.health.hp = a.health.max;
        if (cuts && ++k % 90 === 0) deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 1, knockback: 9 }));
        if (!inside(BOX, a.pos)) out++;
        went += distXZ(a.pos, was);
        was = { ...a.pos };
      });
      return { out, went };
    };
    const run = drive(true, false), cut = drive(true, true), free = drive(false, false);
    console.log(`[border] 30 s: steps outside her box ${run.out} driven, ${cut.out} cut about, ${free.out} without one; she went ${run.went.toFixed(0)}, ${cut.went.toFixed(0)}, ${free.went.toFixed(0)} m`);
    expect([run.out, cut.out]).toEqual([0, 0]);
    expect(Math.min(run.went, cut.went)).toBeGreaterThan(5);
    expect(free.out).toBeGreaterThan(0);
  });

  it('set down outside, alert: back in on her own feet, nothing begun out there, then she fights on', T, () => {
    const w = arena([boxed()], at(0, 0, -6), { player: 'stub' }), a = w.archers[0];
    const each = () => {
      Object.assign(w.player.pos, { x: 0, z: -6 });
      heal(w);
      w.alertAll();
    };
    w.run(0.05);
    each();
    Object.assign(a.pos, at(2, 0, 23));
    let was = { ...a.pos }, longest = 0;
    w.run(8, undefined, () => {
      each();
      longest = Math.max(longest, distXZ(a.pos, was));
      was = { ...a.pos };
      if (inside(BOX, a.pos)) return true;
      expect(w.events('enemyTelegraph'), 'nothing begun out there').toHaveLength(0);
      return false;
    });
    expect(inside(BOX, a.pos), 'she is back').toBe(true);
    expect(longest, 'no jump: her own steps').toBeLessThan(0.3);
    w.run(10, undefined, () => {
      each();
      return draws(w, 10) > 0;
    });
    expect(draws(w, 10), 'and fights on').toBeGreaterThan(0);
  });
  it('set down outside, unaware: back in and on to her post', T, () => {
    const w = arena([boxed()], at(0, 0, -60), { player: 'stub' }), a = w.archers[0];
    w.run(0.1);
    Object.assign(a.pos, at(2, 0, 23));
    w.run(15);
    expect(a.awareness()).toBe('unaware');
    expect(distXZ(a.pos, at(0, 0, 11))).toBeLessThanOrEqual(0.5);
  });

  it('chased round it, he never more than a few steps behind: after 3 s, not before, she turns and draws, and her arrow is away within 4.6 s', T, () => {
    const rows = Array.from({ length: 10 }, (_, i) => {
      const turn = ((i + 0.3) / 10) * 2 * PI;
      const w = arena([boxed()], at(Math.sin(turn) * 4, 0, 11 + Math.cos(turn) * 4), { player: 'stub' }), a = w.archers[0], k = clock(w, a);
      w.run(0.05);
      w.run(8, undefined, () => {
        after(w, a, 2.5 + (i % 3) * 0.5);
        w.alertAll();
        k.look();
        return k.c.loosed < Infinity;
      });
      return k.c;
    });
    console.log(`[border] chased in her box: her first draw after ${rows.map((r) => r.draw.toFixed(2)).join(' ')} s, her arrow after ${rows.map((r) => r.loosed.toFixed(2)).join(' ')} s`);
    for (const r of rows) {
      expect(r.draw).toBeGreaterThanOrEqual(ARCHER_AI.harried.after - 2 * FIXED_DT - 1e-6);
      expect(r.loosed - r.draw, 'her full warning').toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 2 * FIXED_DT);
      expect(r.loosed).toBeLessThanOrEqual(4.6);
    }
  });
  it('the same with the real player running after her, she told of him only once', T, () => {
    const rows = Array.from({ length: 10 }, (_, i) => {
      const turn = ((i + 0.6) / 10) * 2 * PI;
      const w = arena([boxed()], at(Math.sin(turn) * 4.5, 0, 11 + Math.cos(turn) * 4.5)), a = w.archers[0], k = clock(w, a);
      w.run(0.05);
      w.alertAll();
      let out = 0;
      w.run(10, () => {
        w.setCamera(yawToward(w.player.pos, a.pos));
        return w.input(distXZ(w.player.pos, a.pos) > 3.5 ? ['forward'] : []);
      }, () => {
        heal(w);
        if (!inside(BOX, a.pos)) out++;
        k.look();
        return k.c.loosed < Infinity;
      });
      return { ...k.c, out };
    });
    console.log(`[border] the real player after her: her arrow after ${rows.map((r) => r.loosed.toFixed(2)).join(' ')} s`);
    for (const r of rows) {
      expect(r.out).toBe(0);
      expect(r.loosed).toBeLessThanOrEqual(4.6);
    }
  });

  it('2051 herself, on the real ground, down from her stand and chased: never out of her box, and she shoots', T, () => {
    const her = spawnOf(2051), b = her.guardBox!;
    const rows = [[3, 37], [4, 41], [2, 39]].map(([x, z], i) => {
      const w = arena([structuredClone(her)], at(x + (i - 1) * 3, her.pos.y + 1, z + 3.5), { level: J, player: 'stub' }), a = w.archers[0], ph = w.sim.physics, k = clock(w, a);
      w.run(0.05);
      Object.assign(a.pos, { x, z, y: ph.groundHeight(x, z, her.pos.y + 1).y });
      let out = 0;
      w.run(30, undefined, () => {
        after(w, a, 3, (px, pz) => ph.groundHeight(px, pz, w.player.pos.y + 1).y);
        w.alertAll();
        k.look();
        if (!inside(b, a.pos)) out++;
      });
      return { ...k.c, out, shots: w.releases(2051).length };
    });
    console.log(`[border] 2051 chased 30 s on the journey: steps outside ${rows.map((r) => r.out).join(' ')}, her first arrow after ${rows.map((r) => r.loosed.toFixed(2)).join(' ')} s, arrows ${rows.map((r) => r.shots).join(' ')}`);
    for (const r of rows) {
      expect(r.out).toBe(0);
      expect(r.shots).toBeGreaterThanOrEqual(2);
    }
  });
});

// ------------------------------------------------------------------------------------------------------------------ 3
const SILENT = [[115, 342], [2509, 344], [124, 3], [125, 3]] as const;
describe('3. the pairs', () => {
  it('the exempt ones are the five the lead named, and no other', () => {
    expect([...OTHER_GROUND_EXEMPT].sort()).toEqual(['113→91', '114→91', '115→91', '3012→503', '3013→503']);
  });
  it.each(SILENT)('%i holds her fire on group %i’s ground, and draws there when that group is not on the level', T, (id, g) => {
    const { level, her } = flatCopy(id, [g]), p = placeOn(level, her, g), alone = flatCopy(id, []);
    const row = { theirs: stand(level, her, p, 10), nobodys: stand(alone.level, alone.her, p, 10) };
    console.log(`[border] ${id}, he on group ${g}'s ground, ${distXZ(p, her.pos).toFixed(1)} m off: draws in 10 s ${row.theirs}; without that group ${row.nobodys}`);
    expect(row.theirs).toBe(0);
    expect(row.nobodys).toBeGreaterThan(0);
  });
  it.each([[113, 91], [114, 91], [115, 91], [3012, 503], [3013, 503]] as const)('%i shoots on group %i’s ground; an archer with another id at her post does not', T, (id, g) => {
    const { level, her } = flatCopy(id, [g]), p = placeOn(level, her, g);
    const row = { she: stand(level, her, p, 10), another: stand(level, { ...her, id: 9900 }, p, 10) };
    console.log(`[border] ${id}, he on group ${g}'s ground, ${distXZ(p, her.pos).toFixed(1)} m off: draws in 10 s ${row.she}; one with another id ${row.another}`);
    expect(row.she).toBeGreaterThan(0);
    expect(row.another).toBe(0);
  });
  // (the palace's 502, the drill yard's whites, carry a trigger of 54 m over the whole lane: held to their leash, it does not silence these two there)
  it.each([3012, 3013])('%i on the real level: in the lane, on group 503’s ground and in her line, she shoots', T, (id) => {
    const her = spawnOf(id), G = herGrounds(J, her), lane = J.spawns.enemies.filter((e) => e.groupId === 503);
    const probe = arena([structuredClone(her)], her.pos, { level: J, player: 'stub' }), ph = probe.sim.physics;
    const places: Vec3[] = [];
    for (const e of lane)
      for (let dx = -6; dx <= 6; dx += 1.5)
        for (let dz = -3; dz <= 3; dz += 1.5) {
          const p = at(e.pos.x + dx, 0, e.pos.z + dz);
          p.y = ph.groundHeight(p.x, p.z, e.pos.y + 0.6).y;
          const d = distXZ(p, her.pos);
          if (Math.abs(p.y - e.pos.y) > 0.3 || d < 9 || d > 27 || probe.archers[0].inNoDrawZone(probe.ctx(), p)) continue;
          if (!ph.isFree(box3(p.x - 0.35, p.y + 0.1, p.z - 0.35, p.x + 0.35, p.y + 1.7, p.z + 0.35)) || !ph.lineOfSight({ ...her.pos, y: her.pos.y + ARCHER_AI.bowHeight }, { ...p, y: p.y + 1.02 })) continue;
          places.push(p);
        }
    expect(places.length, 'places in her line').toBeGreaterThan(0);
    expect(places.filter((p) => holdsFire(G, p)), 'none of them closed to her').toEqual([]);
    const some = places.filter((_, i) => i % Math.max(1, Math.floor(places.length / 4)) === 0).slice(0, 4);
    const n = some.map((p) => stand(J, her, p, 8));
    console.log(`[border] ${id} over the lane: ${places.length} places in her line, draws in 8 s at ${some.length} of them ${n.join(' ')}`);
    expect(Math.max(...n)).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 4
describe('4. unless he has hit her', () => {
  const post7 = bladeSpawn(70, at(4, 0, 0), 0, { groupId: 7 });
  const level = () => {
    const L = flatLevel();
    L.spawns.enemies = [post7];
    return L;
  };
  const her = archerSpawn(10, at(0, 0, 20), PI);
  it.each(['blade', 'star'] as const)('struck by his %s from another group’s ground, 20 m off: she draws at him there, and not once only', T, (how) => {
    const untouched = stand(level(), her, at(0, 0, 0), 12), struck = stand(level(), her, at(0, 0, 0), 12, how);
    console.log(`[border] he on another group's ground, 20 m off: draws in 12 s ${untouched} untouched, ${struck} after his ${how}`);
    expect(untouched).toBe(0);
    expect(struck).toBeGreaterThanOrEqual(2);
  });
  it('the same for the real pairs, the short bow of 115 too', T, () => {
    for (const [id, g] of [...SILENT, [2051, 215], [2051, 213]] as const)
      for (const how of ['blade', 'star'] as const) {
        const { level: L, her: a } = flatCopy(id, [g]);
        expect(stand(L, a, placeOn(L, a, g), 10, how), `${id} on group ${g}'s ground, after his ${how}`).toBeGreaterThan(0);
      }
  });
  it('it lapses when she has lost him', T, () => {
    const w = arena([structuredClone(her)], at(0, 0, 0), { level: level(), player: 'stub' }), a = w.archers[0];
    const told = (s: number) =>
      w.run(s, undefined, () => {
        Object.assign(w.player.pos, { x: 0, z: 0 });
        heal(w);
        w.alertAll();
      });
    w.run(0.05);
    w.alertAll();
    strike(w, a, 'blade');
    told(8);
    expect(draws(w, 10)).toBeGreaterThan(0);
    // out of her sight and hearing, behind her and far off, until she has given him up
    w.run(40, undefined, () => {
      Object.assign(w.player.pos, { x: 0, z: 78 });
      return a.awareness() === 'unaware';
    });
    expect(a.awareness()).toBe('unaware');
    w.run(3, undefined, () => void Object.assign(w.player.pos, { x: 0, z: 78 })); // (whatever was in the air is spent)
    const n = draws(w, 10);
    told(10);
    expect(draws(w, 10) - n, 'under the rule again').toBe(0);
  });
});

describe("6. the moving fight (15 m) & the King's exit quiet disc (Lead 91e4b4dd, 27c6f633)", () => {
  const b115 = () => {
    const a115 = structuredClone(spawnOf(115));
    const b2506 = structuredClone(J.spawns.enemies.find((e) => e.id === 2506)!);
    return { a115, b2506 };
  };
  const makeEnemyStub = (id: number, groupId: number, pos: { x: number; y: number; z: number }, opts: { alive: boolean; alert: boolean }) => ({
    id, faction: 'enemy' as const, groupId, pos: { ...pos }, vel: at(0, 0, 0), yaw: 0,
    alive: () => opts.alive, hp: () => (opts.alive ? 100 : 0), maxHp: () => 100,
    awareness: () => (opts.alert ? 'alert' : 'unaware'),
    notice: () => {},
    bounds: () => ({ min: at(pos.x - 0.4, pos.y, pos.z - 0.4), max: at(pos.x + 0.4, pos.y + 1.8, pos.z + 0.4) }),
    update: () => {}, view: () => ({ telegraph: null }), receiveHit: () => ({ applied: false, damage: 0, killed: false, staggered: false }),
  });

  it('player 14 m from berserker 2506 post with 2506 alert 6 m away -> 115 begins 0 draws in 20 s; dead or asleep -> 115 draws', T, () => {
    const { a115, b2506 } = b115();
    const ox = a115.pos.x, oz = a115.pos.z;
    const her = { ...a115, pos: at(0, 0, 0) };
    const bers = { ...b2506, pos: at(b2506.pos.x - ox, 0, b2506.pos.z - oz) };
    const pSpot = at(bers.pos.x - 7, 0, bers.pos.z - 12.12); // 14.0 m from 2506's post (outside 10 m ground), 19.1 m from 115
    const bSpot = at(pSpot.x + 6, 0, pSpot.z); // 6 m from player
    const runCase = (opts: { alive: boolean; alert: boolean }) => {
      const base = flatLevel(); const L: Level = { ...base, spawns: { ...base.spawns, enemies: [her, bers] }, forts: [{ ...J.forts[0], bounds: { min: at(-60, -10, -60), max: at(60, 40, 60) }, shortBows: true }] };
      const w = arena([her], pSpot, { level: L, player: 'stub' });
      w.sim.add(makeEnemyStub(bers.id, bers.groupId!, bSpot, opts) as never);
      w.run(0.05);
      w.alertAll();
      w.run(20, undefined, () => { Object.assign(w.player.pos, pSpot); heal(w); w.alertAll(); });
      return draws(w, 115);
    };
    const alertDraws = runCase({ alive: true, alert: true });
    const asleepDraws = runCase({ alive: true, alert: false });
    const deadDraws = runCase({ alive: false, alert: true });
    console.log(`[border] 115 vs moving 2506 (14 m off post, 2506 6 m away): alert=${alertDraws}, asleep=${asleepDraws}, dead=${deadDraws}`);
    expect(alertDraws, '115 silent while berserker is alert within 15 m').toBe(0);
    expect(asleepDraws, '115 draws when berserker is asleep').toBeGreaterThan(0);
    expect(deadDraws, '115 draws when berserker is dead').toBeGreaterThan(0);
  });

  it("player on the King's ground (group 91) with berserker 2506 alert within 15 m -> 115 shoots (exempt fight wins)", T, () => {
    const { a115, b2506 } = b115();
    const g91 = J.spawns.enemies.filter((e) => e.groupId === 91).map((e) => structuredClone(e));
    const kingPost = g91[0].pos;
    const pSpot = at(kingPost.x + 2, 0, kingPost.z); // squarely on group 91's ground, ~17 m from 115
    const bSpot = at(pSpot.x + 6, 0, pSpot.z); // 2506 alert 6 m away!
    const base = flatLevel(); const L: Level = { ...base, spawns: { ...base.spawns, enemies: [a115, b2506, ...g91] }, forts: [{ ...J.forts[0], bounds: { min: at(-100, -10, -200), max: at(100, 40, 0) }, shortBows: true }] };
    const w = arena([{ ...a115, pos: at(a115.pos.x, 0, a115.pos.z) }], pSpot, { level: L, player: 'stub' });
    w.sim.add(makeEnemyStub(b2506.id, b2506.groupId!, bSpot, { alive: true, alert: true }) as never);
    w.run(0.05);
    w.alertAll();
    w.run(12, undefined, () => { Object.assign(w.player.pos, pSpot); heal(w); w.alertAll(); });
    const d = draws(w, 115);
    console.log(`[border] 115 on King's ground (91) with alert 2506 6 m away: draws=${d}`);
    expect(d, 'exempt King fight wins over moving berserker').toBeGreaterThan(0);
  });

  it("inside ambush 2512's quiet disc at the King's exit: untouched -> 124 draws 0 in 20 s; hit by a shuriken -> 124 answers with full warning (not a shelter)", T, () => {
    const spot = at(-40.5, 6.024, -114.5); // 1.5 m east of Bandit King's exit (-42, 6.0, -114.5), 27.2 m from #124, inside #2512's quiet disc
    const w0 = arena([structuredClone(spawnOf(124))], { ...spot }, { level: J, player: 'real' });
    w0.run(0.05);
    expect(w0.archers[0].inNoDrawZone(w0.ctx(), spot), 'spot is inside #2512 quiet disc').toBe(true);
    w0.run(20, undefined, () => { Object.assign(w0.player.pos, spot); heal(w0); w0.alertAll(); });
    expect(draws(w0, 124), 'no hit -> 0 draws in 20 s').toBe(0);

    const w1 = arena([structuredClone(spawnOf(124))], { ...spot }, { level: J, player: 'real' });
    w1.run(0.1);
    const a = w1.archers[0];
    const hp0 = a.hp();
    strike(w1, a, 'star');
    expect(a.hp(), 'star hits 124').toBeLessThan(hp0);
    w1.run(5, undefined, () => { Object.assign(w1.player.pos, spot); heal(w1); });
    const d1 = draws(w1, 124);
    console.log(`[border] 124 from #2512 quiet disc (27.2 m): untouched=0, after star hp ${hp0}->${a.hp()} draws=${d1}`);
    expect(d1, 'after star hit -> 124 answers').toBeGreaterThan(0);
    for (const e of w1.events('enemyTelegraph', (q) => q.enemyId === 124 && q.kind === 'shoot'))
      expect(e.p.duration, 'full warning').toBe(ARCHER.drawTelegraph);
  });

  it('a member of her own fort within 15 m of the player silences nobody of that fort (Lead d27a477c)', T, () => {
    const her = archerSpawn(9901, at(0, 0, 0), 0, { groupId: 2, fortId: 1 });
    const pSpot = at(0, 0, 18);
    const base = flatLevel();
    const L: Level = { ...base, spawns: { ...base.spawns, enemies: [her] }, forts: [{ ...J.forts[0], id: 1, bounds: { min: at(-40, -10, -40), max: at(40, 40, 40) }, shortBows: true }] };
    const w = arena([her], pSpot, { level: L, player: 'stub' });
    w.sim.add({ ...makeEnemyStub(9902, 777, at(5, 0, 18), { alive: true, alert: true }), fortId: 1 } as never);
    w.run(0.05);
    w.alertAll();
    w.run(10, undefined, () => { Object.assign(w.player.pos, pSpot); heal(w); w.alertAll(); });
    const d = draws(w, 9901);
    console.log(`[border] same-fort ally (groupId=777, fortId=1) 5 m from player: draws=${d}`);
    expect(d, 'same-fort ally within 15 m never silences fort archer').toBeGreaterThan(0);
  });
});

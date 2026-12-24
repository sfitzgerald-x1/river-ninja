// The rules a battle may add: who stands by (Battle.standBy), how it opens (Battle.opening), the ground in place of a leash, and the
// level check. Real reds and the real player; what they begin is read from the published telegraphs, where they stand from their positions.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type HitKind, type InputState, type Level, type SimContext } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, boxCenter, distXZ, Rng, type Vec3 } from '../../core/math';
import { battleProblems, heldGround, setBattleAsleep, standsBy } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { fireField } from '../shared/fire';
import { findAssassinationTarget, inFrame, inPicture, inPlayerView, VIEW_HALF_DEG } from '../shared/perception';
import { isWisp } from '../wisp';
import { Battles } from './battle';
import type { NinjaActor } from './index';
import { at, flatLevel, setupReal, solid, spawn, type World } from './testkit';

const PI = Math.PI;
const G = 78;
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
const red = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), Math.atan2(-x, -z), { groupId: G, ...extra });
const levelOf = (enemies: EnemySpawn[], rules: Rules | null = {}): Level => {
  const l: Level = { ...flatLevel([]), ...(rules ? { battles: [{ groupId: G, gap: 0.4, ...rules }] } : {}) };
  l.spawns = { ...l.spawns, enemies };
  return l;
};
interface Fight { w: World; b: Battles }
const build = (enemies: EnemySpawn[], rules: Rules | null = {}, he: Vec3 = at(0, 0, 0)): Fight => {
  const l = levelOf(enemies, rules);
  const w = setupReal(enemies, he, l, 0) as unknown as World;
  w.step(look(w)); // (everybody is placed, and he has a camera)
  const b = new Battles(l);
  begun.push(b);
  return { w, b };
};
/** He looks along +z, the camera behind and above him. */
const look = (w: World): InputState => ({ ...emptyInput(), cameraPos: at(w.player.pos.x, w.player.pos.y + 2.2, w.player.pos.z - 4), cameraYaw: 0 });
const wake = (f: Fight) => { for (const n of f.w.ninjas) n.notice(f.w.ctx(), { ...f.w.player.pos }, 'group'); };
/** `secs` with the runner after each step; he stands at 0, 0 and stays whole. */
const run = (f: Fight, secs: number, each: () => void = () => {}) => {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    f.w.player.health.hp = f.w.player.health.max;
    Object.assign(f.w.player.pos, { x: 0, y: 0, z: 0 });
    f.w.step(look(f.w));
    f.b.step(f.w.ctx());
    each();
  }
};
const hit = (f: Fight, n: NinjaActor, kind: HitKind, extra: Partial<MechanicsHitInfo> = {}): HitResultEx =>
  deliverHit(f.w.ctx(), n, { ...makeHit(f.w.player, n, { kind, damage: 10, knockback: 0 }), ...extra });
const tells = (f: Fight, id?: number) => f.w.log.filter((e) => e.type === 'enemyTelegraph' && (id === undefined || e.p.enemyId === id)).map((e) => e.time);

/** NOBODY IS EVER GONE ALIVE in a fight here (Battles.missing): the day one is, it is a fault to look into, not a restart to live with. */
const begun: Battles[] = [];
afterEach(() => {
  for (const b of begun.splice(0)) for (const m of b.missing()) expect(m, 'gone alive').toEqual({ groupId: m.groupId, now: 0, ever: 0 });
});

describe('one who stands by', () => {
  const A = 7801, S = 7803;
  const three = () => build([red(A, -2, 6), red(7802, 3, 8), red(S, 0, 12)], { standBy: [{ id: S, fallen: 1 }] });
  const begun = () => {
    const f = three();
    wake(f);
    run(f, 1);
    expect(standsBy(f.w.sim.physics, f.w.ninjas[2])).toBe(true);
    return { f, s: f.w.ninjas[2] };
  };
  it('never attacked, he begins nothing until one of the others has fallen, and nothing sooner than 0.5 s after', () => {
    const { f, s } = begun();
    run(f, 11);
    expect(tells(f, S)).toEqual([]);
    expect(tells(f).length, 'the others fight').toBeGreaterThan(0);
    const fell = f.w.sim.time;
    expect(hit(f, f.w.ninjas[0], 'swipe', { damage: 999 }).killed).toBe(true);
    run(f, 20);
    expect(standsBy(f.w.sim.physics, s)).toBe(false);
    expect(tells(f, S).length, 'then he fights').toBeGreaterThan(0);
    expect(tells(f, S)[0]).toBeGreaterThan(fell + 0.5 - 1e-6);
  });
  interface Blow { name: string; kind: HitKind; extra: Partial<MechanicsHitInfo>; both: boolean }
  const blows: Blow[] = [
    { name: 'a swipe on him alone', kind: 'swipe', extra: {}, both: false },
    { name: 'a swipe that also hits one who fights', kind: 'swipe', extra: {}, both: true },
    { name: 'a shuriken', kind: 'shuriken', extra: {}, both: false },
    { name: 'a Fire hit', kind: 'fire', extra: { thrown: true }, both: false },
    { name: 'its splash', kind: 'fire', extra: { thrown: true, splash: true }, both: false },
    { name: 'the circle', kind: 'spin', extra: { heavy: true }, both: false },
  ];
  // (the next blow comes once before and once after the runner has seen the first)
  it.each(blows.flatMap((b) => [{ ...b, after: false }, { ...b, after: true }]))(
    '$name wakes him at once and costs him nothing (the runner has been: $after)', ({ kind, extra, both, after }) => {
      const { f, s } = begun(), hp = s.hp(), struck = f.w.sim.time;
      if (both) expect(hit(f, f.w.ninjas[1], kind, extra).applied).toBe(true);
      expect(hit(f, s, kind, extra)).toEqual({ applied: false, damage: 0, killed: false, deflected: true });
      expect(f.w.events('deflect', (p) => p.targetId === S).at(-1)!.p).toMatchObject({ guard: true, kind, attackerId: f.w.player.id });
      expect(standsBy(f.w.sim.physics, s)).toBe(false);
      expect(hit(f, s, kind, extra).applied, 'the same step: turned too').toBe(false);
      expect(s.hp()).toBe(hp);
      f.w.step(look(f.w));
      if (after) f.b.step(f.w.ctx());
      expect(hit(f, s, 'swipe').applied, 'the next step: as in any fight').toBe(true);
      expect(s.hp()).toBeLessThan(hp);
      run(f, 20);
      expect(tells(f, S).length).toBeGreaterThan(0);
      expect(tells(f, S)[0]).toBeGreaterThan(struck + 0.5 - 1e-6);
    });
  it('ground set burning under him wakes him with its first tick, which costs him nothing; the later ones do', () => {
    const { f, s } = begun(), fire = fireField(f.w.sim.physics), hp = s.hp();
    fire.ignite(f.w.ctx(), { ownerId: f.w.player.id, faction: 'player', pos: { ...s.pos }, radius: 5, duration: 3, hitKind: 'fire' });
    let woke = NaN, then = NaN;
    run(f, 2.5, () => {
      fire.update(f.w.ctx());
      if (Number.isNaN(woke) && !standsBy(f.w.sim.physics, s)) [woke, then] = [f.w.sim.time, s.hp()];
    });
    expect(woke, 'he is awake').toBeGreaterThan(0);
    expect(then).toBe(hp);
    expect(s.hp()).toBeLessThan(hp);
  });
  it('started over, he stands by again', () => {
    const { f, s } = begun();
    hit(f, s, 'swipe');
    run(f, 0.1);
    expect(standsBy(f.w.sim.physics, s)).toBe(false);
    f.b.restart(G);
    expect(standsBy(f.w.sim.physics, s), 'it has not begun').toBe(false);
    run(f, 0.1);
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(standsBy(f.w.sim.physics, s)).toBe(true);
    const before = tells(f, S).length;
    run(f, 5);
    expect(tells(f, S).length).toBe(before);
    f.b.setWon(f.w.sim.physics, G);
    expect(standsBy(f.w.sim.physics, s), 'won').toBe(false);
  });
  it('he has not noticed the player as it begins: nobody can assassinate him, and the blow that wakes him tells him of the player', () => {
    // (he stands 1 m before the sneaking player, who is behind all three; the control: before it begins he can be assassinated)
    const f = build([[A, -6, 9], [7802, 6, 9], [S, 0, 1]].map(([id, x, z]) => spawn(id, at(x, 0, z), 0, { groupId: G })), { standBy: [{ id: S, fallen: 1 }] }), s = f.w.ninjas[2];
    for (let i = 0; i < 20; i++) f.w.step({ ...look(f.w), down: { ...look(f.w).down, sneak: true } });
    const target = () => findAssassinationTarget(f.w.ctx(), f.w.player);
    f.b.step(f.w.ctx());
    expect(s.awareness()).toBe('unaware');
    expect(target(), 'before it begins').not.toBeNull();
    f.w.ninjas[0].health.hp -= 1; // (it begins without a shout)
    f.b.step(f.w.ctx());
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(standsBy(f.w.sim.physics, s)).toBe(true);
    expect(s.awareness(), 'he still knows nothing').toBe('unaware');
    expect(target(), 'while he stands by').toBeNull();
    hit(f, s, 'swipe');
    f.b.step(f.w.ctx());
    expect(s.awareness()).toBe('alert');
  });
  it('before the battle has begun a blow hurts him as ever, and he has been attacked', () => {
    const f = three(), s = f.w.ninjas[2], hp = s.hp();
    f.b.step(f.w.ctx());
    expect(f.b.reports()[0].state).toBe('waiting');
    expect(standsBy(f.w.sim.physics, s)).toBe(false);
    expect(hit(f, s, 'swipe').applied).toBe(true);
    expect(s.hp()).toBeLessThan(hp);
    f.b.step(f.w.ctx());
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(standsBy(f.w.sim.physics, s)).toBe(false);
  });
});

describe('the opening', () => {
  const inView = (f: Fight) => new Set(f.w.ninjas.filter((n) => inPlayerView(f.w.ctx(), f.w.player, boxCenter(n.bounds()), VIEW_HALF_DEG)).map((n) => n.id));
  /** Four reds, the first before him, the others anywhere round him; watched until `alone` and a little longer. */
  const open = (seed: number) => {
    const quiet = 1.5, alone = 8, first = 7001 + seed * 10, rng = new Rng(seed * 7919 + 1), spots = [at(rng.range(-3, 3), 0, rng.range(7, 11))];
    while (spots.length < 4) {
      const a = rng.range(0, 2 * PI), r = rng.range(4.5, 13), p = at(Math.sin(a) * r, 0, Math.cos(a) * r);
      if (spots.every((q) => distXZ(p, q) >= 2.5)) spots.push(p);
    }
    const f = build(spots.map((p, i) => red(first + i, p.x, p.z)), { opening: { quiet, first, alone } }), { w, b } = f;
    if (seed % 2) hit(f, w.ninjas[1], 'swipe', { damage: 5 });
    else wake(f);
    b.step(w.ctx());
    expect(b.reports()[0].state).toBe('fighting');
    const t0 = w.sim.time, out = { first, quiet, alone, tells: [] as { id: number; t: number; seen: boolean }[], two: 0, near: 0 };
    let seen = inView(f);
    w.sim.events.on('enemyTelegraph', (e) => void out.tells.push({ id: e.enemyId, t: w.sim.time - t0, seen: seen.has(e.enemyId) }));
    const thrownBy = new Map<number, number>();
    w.sim.events.on('throw', (e) => void thrownBy.set(e.projectileId, e.ownerId));
    // who is within 6 m by his own steps: as enemies/turn.test.ts tells it, from the positions alone
    const outside = new Set<number>(), carried = new Set<number>(), began = new Set(w.ninjas.filter((n) => distXZ(n.pos, w.player.pos) < 6).map((n) => n.id));
    for (let i = 0; i < (alone + 1) * 60; i++) {
      w.player.health.hp = w.player.health.max;
      const was = { ...w.player.pos }, from = new Map(w.ninjas.map((n) => [n.id, { ...n.pos }]));
      w.step(look(w));
      const t = w.sim.time - t0;
      for (const n of w.ninjas) {
        if (distXZ(n.pos, w.player.pos) >= 6 - 1e-6) { outside.add(n.id); carried.delete(n.id); began.delete(n.id); continue; }
        if (outside.delete(n.id) && distXZ(n.pos, was) >= 6 - 1e-6) carried.add(n.id);
        if (carried.has(n.id) && distXZ(n.pos, was) < distXZ(from.get(n.id)!, was) - 0.01) carried.delete(n.id);
      }
      if (t < alone) out.near = Math.max(out.near, w.ninjas.filter((n) => distXZ(n.pos, w.player.pos) < 6 - 1e-6 && !carried.has(n.id) && (t >= 3 || !began.has(n.id))).length);
      const live = w.ninjas.filter((n) => {
        const a = n.debug().action;
        if (a === 'windup' || a === 'strike' || a === 'throwWindup') return true;
        return w.sim.projectiles.some((q) => {
          const v = q.view();
          return thrownBy.get(q.id) === n.id && q.alive() && !v.stuck && (w.player.pos.x - v.pos.x) * v.vel.x + (w.player.pos.z - v.pos.z) * v.vel.z > 0;
        });
      }).length;
      if (live > 1) out.two++;
      b.step(w.ctx());
      seen = inView(f);
    }
    return out;
  };
  it('20 of them, half begun by a blow: the quiet, then the first one, only from his view, one near him, one warning at a time', () => {
    for (let seed = 0; seed < 20; seed++) {
      const o = open(seed), why = `seed ${seed}: ${JSON.stringify(o.tells)}`;
      expect(o.tells.length, why).toBeGreaterThan(0);
      expect(o.tells[0].id, why).toBe(o.first);
      expect(o.tells[0].t, why).toBeGreaterThan(o.quiet - 1e-6);
      expect(o.tells[0].t, why).toBeLessThan(o.alone);
      expect(o.tells.filter((q) => q.t < o.alone - 1e-6 && !q.seen), why).toEqual([]);
      expect(o.near, why).toBeLessThanOrEqual(1);
      expect(o.two, why).toBe(0);
    }
  });
  it('in his view is in the picture he has: a phone held upright shows less, and nothing behind a stone or over the edge of it', () => {
    const f = build([red(7801, 0, 8)]), ctx = (aspect?: number) => ({ ...f.w.ctx(), input: { ...look(f.w), aimDir: at(0, 0, 1), ...(aspect ? { fovY: PI / 3, aspect } : {}) } }) as unknown as SimContext;
    const side = at(6, 1, 9); // (25 degrees off, from a camera 4 m behind him)
    expect([16 / 9, 9 / 19.5, undefined].map((a) => inPicture(ctx(a), side))).toEqual([true, false, true]);
    expect(inPicture(ctx(9 / 19.5), at(1, 1, 9))).toBe(true);
    expect(inPicture(ctx(16 / 9), at(0, 12, 9)), 'above it').toBe(false);
    expect(inPicture(ctx(16 / 9), at(0, 1, -9)), 'behind the camera').toBe(false);
    const l = flatLevel([solid(box3(-1, 0, 4, 1, 4, 5))]), w = setupReal([], at(0, 0, 0), l, 0) as unknown as World;
    w.step(look(w));
    const stone = { ...w.ctx(), input: { ...look(w), aimDir: at(0, 0, 1), fovY: PI / 3, aspect: 16 / 9 } } as unknown as SimContext;
    expect([inPicture(stone, at(0, 1, 9)), inPicture(stone, at(5, 1, 9))]).toEqual([false, true]);
    expect(inFrame(stone.input, at(0, 1, 9)), 'hidden, but not outside the picture').toBe(true);
    // (its edge at 13 m ahead of the camera: 13 x tan 30 degrees x 16 / 9 = 13.34 m to the side)
    expect([0.97, 1, 1.03].map((k) => inFrame(stone.input, at(13.2, 2.2, 9), k))).toEqual([false, true, true]);
    expect([0.97, 1, 1.03].map((k) => inFrame(stone.input, at(13.5, 2.2, 9), k))).toEqual([false, false, true]);
  });
  it('on such a phone those beside the picture begin nothing before `alone`', () => {
    const f = build([red(7801, 0, 8), red(7802, -7, 9), red(7803, 7, 9)], { opening: { quiet: 1, first: 7801, alone: 6 } }), { w, b } = f;
    const phone = (): InputState => ({ ...look(w), aimDir: at(0, 0, 1), fovY: PI / 3, aspect: 9 / 19.5 });
    const seen = () => w.sim.context(phone(), FIXED_DT); // (the runner reads the screen from the step's own input)
    wake(f);
    w.step(phone());
    b.step(seen());
    const t0 = w.sim.time, off: string[] = [];
    // (told from the positions of the step before: how far beside the camera's axis, per metre ahead of it)
    let was = new Map(w.ninjas.map((n) => [n.id, { ...n.pos }]));
    w.sim.events.on('enemyTelegraph', (e) => {
      const q = was.get(e.enemyId)!, t = w.sim.time - t0;
      if (t < 6 - 1e-6 && Math.abs(q.x) / (q.z + 4) > Math.tan(PI / 6) * (9 / 19.5) + 0.02) off.push(`${e.enemyId} at ${t.toFixed(2)}`);
    });
    for (let i = 0; i < 6 * 60; i++) {
      w.player.health.hp = w.player.health.max;
      Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
      was = new Map(w.ninjas.map((n) => [n.id, { ...n.pos }]));
      w.step(phone());
      b.step(seen());
    }
    expect(tells(f).length).toBeGreaterThan(0);
    expect(off).toEqual([]);
  });
  it('the first one dead as it begins: another begins after the quiet', () => {
    const f = build([red(7801, 0, 8), red(7802, -3, 9), red(7803, 3, 9)], { opening: { quiet: 1, first: 7801, alone: 6 } });
    f.b.step(f.w.ctx()); // (as in the game, the runner has seen all of them alive before: only so can he fall)
    hit(f, f.w.ninjas[0], 'swipe', { damage: 999 });
    wake(f);
    f.b.step(f.w.ctx());
    const t0 = f.w.sim.time;
    run(f, 6);
    expect(tells(f).length).toBeGreaterThan(0);
    expect(tells(f)[0] - t0).toBeGreaterThan(1 - 1e-6);
    expect(tells(f)[0] - t0).toBeLessThan(5);
  });
  it('the first one alive but unable to reach him: the others begin after `alone`', () => {
    // (a guard with a box of his own, 12 m off: he neither leaves it nor throws from it)
    const f = build([red(7801, 0, 14, { guardBox: box3(-2, 0, 12, 2, 0, 16) }), red(7802, -3, 9), red(7803, 3, 9)], { opening: { quiet: 1, first: 7801, alone: 4 } });
    wake(f);
    f.b.step(f.w.ctx());
    const t0 = f.w.sim.time;
    run(f, 10);
    expect(tells(f).length).toBeGreaterThan(0);
    expect(tells(f)[0] - t0).toBeGreaterThan(4 - 1e-6);
  });
  /** Where its first wisp rises; the named point is behind him. */
  const firstWisp = (front: number) => {
    const f = build([red(7801, 0, 1.9)], { ground: [box3(-12, 0, -12, 12, 0, front)], wisps: { from: at(0, 0, -6) }, opening: { quiet: 1, alone: 4 } });
    run(f, 0.1);
    wake(f);
    let spot: Vec3 | null = null;
    run(f, 0.5, () => {
      const q = f.w.sim.actors.find(isWisp);
      if (q && !spot) spot = { ...q.pos };
    });
    return { f, spot: spot as Vec3 | null };
  };
  it('its first wisp rises at least 8 m away and in his view; with no such place, where it always did', () => {
    const { f, spot } = firstWisp(20);
    expect(spot).not.toBeNull();
    expect(distXZ(spot!, at(0, 0, 0))).toBeGreaterThan(7.9);
    expect(inPlayerView(f.w.ctx(), f.w.player, { ...spot!, y: spot!.y + 1.1 }, VIEW_HALF_DEG + 1)).toBe(true);
    const near = firstWisp(2).spot;
    expect(near).not.toBeNull();
    expect(distXZ(near!, at(0, 0, -6))).toBeLessThan(2);
  });
});

describe('mourners', () => {
  const ground = [box3(-20, 0, -20, 20, 0, 20)];
  it('1 until it begins, evenly down to 0 over the quiet, 1 again once started over; nobody else', () => {
    const f = build([red(7801, 0, 8), red(7802, 3, 9)], { ground, opening: { quiet: 2, alone: 4, mourning: true } }), m = () => f.b.mourning(7801);
    expect(m(), 'before the first step').toBe(1);
    expect(f.b.mourning(7999)).toBeUndefined();
    wake(f);
    f.b.step(f.w.ctx());
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(m()).toBe(1);
    run(f, 0.5);
    expect(m()).toBeCloseTo(0.75, 2);
    run(f, 0.5);
    expect(m()).toBeCloseTo(0.5, 2);
    run(f, 1.1);
    expect(m()).toBe(0);
    f.b.restart(G);
    expect(m()).toBe(1);
  });
  it('asleep 1, won 0, and undefined in a battle without mourning or a level without battles', () => {
    const f = build([red(7801, 0, 8)], { ground, opening: { quiet: 2, alone: 4, mourning: true } });
    const boss = { id: 9001, faction: 'enemy', notice: () => {}, hp: () => 50, bossInfo: () => ({ engaged: true }) };
    f.b.step({ ...f.w.ctx(), actors: [...f.w.ctx().actors, boss] } as unknown as SimContext);
    expect(f.b.reports()[0].state).toBe('asleep');
    expect(f.b.mourning(7801)).toBe(1);
    f.b.setWon(f.w.sim.physics, G);
    expect(f.b.mourning(7801)).toBe(0);
    expect(build([red(7801, 0, 8)], { opening: { quiet: 2, alone: 4 } }).b.mourning(7801)).toBeUndefined();
    expect(build([red(7801, 0, 8)], null).b.mourning(7801)).toBeUndefined();
  });
});

describe('the ground in place of a leash', () => {
  const ground = [box3(-20, 0, -20, 20, 0, 20)];
  it('for a member while the battle is neither won nor asleep; not with a box of his own, not for others', () => {
    const f = build([red(7801, 0, 8), red(7802, 3, 9, { guardBox: box3(1, 0, 7, 5, 0, 11) }), red(7901, -3, 9, { groupId: 79 })], { ground });
    const phys = f.w.sim.physics, held = () => f.w.ninjas.map((n) => heldGround(phys, n));
    expect(held()[0]).toBe(ground);
    expect(held().slice(1)).toEqual([null, null]);
    setBattleAsleep(phys, G, true);
    expect(held()).toEqual([null, null, null]);
    setBattleAsleep(phys, G, false);
    expect(held()[0]).toBe(ground);
    f.b.setWon(phys, G);
    expect(held()).toEqual([null, null, null]);
  });
  it('a battle without a ground: his own leash', () => {
    const f = build([red(7801, 0, 8)]);
    expect(heldGround(f.w.sim.physics, f.w.ninjas[0])).toBeNull();
  });
});

describe('the level check', () => {
  const two = [red(7801, 0, 8), red(7802, 3, 9)], ground = [box3(-20, 0, -20, 20, 0, 20)];
  const problems = (rules: Rules) => battleProblems(levelOf(two, rules));
  it('a sound battle and a level without battles: nothing', () => {
    expect(problems({ ground, wisps: { from: at(0, 0, 0) }, well: at(0, 0, 0), standBy: [{ id: 7802, fallen: 1 }], opening: { quiet: 1, first: 7801, alone: 5 } })).toEqual([]);
    expect(battleProblems(levelOf(two, null))).toEqual([]);
  });
  const wrong: { name: string; rules: Rules; says: RegExp }[] = [
    { name: 'a first one who is no member', rules: { opening: { quiet: 1, first: 7999, alone: 5 } }, says: /first 7999/ },
    { name: 'one who stands by and is no member', rules: { standBy: [{ id: 7999, fallen: 1 }] }, says: /standBy 7999/ },
    { name: 'nobody need fall', rules: { standBy: [{ id: 7802, fallen: 0 }] }, says: /0 fallen/ },
    { name: 'more must fall than there are others', rules: { standBy: [{ id: 7802, fallen: 2 }] }, says: /2 fallen/ },
    { name: 'a member of a class without its part', rules: {}, says: /7802 \(noPartYet\)/ },
    { name: 'wisps from a point off the ground', rules: { ground, wisps: { from: at(0, 0, 30) } }, says: /outside its ground/ },
    { name: 'a ground too small for wisps', rules: { ground: [box3(-0.5, 0, 7.5, 3.5, 0, 9.5)], wisps: { from: at(1, 0, 8) } }, says: /too small/ },
    { name: 'wisps without a ground', rules: { wisps: { from: at(0, 0, 0) } }, says: /wisps/ },
    { name: 'a well without a ground', rules: { well: at(0, 0, 0) }, says: /well/ },
    { name: 'a post off the ground', rules: { ground: [box3(-2, 0, 0, 2, 0, 20)] }, says: /7802/ },
  ];
  it.each(wrong)('$name: one sentence', ({ name, rules, says }) => {
    const p = name.includes('class') ? battleProblems(levelOf([two[0], { ...two[1], class: 'noPartYet' as never }], rules)) : problems(rules);
    expect(p.length).toBe(1);
    expect(p[0]).toMatch(says);
  });
  it('two entries with one groupId: one sentence', () => {
    const l = levelOf(two);
    l.battles!.push({ groupId: G, gap: 0.4 });
    expect(battleProblems(l)).toEqual([expect.stringContaining(`${G}`)]);
  });
});

describe('off means off', () => {
  it('without the new fields, absent or undefined, 20 s of four reds publish the same events', () => {
    const log = (rules: Rules) => {
      const f = build([red(7801, -3, 9), red(7802, 3, 9), red(7803, -7, 12), red(7804, 7, 12)], rules);
      wake(f);
      run(f, 20);
      return f.w.log;
    };
    const a = log({}), b = log({ standBy: undefined, opening: undefined });
    expect(a.length).toBeGreaterThan(50);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
  it('in a level without battles nobody stands by, no ground is held, and nothing is wrong', () => {
    const f = build([red(7801, 0, 8)], null);
    expect(standsBy(f.w.sim.physics, f.w.ninjas[0])).toBe(false);
    expect(heldGround(f.w.sim.physics, f.w.ninjas[0])).toBeNull();
    expect(battleProblems(f.w.sim.level)).toEqual([]);
  });
});

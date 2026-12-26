// The rules a battle may add: who stands by (Battle.standBy), how it opens (Battle.opening), the ground in place of a leash, and the
// level check. Real reds and the real player; what they begin is read from the published telegraphs, where they stand from their positions.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type CharacterView, type EnemySpawn, type HitKind, type InputState, type Level, type SimContext } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, boxCenter, boxContains, distXZ, Rng, type Box3, type Vec3 } from '../../core/math';
import { battleProblems, heldGround, setBattleAsleep, standsBy, type StandByV2 } from '../shared/battle';
import { deliverHit, makeHit, NO_HIT, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { fireField } from '../shared/fire';
import { findAssassinationTarget, inFrame, inPicture, inPlayerView, VIEW_HALF_DEG } from '../shared/perception';
import { SharedTurn, TURN } from '../shared/turn';
import { NINJA } from '../shared/tuning';
import { arena, archerSpawn } from '../archer/testkit';
import { isWisp } from '../wisp';
import { BATTLE, Battles } from './battle';
import { squadFor } from './squad';
import type { NinjaActor } from './index';
import { at, flatLevel, setupReal, solid, spawn, type World } from './testkit';

const PI = Math.PI;
const G = 78;
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
/** Battle.standBy with `on` and `also` (until they are in the contract). */
const bays = (...s: StandByV2[]) => s as Battle['standBy'];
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
    // GUARDS shared/battle.ts battleProblems(): `fallen` left out where there is an `on`; the two together
    expect(problems({ ground, standBy: bays({ id: 7802, on: ground, also: [7801] }) })).toEqual([]);
    expect(problems({ ground, standBy: bays({ id: 7802, fallen: 1, on: ground, also: [7801] }) })).toEqual([]);
  });
  const wrong: { name: string; rules: Rules; says: RegExp }[] = [
    { name: 'a first one who is no member', rules: { opening: { quiet: 1, first: 7999, alone: 5 } }, says: /first 7999/ },
    { name: 'one who stands by and is no member', rules: { standBy: [{ id: 7999, fallen: 1 }] }, says: /standBy 7999/ },
    { name: 'nobody need fall', rules: { standBy: [{ id: 7802, fallen: 0 }] }, says: /0 fallen/ },
    { name: 'more must fall than there are others', rules: { standBy: [{ id: 7802, fallen: 2 }] }, says: /2 fallen/ },
    { name: 'one who waits for nothing', rules: { standBy: bays({ id: 7802, on: [] }) }, says: /standBy 7802 has neither/ },
    { name: 'a mate who is no member', rules: { standBy: bays({ id: 7802, on: ground, also: [7999] }) }, says: /7802 also joins for 7999/ },
    { name: 'a place, but a number nobody can reach', rules: { standBy: bays({ id: 7802, fallen: 2, on: ground }) }, says: /2 fallen/ },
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

// ------------------------------------------------------------------------------------------------ THE WATCH TOWER'S BAYS
/** Reds and archers with the runner. `he`: where the player is put before every step (null: he moves himself). `pose`: what his view says of him instead of the truth. */
function tower(enemies: EnemySpawn[], solids: Box3[], he: Vec3, rules: Rules, player: 'stub' | 'real' = 'stub') {
  const level: Level = { ...flatLevel(solids.map((b) => solid(b))), battles: [{ groupId: G, gap: 0.4, ...rules }] };
  level.spawns = { ...level.spawns, enemies };
  const w = arena(enemies, he, { level, player }), b = new Battles(level), own = w.player.view.bind(w.player);
  begun.push(b);
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health, of = (id: number) => w.enemies.find((e) => e.id === id)!;
  const f = {
    w, b, of, he: { ...he } as Vec3 | null, pose: null as Partial<CharacterView> | null,
    waits: (id: number) => standsBy(w.sim.physics, { id }),
    tells: (id: number) => w.events('enemyTelegraph', (p) => p.enemyId === id),
    step(input: InputState = emptyInput()): void {
      health.hp = health.max;
      if (f.he) Object.assign(w.player.pos, f.he);
      w.step(input);
      b.step(w.ctx());
    },
    run(secs: number, each: () => void = () => {}): void {
      for (let i = 0; i < Math.round(secs * 60); i++) {
        f.step();
        each();
      }
    },
    notice: (id: number) => of(id).notice(w.ctx(), { ...w.player.pos }, 'group'),
    swipe: (id: number, damage: number) => deliverHit(w.ctx(), of(id), makeHit(w.player, of(id), { kind: 'swipe', damage, knockback: 0 })),
  };
  w.player.view = () => ({ ...own(), ...f.pose });
  f.step(); // (everybody is placed)
  return f;
}

describe('one who keeps a bay (standBy `on`, `also`)', () => {
  const CAMP = 7801, BAY = 7803, HER = 7804, post = at(-3, 3, 14);
  const deck = box3(-6, 0, 10, 6, 3, 16), bay = box3(-6, 3, 10, 6, 3, 16), onIt = at(0, 3, 11);
  const make = (standBy: Rules['standBy'], archer = true) => tower([
    red(CAMP, 0, 5), spawn(BAY, post, PI, { groupId: G }), ...(archer ? [archerSpawn(HER, at(4, 3, 15), PI, { groupId: G })] : []),
  ], [deck], at(0, 0, 0), { standBy, lanes: { far: [HER] } });
  type Tower = ReturnType<typeof make>;
  /** The camp's red is awake and fights, and the alarm has reached the bay; the one in it stands by. */
  const camp = (standBy = bays({ id: BAY, on: [bay], also: [HER] }), archer = true): Tower => {
    const f = make(standBy, archer);
    f.notice(CAMP);
    f.notice(BAY);
    f.run(0.5);
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(f.waits(BAY)).toBe(true);
    return f;
  };
  const keeps = (f: Tower, why: string) => () => {
    expect(f.waits(BAY), why).toBe(true);
    expect(distXZ(f.of(BAY).pos, post), why).toBeLessThan(0.6);
    expect(f.of(BAY).pos.y, why).toBeGreaterThan(2.9);
  };

  // GUARDS battle.ts rules(): `fallen ?? Infinity`, and standsOn()'s x/z: neither the alarm nor the fight below brings him down
  it('the camp fights below and its alarm has reached him: he keeps his landing', () => {
    const f = camp();
    f.run(10, keeps(f, 'the camp fights'));
    expect(f.tells(BAY)).toEqual([]);
    expect(f.tells(CAMP).length, 'the camp does fight').toBeGreaterThan(0);
  });
  it('the control: the same red, who does not stand by, leaves it', () => {
    const f = make(undefined);
    f.notice(CAMP);
    f.notice(BAY);
    let far = 0;
    f.run(10, () => { far = Math.max(far, distXZ(f.of(BAY).pos, post)); });
    expect(far).toBeGreaterThan(0.6);
  });
  // GUARDS battle.ts standsOn(): `he.view().grounded` (the place and the height are the bay's: only his hands hold him)
  it('hanging at the bay does not wake him; the player\'s feet on it do, at once, and he attacks no sooner than 0.5 s after', () => {
    const f = camp();
    f.he = { ...onIt };
    f.pose = { anim: 'ledgeHang', grounded: false };
    f.run(3, keeps(f, 'he hangs'));
    expect(f.tells(BAY)).toEqual([]);
    f.pose = { anim: 'idle', grounded: true };
    f.step();
    const stood = f.w.sim.time;
    expect(f.waits(BAY), 'his feet are on it').toBe(false);
    f.run(20);
    expect(f.tells(BAY).length, 'he attacks').toBeGreaterThan(0);
    expect(f.tells(BAY)[0].time).toBeGreaterThan(stood + 0.5 - 1e-6);
  });
  // GUARDS battle.ts standsOn(): the height
  it('on the ground right under a bay that hangs over him, the player is not in it', () => {
    const high = box3(-6, 3, -6, 6, 3, 16), f = camp(bays({ id: BAY, on: [high], also: [HER] }));
    f.run(3, keeps(f, 'he stands under it'));
  });
  // GUARDS battle.ts rules(): `also?.some(hit)`, a wound and a fall
  it.each([{ name: 'struck', damage: 1 }, { name: 'felled', damage: 999 }])('his archer $name: he wakes at once, with the player far off his bay', ({ damage }) => {
    const f = camp();
    expect(f.swipe(CAMP, 1).applied, 'a blow on the camp').toBe(true);
    f.run(0.1, keeps(f, 'that is no mate of his'));
    expect(f.swipe(HER, damage).applied).toBe(true);
    f.step();
    expect(f.waits(BAY)).toBe(false);
    f.run(25);
    expect(f.tells(BAY).length, 'he fights').toBeGreaterThan(0);
  });
  // GUARDS battle.ts rules(): `!b.on?.length` where one of those left would join
  it('the camp is down and only he is left: he keeps his bay until the player stands on it', () => {
    const f = camp(bays({ id: BAY, on: [bay] }), false);
    expect(f.swipe(CAMP, 999).killed).toBe(true);
    f.run(3, keeps(f, 'nobody else is left'));
    f.he = { ...onIt };
    f.pose = { anim: 'idle', grounded: true };
    f.step();
    expect(f.waits(BAY)).toBe(false);
  });

  // ---- `handsOn`: his feet in one of these boxes while his hands are busy
  type Post = NonNullable<Battle['standBy']>[number];
  const faces = [box3(3, 1, 9, 5, 2.8, 10), box3(-1, 1, 9, 1, 2.8, 10)], onFace = at(0, 1.2, 9.6);
  const byHand: Post = { id: BAY, on: [bay], handsOn: faces, also: [HER] };
  /** One step with his feet at `p`, in the air (the stub has no hang of its own: it would go on gathering speed). */
  const airborne = (f: Tower, p: Vec3, anim: CharacterView['anim']): void => {
    f.he = p;
    f.pose = { anim, grounded: false };
    Object.assign(f.w.player.vel, at(0, 0, 0));
    f.step();
  };
  // GUARDS battle.ts rules(): `handsBusy(p)`
  it.each([{ anim: 'jump', up: true }, { anim: 'fall', up: false }] as const)('$anim through a `handsOn` box with his hands free: he keeps his bay; the control: a hang there wakes him', ({ anim, up }) => {
    const f = camp([byHand]), kept = keeps(f, anim);
    let inside = 0;
    for (let i = 0; i <= 34; i++) {
      airborne(f, at(0, (up ? i : 34 - i) / 10, 9.6), anim);
      if (boxContains(faces[1], f.w.player.pos)) inside++;
      kept();
    }
    expect(inside, 'he did pass through it').toBeGreaterThan(10);
    airborne(f, { ...onFace }, 'ledgeHang');
    expect(f.waits(BAY)).toBe(false);
  });
  // GUARDS battle.ts rules(): boxContains() on his feet, without standsOn()'s margins
  it.each([
    { where: 'under', p: at(0, 0.8, 9.6) }, { where: 'over', p: at(0, 3, 9.6) }, { where: 'between', p: at(2, 1.2, 9.6) }, { where: 'in front of', p: at(0, 1.2, 8.5) },
  ])('hanging $where the `handsOn` boxes, in none of them: he keeps his bay', ({ p }) => {
    const f = camp([byHand]), kept = keeps(f, 'he hangs outside');
    for (let i = 0; i < 60; i++) {
      airborne(f, { ...p }, 'ledgeHang');
      expect(faces.some((b) => boxContains(b, f.w.player.pos))).toBe(false);
      kept();
    }
  });
  // GUARDS battle.ts rules(): `handsOn.some`, and `also` read one way only
  it('hanging in one of several `handsOn` boxes wakes him in that step, and he throws within 4 s; his archer stands by as before', () => {
    // (his bay is the ground floor here: from the deck he would drop after the player first. She has a post of her own, so her waking would show)
    const own = box3(-2, 0, -2, 2, 0, 2), hers = box3(20, 0, 20, 24, 0, 24);
    const f = tower([red(CAMP, -5, 3), spawn(BAY, at(0, 0, 0), 0, { groupId: G }), archerSpawn(HER, at(4, 3, 15), PI, { groupId: G })],
      [deck], at(0, 0, 9.6), { standBy: [{ ...byHand, on: [own] }, { id: HER, on: [hers] }], lanes: { far: [HER] } });
    f.notice(CAMP);
    f.notice(BAY);
    f.step();
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(f.swipe(CAMP, 999).killed, 'nobody else asks for the turn').toBe(true);
    f.run(0.5);
    expect([f.waits(BAY), f.waits(HER)]).toEqual([true, true]);
    expect(f.tells(BAY)).toEqual([]);

    airborne(f, { ...onFace }, 'ledgeHang');
    const joined = f.w.sim.time;
    expect(faces.map((b) => boxContains(b, f.w.player.pos))).toEqual([false, true]);
    expect([f.waits(BAY), f.waits(HER)], 'he joins, she does not').toEqual([false, true]);
    const hang = (secs: number) => {
      for (let i = 0; i < Math.round(secs * 60); i++) {
        airborne(f, { ...onFace }, 'ledgeHang');
        expect(f.waits(HER), 'his waking is no call to her').toBe(true);
      }
    };
    hang(4);
    const first = f.tells(BAY)[0];
    expect(first?.p.kind, 'a warning within 4 s').toBe('throw');
    expect(first.time).toBeGreaterThan(joined + 0.5 - 1e-6);
    hang(1);
    expect(f.w.events('throw', (p) => p.ownerId === BAY).length, 'and the star flies').toBeGreaterThan(0);
  });
});

describe('while his hands are busy the blades hold', () => {
  // GUARDS turn.ts ask(): `this.bladesHeld && !this.far?.ids.has(id)`, and its place after the queue's bookkeeping
  it('the turn alone: the blade is refused and keeps his place, the far lane is not; let go, he begins with the next step', () => {
    const t = new SharedTurn({ gap: 0.4, lanes: { far: [2] } });
    let blade = 0, far = 0;
    t.setBladesHold(true);
    for (let i = 1; i <= 60; i++) {
      if (t.ask(1, i * FIXED_DT, false, 0.5)) blade++;
      if (t.ask(2, i * FIXED_DT, false, 0.9)) far++;
    }
    expect(blade).toBe(0);
    expect(far).toBeGreaterThan(0);
    expect(t.waited(1, 60 * FIXED_DT)).toBeCloseTo(59 * FIXED_DT, 6);
    t.setBladesHold(false);
    expect(t.ask(1, 61 * FIXED_DT, false, 0.5)).toBe(true);
  });

  const BLADE = 7801, HER = 7804;
  const beside = (anim: CharacterView['anim'], grounded: boolean) => {
    const f = tower([red(BLADE, -1.6, 0), archerSpawn(HER, at(9, 0, 14), Math.atan2(-9, -14), { groupId: G })], [], at(0, 0, 0), { lanes: { far: [HER] } });
    f.pose = { anim, grounded };
    f.notice(BLADE);
    f.notice(HER);
    f.run(10);
    expect(f.b.reports()[0].state).toBe('fighting');
    return f;
  };
  // GUARDS battle.ts step(): setBladesHold, and every pose in HANDS_BUSY
  it.each(['ledgeHang', 'climb', 'mantle'] as const)('%s, 10 s beside a red who is awake: he opens no warning, the archer still draws', (anim) => {
    const f = beside(anim, false);
    expect(f.tells(BLADE)).toEqual([]);
    const times = f.tells(HER).map(e => e.time);
    expect(times.length).toBeGreaterThan(0);
    if (anim === 'ledgeHang') {
      expect(times.length).toBeGreaterThan(1);
      const gap = Math.max(...times.slice(1).map((t, i) => t - times[i]));
      const draws = f.tells(HER);
      const quiet = Math.max(...times.slice(1).map((t, i) => t - times[i] - Number(draws[i].p.duration)));
      console.log(`[hands busy] archer in sight: max ${gap.toFixed(2)} s between warnings, ${quiet.toFixed(2)} s from end to next start (${times.length} in 10 s)`);
      expect(quiet).toBeLessThanOrEqual(BATTLE.farGraceSec);
    }
  });
  it('the control: standing there, he is attacked', () => {
    expect(beside('idle', true).tells(BLADE).length).toBeGreaterThan(0);
  });
  // GUARDS battle.ts dismiss(): the hold is taken back
  it('started over while he hangs, nothing is held any more', () => {
    const f = beside('ledgeHang', false), turn = squadFor(f.w.sim.physics, G).turn!, now = f.w.sim.time + 30;
    f.b.restart(G);
    // (3 s: a draw of hers still open is over first, and nothing lands within 1 s of it)
    let got = false;
    for (let k = 0; k < 180 && !got; k++) got = turn.ask(BLADE, now + k * FIXED_DT, false, NINJA.slashTelegraph);
    expect(got).toBe(true);
  });

  // GUARDS battle.ts step(): the hold ends the step the last far-lane archer falls (Lead d8f0949d)
  it('the last archer falls while he hangs: the hold ends and a blade warning opens', () => {
    const f = beside('ledgeHang', false);
    expect(f.tells(BLADE)).toEqual([]);
    const bow = f.w.sim.actors.find((a) => a.id === HER)!;
    deliverHit(f.w.ctx(), bow, makeHit(f.w.player, bow, { kind: 'swipe', damage: 500, knockback: 0 }));
    const fellAt = f.w.sim.time;
    f.run(3);
    const after = f.tells(BLADE).filter((e) => e.time >= fellAt - 1e-6);
    expect(after.length, 'blade opens warning once last far-lane archer falls').toBeGreaterThan(0);
  });
  // GUARDS turn.ts ask() + battle.ts step(): one-lane battle never holds blades while hanging (Lead d8f0949d)
  it('a one-lane battle (no lanes.far) with the player hanging 10 s: the hold is never set and the blade attacks as today', () => {
    const f = tower([red(BLADE, -1.6, 0)], [], at(0, 0, 0), {});
    f.pose = { anim: 'ledgeHang', grounded: false };
    f.notice(BLADE);
    f.run(10);
    expect(f.tells(BLADE).length, 'one-lane battle never holds blades').toBeGreaterThan(0);
  });
  // GUARDS shared/battle.ts battleProblems(): standBy.on box must touch the battle's ground (Lead d8f0949d)
  it('battleProblems reports a standBy.on place that does not touch the battle ground', () => {
    const sp = [red(7801, 0, 4), red(7802, 2, 4)];
    const l: Level = {
      ...flatLevel([]),
      spawns: { player: at(0, 0, -4), playerYaw: 0, enemies: sp },
      battles: [{ groupId: G, gap: 0.4, ground: [box3(-10, 0, 0, 10, 0, 20)], standBy: [{ id: 7802, on: [box3(40, 0, 40, 46, 2, 46)] }] }],
    };
    expect(battleProblems(l).some((m) => m.includes('does not touch'))).toBe(true);
  });

  // GUARDS battle.ts step(): the hold lasts to the end of the mantle (the real player's own hang and mantle, with a live far-lane archer)
  it('pulling himself over into a bay that is awake: no warning before his feet are down, no hit sooner than its whole warning after', () => {
    const f = tower([spawn(BLADE, at(0, 3, 14.5), 0, { groupId: G }), archerSpawn(HER, at(12, 3, 24), Math.atan2(-12, -14), { groupId: G })], [box3(-6, 0, 10, 6, 3, 20)], at(0, 0, 9.3), { lanes: { far: [HER] } }, 'real');
    f.he = null;
    f.run(0.5);
    const anim = () => f.w.player.view().anim, creep = (pressed: boolean) => ({ ...scriptedInput(['jump'], pressed ? ['jump'] : []), move: { x: 0, y: 0.3 } });
    f.step(creep(true));
    for (let i = 0; i < 90 && anim() !== 'ledgeHang'; i++) f.step(creep(false));
    expect(anim()).toBe('ledgeHang');
    f.notice(BLADE);
    f.notice(HER);
    let mantled = false;
    for (let i = 0; i < 90 && !f.w.player.view().grounded; i++) {
      f.step(scriptedInput(['forward']));
      mantled ||= anim() === 'mantle';
    }
    expect(mantled).toBe(true);
    expect(f.w.player.view().grounded).toBe(true);
    expect(f.w.player.pos.y).toBeCloseTo(3, 1);
    const down = f.w.sim.time;
    f.run(10);
    const first = f.tells(BLADE)[0], hits = f.w.events('hit', (p) => p.attackerId === BLADE && p.targetId === f.w.player.id);
    expect(first, 'he attacks').toBeDefined();
    // (an event carries its step's start, `down` is the end of the step in which his feet came down: the very next step at the soonest)
    expect(first.time).toBeGreaterThan(down - 1e-6);
    expect(hits.length, 'and hits one who stands still').toBeGreaterThan(0);
    expect(hits[0].time).toBeGreaterThan(first.time + (first.p.duration as number) - FIXED_DT - 1e-6);
  });

  // ---- the hold is for the arrows: a far lane that cannot shoot at him holds nobody
  type Tower = ReturnType<typeof tower>;
  const approach = (f: Tower) => distXZ(f.of(BLADE).pos, f.w.player.pos) / NINJA.chaseSpeed;
  /** From `from` to now, the first and the last wait included. 1.8 m below the lip he is out of a slash's height, so it is a star. */
  const pressed = (f: Tower, what: string, from: number, walk: number) => {
    const tells = f.tells(BLADE).filter((e) => e.time >= from - 1e-6), marks = [from, ...tells.map((e) => e.time), f.w.sim.time];
    const first = (tells[0]?.time ?? Infinity) - from, max = Math.max(...marks.slice(1).map((t, i) => t - marks[i]));
    console.log(`[hands busy] ${what}: first ${first.toFixed(2)} s (approach ${walk.toFixed(2)} s), max ${max.toFixed(2)} s`);
    expect(tells.map((e) => e.p.kind), 'a star at one who hangs').toContain('throw');
    expect(first, 'the first warning').toBeLessThanOrEqual(3 + walk);
    expect(max, 'the longest wait').toBeLessThanOrEqual(4);
  };

  // GUARDS battle.ts step(): a far-lane member who is alive and alert, but has no line to him, is no reason to hold the blades
  it.each([true, false])('really hanging, three alert archers walled in without a line to him (%s): the red near him throws for 15 s', (withBows) => {
    const bows = withBows ? [7804, 7805, 7806] : [], lip = 3;
    const pen = [box3(-8, 0, -10, 8, 8, -9), box3(-8, 0, -19, 8, 8, -18), box3(-8, 0, -18, -7, 8, -10), box3(7, 0, -18, 8, 8, -10)];
    const f = tower([red(BLADE, 3, 3), ...bows.map((id, i) => archerSpawn(id, at(i * 4 - 4, 0, -14), 0, { groupId: G }))],
      [box3(-6, 0, 10, 6, lip, 20), ...pen], at(0, 0, 9.3), withBows ? { lanes: { far: bows } } : {}, 'real');
    f.w.player.receiveHit = () => ({ ...NO_HIT }); // (a star that lands would knock him off the lip)
    f.he = null;
    f.run(0.5);
    const anim = () => f.w.player.view().anim, creep = (press: boolean) => ({ ...scriptedInput(['jump'], press ? ['jump'] : []), move: { x: 0, y: 0.3 } });
    f.step(creep(true));
    for (let i = 0; i < 90 && anim() !== 'ledgeHang'; i++) f.step(creep(false));
    expect(anim()).toBe('ledgeHang');
    expect(lip - f.w.player.pos.y).toBeCloseTo(1.8, 1);
    f.notice(BLADE);
    const from = f.w.sim.time, walk = approach(f);
    for (let i = 0; i < 15 * 60; i++) {
      if (i % 30 === 0) for (const id of bows) f.notice(id); // (they keep hearing of him)
      f.step();
      expect(anim()).toBe('ledgeHang');
      for (const id of bows) {
        expect(f.of(id).awareness(), `archer ${id}`).toBe('alert');
        expect(f.w.sim.physics.lineOfSight(boxCenter(f.of(id).bounds()), boxCenter(f.w.player.bounds())), `archer ${id} has a line`).toBe(false);
      }
    }
    for (const id of bows) expect(f.tells(id), `archer ${id}`).toEqual([]);
    pressed(f, withBows ? 'three archers without a line' : 'no far lane', from, walk);
  });

  it('within a slash’s height a hanging player still faces the blade', () => {
    const f = tower([red(BLADE, -1.6, 0)], [], at(0, 0.5, 0), {});
    f.pose = { anim: 'ledgeHang', grounded: false };
    f.notice(BLADE);
    f.run(4);
    expect(f.tells(BLADE)[0]?.p.kind).toBe('slash');
  });

  // GUARDS battle.ts step(): nor is one whom Garden.holdCaster keeps from casting (the fixture of battleActs.test.ts, with a red for its knight)
  it('the only far member held by `casterHold` while he hangs from the tower: the red throws, and goes on throwing for 15 s', () => {
    const CASTER = 7836, top = box3(-12, 2.8, 12, -2, 8, 24);
    const f = tower([red(BLADE, 4, 12), spawn(CASTER, at(0, 0, 30), PI, { groupId: G, class: 'sorcerer' })], [box3(-12, 0, 12, -2, 3, 24)], at(-3, 3.01, 16), {
      ground: [box3(-20, 0, 0, 20, 0, 40)], waves: [], lanes: { far: [CASTER] },
      acts: [{ keeper: BLADE, mains: [BLADE, CASTER], company: [CASTER], caster: CASTER, casterHold: { caster: CASTER, whileAlive: BLADE, box: top } }],
    });
    /** (the acts want the game's kind of camera) */
    const go = (secs: number, each: () => void = () => {}) => {
      for (let i = 0; i < Math.round(secs * 60); i++) {
        const p = f.w.player.pos;
        f.step({ ...emptyInput(), cameraPos: at(p.x, p.y + 2.6, p.z - 4), aimDir: at(0, 0, 1), fovY: PI / 3, aspect: 16 / 9 });
        each();
      }
    };
    go(1);
    expect(f.w.player.view().grounded, 'his last floor is the top').toBe(true);
    f.he = at(-1.6, 1.2, 16);
    f.pose = { anim: 'ledgeHang', grounded: false };
    const from = f.w.sim.time, walk = approach(f);
    go(15, () => {
      expect(f.of(CASTER).alive()).toBe(true);
      expect(f.of(CASTER).awareness(), 'the caster is awake').not.toBe('unaware');
      expect(f.waits(CASTER), 'and does not stand by').toBe(false);
    });
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(f.tells(CASTER), 'the caster is held').toEqual([]);
    pressed(f, 'the caster held', from, walk);
  });
});


it('a marked red keeps full health in the drill yard but still has 20 in the garden', () => {
  const yard = red(3004, 0, 10, { fodder: true });
  const garden = red(3160, 0, 12, { groupId: 530, fodder: true });
  const enemies = [yard, garden];
  const level = levelOf(enemies, { yard: { blocks: [{ leader: 3416, ranks: [yard.id] }], raiseSec: 1.5, waysPerStep: 3 } });
  level.battles!.push({ groupId: garden.groupId, gap: 0.4, acts: [{ keeper: 3081, mains: [3081], company: [garden.id] }] });
  const { ninjas } = setupReal(enemies, at(0, 0, 0), level, 0);
  expect(ninjas.map(a => [a.fodder, a.hp(), a.maxHp()])).toEqual([[true, NINJA.hp, NINJA.hp], [true, 20, 20]]);
});

describe('the garden ring on level ground', () => {
  const lawn = (press: number, visible: boolean) => {
    const keeper = 3081, id = 3160;
    const f = tower([red(keeper, 0, 30), red(id, 0, 12, { fodder: true })], [], at(0, 0, 0), {
      ground: [box3(-20, 0, -5, 20, 0, 40)], waves: [],
      acts: [{ keeper, mains: [keeper], company: [id], press }],
    });
    f.notice(id);
    const squad = squadFor(f.w.sim.physics, G);
    squad.requestThrow(id); // the bid he had while holding off must not pin a pressing red here
    const look = scriptedInput([], [], [], visible ? 0 : PI);
    look.cameraPos = at(0, 2.4, visible ? -3 : 3);
    look.aspect = 16 / 9;
    look.fovY = PI / 3;
    for (let i = 0; i < 360; i++) f.b.step(f.w.sim.step(look, FIXED_DT));
    return { f, id, squad };
  };
  it('with a place he closes from 12 m instead of keeping the throw bid behind the player', () => {
    const { f, id } = lawn(2, false);
    expect(f.tells(id).some(e => e.p.kind === 'slash')).toBe(true);
  });
  it('only a visible waiter throws when the keeper has the only place', () => {
    const { f, id, squad } = lawn(1, true);
    expect(squad.turn!.ring(id)).not.toBeNull();
    expect(f.tells(id)[0]?.p).toMatchObject({ kind: 'throw', duration: NINJA.throwTelegraph });
    const star = f.w.events('throw', p => p.ownerId === id)[0];
    expect(star.time - f.tells(id)[0].time).toBeGreaterThanOrEqual(NINJA.throwTelegraph - 1e-6);
    expect(lawn(1, false).f.tells(id)).toHaveLength(0);
  });
});

describe('spring stars: he hangs over the lawn', () => {
  // Translate (45.6, 81.8, 881.3) to the fixture floor at (0, 0, 0). Six reds stand behind him, the wall in front.
  const hang = () => {
    const ids = [3160, 3161, 3162, 3163, 3164, 3165];
    const f = tower(ids.map((id, i) => red(id, i * 2 - 5, -10 - (i % 3), { fodder: true })),
      [box3(-6, 0, 0.45, 6, 3.6, 2)], at(0, 1.8, 0), {});
    f.pose = { anim: 'ledgeHang', grounded: false };
    f.w.player.update = () => {}; // keep the stub on the lip, not falling
    Object.assign(f.w.player.pos, f.he);
    f.w.player.receiveHit = () => ({ ...NO_HIT });
    for (const id of ids) f.notice(id);
    const step = (wall: boolean) => {
      const look = scriptedInput([], [], [], wall ? 0 : PI);
      // Publish the projection: without it inPicture uses the hanging player's facing, not this camera.
      look.cameraPos = wall ? at(0, 4, -4) : at(0, 3.4, 0.2);
      look.aspect = 16 / 9;
      look.fovY = PI / 3;
      f.b.step(f.w.sim.step(look, FIXED_DT));
    };
    step(true);
    const turn = squadFor(f.w.sim.physics, G).turn!;
    const tells = () => f.w.events('enemyTelegraph');
    return { ...f, ids, step, turn, tells };
  };

  it.each([true, false])('six reds: camera on the wall (%s); stars fly only after their warning', (wall) => {
    const f = hang(), from = f.w.sim.time;
    f.turn.stage(3081, new Set(f.ids), 4);
    for (let i = 0; i < 15 * 60; i++) f.step(wall);
    const tells = f.tells(), marks = [...tells.map((e) => e.time), f.w.sim.time];
    expect(tells.length, 'the reds warn').toBeGreaterThan(1);
    const first = marks[0] - from, gap = Math.max(...tells.map((e, i) => marks[i + 1] - e.time));
    console.log(`[spring stars] ${wall ? 'wall' : 'reds'}: ${tells.length} warnings, first ${first.toFixed(2)} s, max after ${gap.toFixed(2)} s`);
    expect(first).toBeLessThanOrEqual(4.5);
    if (wall) expect(first).toBeGreaterThanOrEqual(TURN.behindGraceSec - FIXED_DT - 1e-6);
    expect(gap).toBeLessThanOrEqual(4);
    for (const e of tells) {
      const duration = wall ? TURN.behindWarningSec : NINJA.throwTelegraph;
      expect(e.p).toMatchObject({ kind: 'throw', duration });
      if (e.time + duration + FIXED_DT >= f.w.sim.time) continue;
      const star = f.w.events('throw', (p) => p.ownerId === e.p.enemyId).find((t) => t.time >= e.time);
      expect(star!.time - e.time).toBeGreaterThanOrEqual(duration - 1e-6);
      expect(star!.time - e.time).toBeLessThanOrEqual(duration + FIXED_DT + 1e-6);
    }
  });

  it('the keeper has the only place; looking back after a warning does not shorten it', () => {
    const f = hang();
    f.turn.stage(3081, new Set(f.ids), 1);
    for (let i = 0; i < 270 && !f.tells().length; i++) f.step(true);
    const first = f.tells()[0];
    expect(first?.p).toMatchObject({ kind: 'throw', duration: TURN.behindWarningSec });
    const id = first.p.enemyId as number;
    expect(f.turn.holds(id)).toBe(true);
    expect(f.turn.ring(id)).not.toBeNull();
    for (let i = 0; i < 60; i++) f.step(false);
    const star = f.w.events('throw', (p) => p.ownerId === id)[0];
    expect(star.time - first.time).toBeCloseTo(TURN.behindWarningSec, 6);
  });
});

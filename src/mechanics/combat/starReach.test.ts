// WHO A STAR ASKS (shuriken.ts BODY_REACH): only figures near this step's way get the full test. Here the old way, which asked everybody, is
// written out and asked beside the real one at every step of every projectile, on the real journey with all its figures: the same body at the
// same t, or nobody. Lines `STAR REACH …` are written down, not judged.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type EnemySpawn, type GameEvents, type HitResult, type InputState, type Level, type SimContext, type Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { emptyInput, scriptedInput } from '../../core/input';
import { boxCenter, closestPointOnBox, inflateBox, norm3, Rng, segmentBox, sub3, type Box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { StandPoint } from '../../perf/engage';
import { buildJourney } from '../../world';
import { ARCHER_AI, type ArcherActor } from '../archer';
import type { Player } from '../player';
import { makeHit, type MechanicsHitInfo } from '../shared/damage';
import { isEnemyActor, throwShuriken, type ShurikenSpec } from '../shared/enemy';
import { ABILITY, ARCHER, COMBAT, LAUNCH } from '../shared/tuning';
import { bodyless } from './drop';
import { BODY_REACH, createShuriken, LAUNCH_CLEAR_M, Shuriken } from './shuriken';

const T = 600_000;
const FIGHT_S = 20;
type Found = { target: Actor; t: number } | null;
/** What the search reads of a projectile. */
interface Inner {
  readonly pos: Vec3;
  readonly origin: Vec3;
  readonly dir0: Vec3;
  readonly radius: number;
  readonly kind: string;
  readonly spec: ShurikenSpec;
  readonly burst?: unknown;
  readonly passed: ReadonlySet<number>;
  readonly spentLeft: number | null;
  railSkip(): ((s: Solid) => boolean) | undefined;
}
type Search = (this: Inner, ctx: SimContext, d: Vec3, limit: number) => Found;

/** Figures that got the full test in the search under way, the old way's and the real one's. */
let oldAsked = 0;
let newAsked = 0;

/** THE OLD WAY, as it was before BODY_REACH: every living enemy of the level. */
function oldWay(s: Inner, ctx: SimContext, d: Vec3, limit: number): Found {
  if (s.spentLeft !== null) return null;
  let bestT = limit;
  let target: Actor | null = null;
  for (const a of ctx.actors) {
    if (!a.alive() || a.faction === s.spec.faction || a.id === s.spec.ownerId || s.passed.has(a.id) || ((s.burst || (s.kind === 'shuriken' && s.spec.faction === 'player')) && bodyless(a))) continue;
    oldAsked++;
    const body = a.bounds();
    if (s.spec.faction === 'player' && Math.hypot(s.pos.x - s.origin.x, s.pos.y - s.origin.y, s.pos.z - s.origin.z) < LAUNCH_CLEAR_M) {
      const c = boxCenter(body);
      if ((c.x - s.origin.x) * s.dir0.x + (c.y - s.origin.y) * s.dir0.y + (c.z - s.origin.z) * s.dir0.z <= 0) continue;
    }
    const h = segmentBox(s.pos, d, inflateBox(body, s.radius));
    if (!h || h.t >= bestT) continue;
    const entry = { x: s.pos.x + d.x * h.t, y: s.pos.y + d.y * h.t, z: s.pos.z + d.z * h.t };
    let t = h.t;
    if (!ctx.physics.lineOfSight(entry, closestPointOnBox(body, entry), s.railSkip())) {
      const direct = segmentBox(s.pos, d, body);
      if (!direct || direct.t >= bestT) continue;
      t = direct.t;
    }
    bestT = t;
    target = a;
  }
  return target ? { target, t: bestT } : null;
}

// ---------------------------------------------------------------- both ways, side by side
const proto = Shuriken.prototype as unknown as { earliestBody: Search };
const realWay = proto.earliestBody;
/** Where the two ways differed (the first few, in words), and how often. */
const wrong: string[] = [];
let wrongs = 0;
/** Searches made and bodies found by the old way; of the player's projectiles alone: searches, and figures fully tested. */
const count = { searches: 0, found: 0, his: 0, old: 0, now: 0, mostNow: 0 };

/** Counts who is asked for his box (nothing else in a search asks for it). */
const watched = new WeakSet<Actor>();
function watch(actors: readonly Actor[]): void {
  for (const a of actors) {
    if (watched.has(a)) continue;
    watched.add(a);
    const real = a.bounds.bind(a) as () => Box3;
    (a as { bounds: () => Box3 }).bounds = () => {
      newAsked++;
      return real();
    };
  }
}
const say = (f: Found): string => (f ? `${classOfActor(f.target)} ${f.target.id} at t ${f.t}` : 'nobody');

beforeAll(() => {
  proto.earliestBody = function (ctx, d, limit) {
    watch(ctx.actors);
    oldAsked = 0;
    const was = oldWay(this, ctx, d, limit);
    newAsked = 0;
    const is = realWay.call(this, ctx, d, limit);
    const asked = newAsked;
    count.searches++;
    if (was) count.found++;
    if (this.spec.faction === 'player' && this.spentLeft === null) {
      count.his++;
      count.old += oldAsked;
      count.now += asked;
      count.mostNow = Math.max(count.mostNow, asked);
    }
    if (was?.target !== is?.target || !Object.is(was?.t, is?.t)) {
      wrongs++;
      if (wrong.length < 10) wrong.push(`${this.kind} at ${JSON.stringify(this.pos)} by ${JSON.stringify(d)}: old ${say(was)}, new ${say(is)}`);
    }
    return is;
  };
});
afterAll(() => {
  proto.earliestBody = realWay;
});
const same = () => expect(wrongs, wrong.join('\n')).toBe(0);

// ---------------------------------------------------------------- the journey
let L: Level;
let sim: Sim;
let player: Player;
let battles: HeartBattles;
let stand: StandPoint;
let last: InputState = emptyInput();
const ctxNow = (): SimContext => sim.context(last, FIXED_DT);
/** A class by its spawn, and the same by its figure. */
const classOfSpawn = (e: EnemySpawn): string => e.boss ?? (e.kind === 'shogun' ? 'shogun' : (e.class ?? 'blade'));
const names = new WeakMap<Actor, string>();
function classOfActor(a: Actor): string {
  let n = names.get(a);
  if (!n) {
    const v = a.view();
    names.set(a, (n = v.kind === 'player' ? 'player' : (v.boss ?? v.ninjaClass ?? (v.kind === 'shogun' ? 'shogun' : 'blade'))));
  }
  return n;
}

function prepareFight(): void {
  last = emptyInput();
  sim = new Sim(L, { activation: true });
  battles = new HeartBattles(L, null, { sim, spawn: (s) => components.spawnSome(sim, L, s) });
  player = components.createPlayer(sim, L) as unknown as Player;
  components.spawnEnemies(sim, L);
  // (a fight lasts its 20 s: nothing hurts him)
  player.receiveHit = (): HitResult => ({ applied: false, damage: 0, killed: false });
  stand = new StandPoint(sim.physics, L);
}
beforeAll(() => {
  L = buildJourney(1);
  prepareFight();
}, T);

// ---------------------------------------------------------------- throws that change nothing in the world
const RADII = [COMBAT.shurikenRadius, ARCHER.arrowRadius, ABILITY.fire.boltRadius, 0.5];
const KINDS = ['shuriken', 'shuriken', 'kunai', 'arrow', 'cleaver', 'fireBolt'] as const;
const EPS = [-1e-3, -1e-9, 0, 1e-9, 1e-3];
const AXES = ['x', 'y', 'z'] as const;
const HOW = ['centre', 'edge', 'edge', 'past', 'wall'] as const;
let made = 0;
let nextStar = 5_000_000;

/** Flies one over `to`: from `back` m before it, along `dir`, until it is well past, at `speed`. It harms nobody (`harms`, a burst that
 *  everybody evades), and its events go to nobody. */
function fly(ctx: SimContext, to: Vec3, dir: Vec3, o: { back: number; speed: number; radius: number; kind: (typeof KINDS)[number]; at: Actor; burst?: boolean; dt?: number }): void {
  const quiet: SimContext = { ...ctx, dt: o.dt ?? FIXED_DT, events: new EventBus<GameEvents>() };
  const enemys = o.at.faction === 'player';
  const spec: ShurikenSpec = {
    kind: o.kind,
    radius: o.radius,
    ownerId: enemys ? -2 : player.id,
    faction: enemys ? 'enemy' : 'player',
    pos: { x: to.x - dir.x * o.back, y: to.y - dir.y * o.back, z: to.z - dir.z * o.back },
    vel: { x: dir.x * o.speed, y: dir.y * o.speed, z: dir.z * o.speed },
    damage: 1,
    hitKind: enemys ? 'enemyShuriken' : 'shuriken',
    gravity: 0,
    harms: () => false,
  };
  const s = new Shuriken(nextStar++, spec, o.burst ? () => 'evaded' : undefined);
  made++;
  for (let k = Math.ceil((o.back + 1.5) / (o.speed * quiet.dt)); k > 0 && s.alive() && !s.isStuck(); k--) {
    s.flightPreview(quiet);
    s.update(quiet);
  }
}

/** One throw at, along the very edge of, or past `t`, or between him and a wall. */
function throwAt(ctx: SimContext, t: Actor, rng: Rng): void {
  const real = t.bounds();
  // (his box is nowhere: at the place where he would stand)
  const box = real.max.y < -1e5 ? inflateBox({ min: { ...t.pos, y: t.pos.y + 0.35 }, max: { ...t.pos, y: t.pos.y + 1.35 } }, 0.35) : real;
  const radius = rng.pick(RADII);
  const how = rng.pick(HOW);
  const yaw = rng.range(-Math.PI, Math.PI);
  const pitch = rng.chance(0.2) ? rng.range(-1.4, 1.4) : rng.range(-0.3, 0.3);
  let dir: Vec3 = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
  const c = boxCenter(box);
  let to: Vec3 = { x: rng.range(box.min.x, box.max.x), y: rng.range(box.min.y, box.max.y), z: rng.range(box.min.z, box.max.z) };
  if (how === 'centre') to = c;
  else if (how === 'edge') {
    // along one face of the enlarged box, a hair inside, on or outside it
    const f = rng.int(0, 2);
    const face = AXES[f];
    const way = AXES[(f + rng.int(1, 2)) % 3];
    const e = radius + rng.pick(EPS);
    to[face] = rng.chance(0.5) ? box.max[face] + e : box.min[face] - e;
    dir = { x: 0, y: 0, z: 0 };
    dir[way] = rng.chance(0.5) ? 1 : -1;
  } else if (how === 'past') {
    to.x += rng.range(-3, 3);
    to.z += rng.range(-3, 3);
  } else if (how === 'wall') {
    const near = ctx.physics.querySolids(inflateBox(box, 1.5));
    if (near.length) {
      const w = closestPointOnBox(rng.pick(near).box, c);
      const k = rng.range(0, 1);
      to = { x: w.x + (c.x - w.x) * k, y: w.y + (c.y - w.y) * k, z: w.z + (c.z - w.z) * k };
    }
  }
  fly(ctx, to, dir, { back: rng.range(0.2, 2.4), speed: rng.range(15, 60), radius, kind: rng.pick(KINDS), at: t, burst: rng.chance(0.2), dt: rng.pick([FIXED_DT, FIXED_DT, FIXED_DT * 0.5, 0.05]) });
}

// ---------------------------------------------------------------- how far a box reaches from `pos`
/** By class: the farthest along x or z (what BODY_REACH is about), the farthest corner in space, and the poses it was seen in. */
type ReachByClass = Map<string, { flat: number; corner: number; poses: Set<string> }>;
const reachOf: ReachByClass = new Map();
/** Figures whose box was nowhere. */
const nowhere = new Set<string>();
function measure(actors: readonly Actor[], poses = false, measured = reachOf): void {
  for (const a of actors) {
    const b = a.bounds();
    if (b.max.y < -1e5) {
      nowhere.add(classOfActor(a));
      continue;
    }
    const n = classOfActor(a);
    let r = measured.get(n);
    if (!r) measured.set(n, (r = { flat: 0, corner: 0, poses: new Set() }));
    const x = Math.max(a.pos.x - b.min.x, b.max.x - a.pos.x);
    const y = Math.max(a.pos.y - b.min.y, b.max.y - a.pos.y);
    const z = Math.max(a.pos.z - b.min.z, b.max.z - a.pos.z);
    r.flat = Math.max(r.flat, x, z);
    r.corner = Math.max(r.corner, Math.sqrt(x * x + y * y + z * z));
    if (poses) r.poses.add(a.view().anim);
  }
}

/** `e` as nothing but its class, at `pos`, in no battle, squad, fort or ambush. */
const alone = (e: EnemySpawn, i: number, pos: Vec3): EnemySpawn => ({
  id: 9000 + i,
  kind: e.kind,
  ...(e.boss ? { boss: e.boss } : {}),
  ...(e.class ? { class: e.class } : {}),
  ...(e.class === 'wisp' ? { ground: e.ground } : {}), // (a wraith is not made without one)
  pos,
  yaw: 0,
  groupId: 990_000 + i,
});
/** Actors that are not in the fights' sim, in the same world. */
function apart(spawns: EnemySpawn[]): { actors: Actor[]; ctx: SimContext } {
  const own = new Sim(L);
  components.spawnSome(own, L, spawns);
  return { actors: own.actors, ctx: own.context(emptyInput(), FIXED_DT) };
}
/** One of each class of the journey. */
const oneOfEach = (): EnemySpawn[] => [...new Map(L.spawns.enemies.map((e) => [classOfSpawn(e), e])).values()];

/** Along each of the six faces of `a`'s enlarged box, 1e-6 m inside it and 1e-6 m outside: how many of the six each hit. */
function sixFaces(ctx: SimContext, a: Actor): { inside: number; outside: number } {
  const out = { inside: 0, outside: 0 };
  for (const side of ['inside', 'outside'] as const)
    for (let f = 0; f < 3; f++)
      for (const sign of [1, -1]) {
        const b = a.bounds();
        const e = COMBAT.shurikenRadius + (side === 'inside' ? -1e-6 : 1e-6);
        const to = boxCenter(b);
        to[AXES[f]] = sign > 0 ? b.max[AXES[f]] + e : b.min[AXES[f]] - e;
        const way = AXES[f === 2 ? 0 : 2];
        const dir = { x: 0, y: 0, z: 0 };
        dir[way] = 1;
        const was = count.found;
        // (an 'arrow' asks for no presence: every class counts, whatever it is about; half his box and 1 m before it)
        fly(ctx, to, dir, { back: (b.max[way] - b.min[way]) / 2 + 1, speed: COMBAT.shurikenSpeed, radius: COMBAT.shurikenRadius, kind: 'arrow', at: a });
        if (count.found > was) out[side]++;
      }
  return out;
}
/** m over the ground: nothing of the level is there. */
const OPEN_AIR = 200;

describe('a star asks only who is near its way, and hits as if it had asked everybody', () => {
  it('every class in the open air: 1e-6 m inside each face of the enlarged box it hits, 1e-6 m outside it does not', () => {
    const { actors, ctx } = apart(oneOfEach().map((e, i) => alone(e, i, { x: e.pos.x, y: e.pos.y + OPEN_AIR, z: e.pos.z })));
    for (const a of actors) expect({ who: classOfActor(a), ...sixFaces({ ...ctx, actors: [a] }, a) }).toEqual({ who: classOfActor(a), inside: 6, outside: 0 });
    measure(actors);
    same();
  }, T);

  it('an archer who leans out as far as she can: the farthest any box reaches', () => {
    const e = L.spawns.enemies.find((q) => q.class === 'archer')!;
    const A = ARCHER_AI.lean;
    const { actors, ctx } = apart([alone(e, 0, { x: e.pos.x, y: e.pos.y + OPEN_AIR, z: e.pos.z })]);
    const her = actors[0] as ArcherActor;
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1], [Math.SQRT1_2, Math.SQRT1_2]]) {
      (her as unknown as { leanBow: Vec3 }).leanBow = { x: her.pos.x + x * A.reach, y: her.pos.y + A.high + A.over, z: her.pos.z + z * A.reach };
      const b = her.bounds();
      expect(Math.max(b.max.x - her.pos.x, her.pos.x - b.min.x, b.max.z - her.pos.z, her.pos.z - b.min.z)).toBeCloseTo(Math.max(Math.abs(x), Math.abs(z)) * A.reach + 0.35, 6);
      expect(sixFaces(ctx, her)).toEqual({ inside: 6, outside: 0 });
      const rng = new Rng(77);
      for (let i = 0; i < 150; i++) throwAt(ctx, her, rng);
      measure(actors);
    }
    same();
  }, T);

  it('the wraith: buried nothing hits it where it lies, risen it is hit', () => {
    const e = L.spawns.enemies.find((q) => q.class === 'wisp')!;
    expect(e, 'the journey has its wraith').toBeDefined();
    const buried = sim.actors.find((a) => a.id === e.id)!;
    expect(buried.bounds().max.y, 'buried: its box is nowhere').toBeLessThan(-1e5);
    expect(buried.alive(), 'and yet it is alive').toBe(true);
    const rng = new Rng(7716);
    const was = count.found;
    for (let i = 0; i < 200; i++) throwAt({ ...ctxNow(), actors: [buried] }, buried, rng);
    expect(count.found).toBe(was);
    // (outside a battle it is never buried)
    const { actors, ctx } = apart([alone(e, 0, { ...e.pos })]);
    expect(bodyless(actors[0])).toBe(false);
    for (let i = 0; i < 200; i++) throwAt(ctx, actors[0], rng);
    expect(count.found).toBeGreaterThan(was + 20);
    measure([buried, ...actors]);
    same();
  }, T);

  it('the whole journey at rest: every figure at its post, before the first step', () => {
    const rng = new Rng(1);
    const ctx = ctxNow();
    for (const a of sim.actors) for (let i = 0; i < 4; i++) throwAt(ctx, a, rng);
    measure(sim.actors, true);
    same();
  }, T);

  const fight = (short: boolean) => () => {
    if (short) prepareFight();
    const before = { ...count, wrongs };
    const nearby = new Set<string>();
    const measured: ReachByClass = short ? new Map() : reachOf;
    // as few groups as hold every class: always the one with the most classes still missing
    const groups = new Map<number, EnemySpawn[]>();
    for (const e of L.spawns.enemies) groups.set(e.groupId, [...(groups.get(e.groupId) ?? []), e]);
    const missing = new Set(L.spawns.enemies.map(classOfSpawn));
    const fresh = (g: EnemySpawn[]): Set<string> => new Set(g.map(classOfSpawn).filter((c) => missing.has(c)));
    const fights: { group: EnemySpawn[]; first: EnemySpawn }[] = [];
    while (missing.size) {
      const group = [...groups.values()].reduce((a, b) => (fresh(b).size > fresh(a).size ? b : a));
      const now = fresh(group);
      fights.push({ group, first: group.find((e) => now.has(classOfSpawn(e)))! });
      if (short) break;
      for (const c of now) missing.delete(c);
    }

    const rng = new Rng(20);
    for (const { group, first } of fights) {
      const at = { ...count };
      const thrown = made;
      const ids = new Set(group.map((e) => e.id));
      const post = sim.actors.find((a) => a.id === first.id)?.pos ?? first.pos;
      const safe = stand.near(post, first.yaw);
      const x = post.x + Math.sin(first.yaw) * 6;
      const z = post.z + Math.cos(first.yaw) * 6;
      const spot: Vec3 = safe ? { ...safe } : { x, y: sim.physics.groundHeight(x, z, post.y + 2.5).y, z };
      const yaw = Math.atan2(post.x - spot.x, post.z - spot.z);
      player.teleport(spot, ctxNow(), yaw);
      const near = (): Actor[] => {
        const d = (a: Actor) => Math.hypot(a.pos.x - player.pos.x, a.pos.y - player.pos.y, a.pos.z - player.pos.z);
        return sim.actors.filter((a) => a !== player && d(a) < 40).sort((a, b) => d(a) - d(b)).slice(0, 8);
      };
      const steps = Math.round((short ? 6 : FIGHT_S) / FIXED_DT);
      for (let k = 0; k < steps; k++) {
        if (k % 60 === 0) for (const a of sim.actors) if (ids.has(a.id) && isEnemyActor(a) && a.alive()) a.notice(ctxNow(), { ...player.pos }, 'group');
        // he sneaks, rolls and jumps in turn
        const m = k % 180;
        last = m < 40 ? scriptedInput(['sneak'], [], [], yaw) : m === 70 ? scriptedInput(['left'], ['dodge'], [], yaw) : m === 71 ? scriptedInput([], [], ['dodge'], yaw) : m === 130 ? scriptedInput(['jump'], ['jump'], [], yaw) : scriptedInput([], [], [], yaw);
        player.health.hp = player.health.max; // (a fall or the water does not end it either)
        sim.step(last, FIXED_DT);
        battles.step(ctxNow());
        if (Math.hypot(player.pos.x - spot.x, player.pos.z - spot.z) > 3 || player.pos.y < spot.y - 2) player.teleport(spot, ctxNow(), yaw);
        const them = near();
        const foes = them.filter((a) => a.alive());
        if (short) for (const a of foes) if (ids.has(a.id)) nearby.add(classOfActor(a));
        // his own star, a real one: it staggers, is dodged, turned or sticks (and hardly hurts, so that they last)
        if (k % 20 === 0 && foes.length) {
          const from = { x: player.pos.x, y: player.pos.y + 1.2, z: player.pos.z };
          const dir = norm3(sub3(boxCenter(rng.pick(foes).bounds()), from));
          throwShuriken(ctxNow(), createShuriken, { ownerId: player.id, faction: 'player', pos: from, vel: { x: dir.x * COMBAT.shurikenSpeed, y: dir.y * COMBAT.shurikenSpeed, z: dir.z * COMBAT.shurikenSpeed }, damage: 0.1, hitKind: 'shuriken' });
        }
        // a blow that throws one of them; in the last 2 s it kills
        const end = k >= steps - 120;
        if (foes.length && (end ? k % 10 === 0 : k % 150 === 75)) {
          const a = rng.pick(foes);
          const blow: MechanicsHitInfo = { ...makeHit(player, a, { kind: 'launcher', damage: end ? 1e5 : 0.1, knockback: 10, heavy: true }), launch: LAUNCH.vy };
          a.receiveHit(blow, ctxNow());
        }
        if (k % 16 === 0) {
          const ctx = ctxNow();
          for (let i = 0; i < 4 && them.length; i++) throwAt(ctx, rng.pick(them), rng);
          throwAt(ctx, player, rng);
          measure(them, true, measured);
        }
        measure(sim.actors, false, measured);
      }
      const his = Math.max(1, count.his - at.his);
      console.log(`STAR REACH group ${first.groupId} (${[...new Set(group.map(classOfSpawn))].join(', ')}): ${made - thrown} throws, ${count.found - at.found} bodies met; fully tested a star and step: ${((count.old - at.old) / his).toFixed(1)} before, ${((count.now - at.now) / his).toFixed(2)} now`);
    }
    if (short) {
      expect(nearby.size, 'live group classes near the fighting player').toBeGreaterThanOrEqual(3);
      for (const who of nearby) expect(measured.get(who)?.flat, `${who} in a live fight`).toBeLessThan(BODY_REACH);
      expect(count.found - before.found, 'the reference actually hit nearby bodies').toBeGreaterThan(10);
      expect(wrongs - before.wrongs, wrong.join('\n')).toBe(0);
      expect(count.old - before.old, 'the reference asks distant bodies too').toBeGreaterThan(100);
      expect((count.now - before.now) * 5, 'mixed fight culls far bodies before reading their boxes').toBeLessThan(count.old - before.old);
      return;
    }
    same();
    expect(made, 'throws').toBeGreaterThan(3000);
    expect(count.found, 'bodies met').toBeGreaterThan(300);
    for (const c of new Set(L.spawns.enemies.map(classOfSpawn))) expect([...reachOf.keys()], 'every class was measured').toContain(c);
  };

  it(`${FIGHT_S} s of fighting with every class: his stars, theirs, and throws at whoever is near in whatever he is doing`, fight(false), T);

  it('no box reaches as far from `pos` as BODY_REACH', () => {
    for (const [who, r] of [...reachOf].sort((a, b) => b[1].flat - a[1].flat)) console.log(`STAR REACH ${who}: ${r.flat.toFixed(3)} m along x or z, farthest corner ${r.corner.toFixed(3)} m; poses: ${[...r.poses].sort().join(' ')}`);
    console.log(`STAR REACH box nowhere: ${[...nowhere].join(', ')}`);
    expect(reachOf.size).toBeGreaterThan(0);
    for (const [who, r] of reachOf) expect(r.flat, who).toBeLessThan(BODY_REACH);
  });

  it('far fewer figures are fully tested', () => {
    console.log(`STAR REACH ${made} throws, ${count.searches} searches, ${count.found} bodies met; of his ${count.his}: ${(count.old / count.his).toFixed(1)} figures before, ${(count.now / count.his).toFixed(2)} now, ${count.mostNow} at most`);
    expect(count.now).toBeLessThanOrEqual(count.old);
    expect(count.now * 5).toBeLessThan(count.old);
  });

  it('fast enemy crossing a star path (12–18 m/s): BODY_REACH + segmentBoxT hits the exact same step and t as oldWay', () => {
    const level = sim.physics.level;
    const before = wrongs;
    let fastHits = 0;
    for (const speed of [12, 15, 18]) {
      const localSim = new Sim({ ...level, spawns: { ...level.spawns, enemies: [] } });
      const y0 = Math.max(localSim.physics.terrainHeight(0, 0), localSim.physics.terrainHeight(0, 8)) + 4;
      const hitT = 8 / COMBAT.shurikenSpeed;
      const runner: Actor = {
        id: 99000 + speed,
        kind: 'ninja',
        faction: 'enemy',
        pos: { x: -speed * hitT, y: y0, z: 8 },
        vel: { x: speed, y: 0, z: 0 },
        yaw: Math.PI / 2,
        hp: () => 50,
        maxHp: () => 50,
        alive: () => true,
        awareness: () => 'alert',
        bounds: () => ({ min: { x: runner.pos.x - 0.4, y: runner.pos.y, z: runner.pos.z - 0.4 }, max: { x: runner.pos.x + 0.4, y: runner.pos.y + 1.8, z: runner.pos.z + 0.4 } }),
        receiveHit: () => { fastHits++; return { applied: true, damage: 10, killed: false, staggered: false }; },
        update: (c) => { runner.pos.x += speed * c.dt; },
        view: () => ({ id: runner.id, kind: 'ninja', faction: 'enemy', pos: { ...runner.pos }, vel: { x: speed, y: 0, z: 0 }, yaw: Math.PI / 2, hp: 50, maxHp: 50, anim: 'run', animTime: 0, grounded: true, scarf: [] }) as unknown as ReturnType<Actor['view']>,
      };
      localSim.add(runner);
      throwShuriken(localSim.context(emptyInput(), FIXED_DT), createShuriken, {
        pos: { x: 0, y: y0 + 1.0, z: 0 },
        vel: { x: 0, y: 0, z: COMBAT.shurikenSpeed },
        ownerId: 1,
        faction: 'player',
        damage: 10,
        life: 1.0,
        hitKind: 'shuriken',
      });
      for (let k = 0; k < 30; k++) localSim.step(emptyInput(), FIXED_DT);
    }
    expect(wrongs, wrong.join('\n')).toBe(before);
    expect(fastHits, 'fast crossing enemies hit by stars').toBe(3);
  });

  it('6 s in a mixed Journey fight: nearby bodies still hit at the same t, distant bodies are not fully tested', fight(true), T);
});

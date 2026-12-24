// THE WATCH's TWO ON THE GALLERY, played on the real tower (watchV2.ts, watchV2Fight.ts; the finished journey, seed 1): the ronin 2156 and the sorcerer 2157.
//  1. on the first climb he keeps the gallery until the player is up there; taken out of `standBy` he comes down; a star from below wakes him
//  2. once woken he follows the player down (over the fallen fifth flight too) and up again; nobody heals, the battle never starts over
//  3. while the player stays on the gallery the fight there is the one without `wandererLeaps`, step for step
//  4. PRINT ONLY: the broken stretch and the low pockets under the stair, 30 s a place: does he come, does anybody shoot, the longest wait
//  5. each lookout's archer, she alone alive, against a player pressed to her cover or hanging outside it, 10 s a place: she warns and hits him at both
//     covers, and warns him on both sides (not on lookout 4's). The other 14 places are only printed
//  5b. PRINT ONLY: those 14 with the lookout's red and the neighbouring lookouts' pairs alive too: who warns, and after how long
//  5c. PRINT ONLY: what stands between lookout 4's archer and a player hanging from its two sides
// THE PLAYER IS PINNED: put on his place before and after each step and healed. How he moves or grabs is not tested here.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type AnimState, type Battle, type Level, type Solid } from '../../core/contract';
import { boxCenter, distXZ, type Vec3 } from '../../core/math';
import { bodyBox, isOpenRail, PhysicsWorld } from '../../core/physics';
import { ARCHER_AI, ArcherActor } from '../../mechanics/archer/archer';
import { arena } from '../../mechanics/archer/testkit';
import { Battles } from '../../mechanics/enemies/battle';
import { standsBy } from '../../mechanics/shared/battle';
import { deliverHit } from '../../mechanics/shared/damage';
import { yawToward } from '../../mechanics/shared/targeting';
import { StubPlayer } from '../../mechanics/shared/testing/stubs';
import { MOVE } from '../../mechanics/shared/tuning';
import { SorcererActor } from '../../mechanics/sorcerer/sorcerer';
import { WANDERER } from '../../mechanics/wanderer/tuning';
import { WandererActor } from '../../mechanics/wanderer/wanderer';
import { buildJourney } from '../ascent';
import { WATCH_V2 as W, WATCH_V2_TAGS as T, watchV2BreakHolds, watchV2Flights, watchV2Walk } from './watchV2';
import { WATCH_V2_FIGHT as F } from './watchV2Fight';

const LONG = 1_800_000;
const GROUP = 245, RONIN = 2156, SORCERER = 2157;
const ARCHERS = [2144, 2145, 2146, 2147, 2148, 2149];
const REDS = [2150, 2151, 2152, 2153, 2154, 2155];
const TOP = [RONIN, SORCERER];
const ALL = Array.from({ length: 18 }, (_, i) => 2140 + i);
const DECK = W.gallery.y;
/** he has come down: under this he is off the gallery and most of the sixth flight */
const DOWN = 74.5;
/** on the gallery's floor, in the south, clear of the posts and the well */
const GALLERY: Vec3 = { x: W.x, y: DECK, z: W.z - 7.4 };
const AXIS: Vec3 = { x: W.x, y: DECK, z: W.z };
const RAD = Math.PI / 180;
const STEPS = (s: number): number => Math.round(s / FIXED_DT);
const show = (p: Vec3): string => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const secs = (t: number | null): string => (t === null ? 'never' : `${t.toFixed(2)} s`);

let L: Level, ph: PhysicsWorld;
beforeAll(() => {
  L = buildJourney(1);
  ph = new PhysicsWorld(L);
}, LONG);

/** `u` m out from the tower's axis, `v` m along the stair's way, on lookout `i`'s side (from 0: west, south, east, north, west, south) */
const side = (i: number, u: number, v: number, y: number): Vec3 => {
  const [ox, oz] = [[-1, 0], [0, -1], [1, 0], [0, 1]][i % 4];
  return { x: W.x + ox * u - oz * v, y, z: W.z + oz * u + ox * v };
};
/** `a` degrees from the north by the west (the way the stair climbs), `r` m from the axis */
const around = (a: number, r: number, y: number): Vec3 => ({ x: W.x - Math.sin(a * RAD) * r, y, z: W.z + Math.cos(a * RAD) * r });
/** where he stops on landing `i` (from 0): on its floor, beside the red's post, clear of the fourth's rubble */
const onLanding = (i: number): Vec3 => side(i, W.landings[i].r1 - 1.6, 0.6, W.landings[i].y);

/** The finished level with nobody but `ids` in it, and this battle alone. (Built so, and not the others killed: the runner starts a battle over when a
 *  member it counted is missing.) */
const only = (ids: readonly number[], edit: (b: Battle) => Battle = (b) => b): Level => ({
  ...L,
  battles: [edit(L.battles!.find((b) => b.groupId === GROUP)!)],
  spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((e) => ids.includes(e.id)) },
});

interface StageOptions { edit?: (b: Battle) => Battle; pose?: AnimState; eyes?: number }
/** The real classes and the real battle runner; `pose`: a plain player held in that pose (off the ground), else the real one.
 *  `eyes`: the archer his camera is on, where more than one lives */
function stage(ids: readonly number[], start: Vec3, o: StageOptions = {}) {
  const level = only(ids, o.edit);
  expect(level.spawns.enemies.map((e) => e.id).sort((a, b) => a - b), 'they are all in the level').toEqual([...ids].sort((a, b) => a - b));
  const w = arena(level.spawns.enemies, start, { level, player: o.pose ? 'stub' : 'real' });
  if (o.pose) {
    const p = w.player as StubPlayer, anim = o.pose, own = p.view.bind(p);
    p.view = () => ({ ...own(), anim, grounded: false });
  }
  const battles = new Battles(level);
  const ronin = w.enemies.find((e): e is WandererActor => e instanceof WandererActor) ?? null;
  const sorcerer = w.enemies.find((e): e is SorcererActor => e instanceof SorcererActor) ?? null;
  const archer = w.enemies.find((e): e is ArcherActor => e instanceof ArcherActor && (o.eyes === undefined || e.id === o.eyes)) ?? null;
  const looksAt = o.eyes === undefined ? ronin ?? sorcerer ?? archer! : archer!;
  const at: Vec3 = { ...start };
  let resets = 0;
  const pin = (): void => {
    Object.assign(w.player.pos, at);
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
  };
  /** one step with him at `to`, his camera behind him and on the ronin (without one: on the archer) */
  const step = (to: Vec3 = at): void => {
    Object.assign(at, to);
    w.player.heal?.(99);
    pin();
    const yaw = yawToward(at, looksAt.pos), f = { x: Math.sin(yaw), z: Math.cos(yaw) }, input = w.input();
    input.cameraYaw = yaw;
    input.cameraPos = { x: at.x - f.x * 4, y: at.y + 2.4, z: at.z - f.z * 4 };
    input.aimDir = { x: f.x, y: 0, z: f.z };
    input.fovY = Math.PI / 3;
    input.aspect = 16 / 9;
    w.sim.step(input, FIXED_DT);
    pin();
    resets += battles.step(w.ctx()).reset.length;
  };
  /** `s` seconds at `to`, or until `each` says so: the seconds it took, null if it never did */
  const stay = (to: Vec3, s: number, each: () => boolean | void = () => false): number | null => {
    const from = w.sim.time;
    for (let i = 0; i < STEPS(s); i++) {
      step(to);
      if (each() === true) return w.sim.time - from;
    }
    return null;
  };
  /** warnings of `id` begun at `since` or later (one of 0 s is a warning taken back) */
  const warnings = (id: number, since = 0) => w.events('enemyTelegraph', (p) => p.enemyId === id && (p.duration as number) > 0).filter((e) => e.time >= since - 1e-6);
  const waits = (id: number): boolean => standsBy(w.sim.physics, { id });
  return { w, ronin, sorcerer, archer, step, stay, warnings, waits, state: () => battles.reports()[0].state, resets: () => resets };
}
type Stage = ReturnType<typeof stage>;

/** What is read of his leaper (mechanics/wanderer/leap.ts; private to him, as its `plan` is to it): null until he has once been free to follow over the floors */
interface LeaperView { plan: unknown; inMotion(): boolean; airborne(): boolean }
const leaperOf = (r: WandererActor): LeaperView | null => (r as unknown as { leaper: LeaperView | null }).leaper;
/** He stands on the gallery until both have joined, and `more` s after that */
const wakeTop = (s: Stage, more = 0): void => {
  expect(s.stay(GALLERY, 10, () => s.state() === 'fighting' && !TOP.some(s.waits)), 'his feet on the gallery wake both').not.toBeNull();
  if (more) s.stay(GALLERY, more);
};
const wokenInCamp = (s: Stage): void => {
  s.w.enemies.find((e) => e.id === 2140)!.notice(s.w.ctx(), { ...s.w.player.pos }, 'group');
};

/** His way up, a leg at a time: walked at `pace` m/s, then `wait` s at its end. The last ends on the sixth flight, below what wakes the top */
interface Leg { name: string; way: Vec3[]; wait: number }
const CAMP: Vec3 = { x: 102, y: 0, z: 441.5 };
const onTerrain = (x: number, z: number): Vec3 => ({ x, y: ph.terrainHeight(x, z), z });
function climbLegs(): Leg[] {
  const flights = watchV2Flights(), walk = watchV2Walk(), [sill, floor] = watchV2BreakHolds(), Q = W.broken.walk;
  const up = (k: number): Vec3[] => flights[k].steps;
  const last = up(5).slice(0, up(5).length - 3);
  const broken: Vec3[] = [
    ...walk.line.map((p, i): Vec3 => ({ ...p, y: i ? Q.y0 + ((Q.y1 - Q.y0) * (i - 1)) / (walk.line.length - 2) : W.landings[3].y })),
    { ...sill.on, y: sill.top },
    { ...floor.on, y: floor.top },
  ];
  return [
    { name: 'the camp', way: [onTerrain(99, 432), onTerrain(CAMP.x, CAMP.z)], wait: 4 },
    // (round the tower by the east: the first flight begins in the north)
    { name: 'landing 1', way: [onTerrain(103, 455), onTerrain(114, 486), onTerrain(122, 500), onTerrain(122, 524), ...up(0), onLanding(0)], wait: 20 },
    { name: 'landing 2', way: [...up(1), onLanding(1)], wait: 20 },
    { name: 'landing 3', way: [...up(2), onLanding(2)], wait: 20 },
    { name: 'landing 4', way: [...up(3), onLanding(3)], wait: 20 },
    { name: 'landing 5', way: [...broken, onLanding(4)], wait: 20 },
    { name: 'the stair below landing 6', way: last, wait: 20 },
  ];
}
/** He goes up by `climbLegs`; `each` is asked after every step, and true ends it. The name of the leg it ended on */
function climb(s: Stage, each: (leg: string) => boolean | void, pace = 5): string | null {
  const legs = climbLegs();
  let from = legs[0].way[0];
  for (const { name, way, wait } of legs) {
    for (const to of way) {
      const n = Math.max(1, Math.ceil(distXZ(from, to) / (pace * FIXED_DT)));
      for (let i = 1; i <= n; i++) {
        const f = i / n, q = { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, z: from.z + (to.z - from.z) * f };
        s.step({ ...q, y: ph.groundHeight(q.x, q.z, q.y + MOVE.stepHeight).y });
        if (each(name) === true) return name;
      }
      from = to;
    }
    if (name === 'the camp') wokenInCamp(s);
    if (s.stay({ ...from, y: ph.groundHeight(from.x, from.z, from.y + MOVE.stepHeight).y }, wait, () => each(name)) !== null) return name;
  }
  return null;
}
const START = (): Vec3 => climbLegs()[0].way[0];

describe('row 1: the first climb, all eighteen alive', () => {
  it('he keeps the gallery while the player stops 20 s on each landing 1 to 5 and on the stair below the sixth', () => {
    const s = stage(ALL, START()), r = s.ronin!, post = { ...r.pos };
    let lowest = Infinity, far = 0, leaping = 0, joined = 0, fighting = false;
    const lows = new Map<string, number>();
    const ended = climb(s, (leg) => {
      lowest = Math.min(lowest, r.pos.y);
      lows.set(leg, Math.min(lows.get(leg) ?? Infinity, r.pos.y));
      far = Math.max(far, distXZ(r.pos, post));
      if (leaperOf(r) !== null) leaping++;
      fighting ||= s.state() === 'fighting';
      if (fighting && !s.waits(RONIN)) joined++;
    });
    console.log(`[watch-sweeps] 1. the first climb: his lowest y ${lowest.toFixed(3)}, farthest from his post ${far.toFixed(2)} m, steps not standing by ${joined}, resets ${s.resets()}; by leg: ${[...lows].map(([k, y]) => `${k} ${y.toFixed(2)}`).join(', ')}`);
    expect(ended).toBeNull();
    expect([s.w.player.alive(), s.state(), s.resets()], 'the fight went on all the while').toEqual([true, 'fighting', 0]);
    expect(lowest).toBeGreaterThanOrEqual(77.0);
    expect(far).toBeLessThan(1.0);
    expect(leaping, 'steps with a leaper').toBe(0);
    expect(joined, 'steps he did not stand by').toBe(0);
  }, LONG);

  it('CONTROL: without him in `standBy` the same climb brings him down', () => {
    const s = stage(ALL, START(), { edit: (b) => ({ ...b, standBy: b.standBy!.filter((q) => q.id !== RONIN) }) }), r = s.ronin!;
    let lowest = Infinity;
    const leg = climb(s, () => (lowest = Math.min(lowest, r.pos.y)) < DOWN);
    console.log(`[watch-sweeps] 1. control: his lowest y ${lowest.toFixed(2)}, ${leg ? `under ${DOWN} at ${s.w.sim.time.toFixed(1)} s, the player on the leg to ${leg}` : 'he never came down'}`);
    expect(lowest).toBeLessThan(DOWN);
  }, LONG);

  it('a star from below wakes him, and he comes down', () => {
    const s = stage(ALL, START()), r = s.ronin!, bay = onLanding(2);
    s.stay({ ...CAMP, y: ph.terrainHeight(CAMP.x, CAMP.z) }, 0.5);
    wokenInCamp(s);
    s.stay(bay, 3);
    expect([s.state(), s.waits(RONIN), r.pos.y >= 77], 'before it he stands by').toEqual(['fighting', true, true]);
    // (by the one way every weapon hits: whoever stands by turns the blow and is woken by it, so it costs him nothing. His own receiveHit would not wake him)
    const hp = r.hp(), ctx = s.w.ctx();
    const res = deliverHit(ctx, r, { attackerId: s.w.player.id, kind: 'shuriken', damage: 1, heavy: false, knockback: { x: 0, y: 1, z: 0 }, pos: boxCenter(r.bounds()) });
    expect([res.deflected, r.hp()], 'turned').toEqual([true, hp]);
    let lowest = Infinity;
    const after = s.stay(bay, 40, () => (lowest = Math.min(lowest, r.pos.y)) < DOWN);
    console.log(`[watch-sweeps] 1. a star from landing 3: under ${DOWN} after ${secs(after)}, his lowest y ${lowest.toFixed(2)}`);
    expect(s.waits(RONIN)).toBe(false);
    expect(lowest).toBeLessThan(DOWN);
  }, LONG);
});

describe('row 2: the two on the gallery alive', () => {
  it('he follows the player down to landing 5, over the fallen flight to landing 1, and up again', () => {
    const s = stage(TOP, GALLERY), r = s.ronin!, m = s.sorcerer!;
    wakeTop(s, 2);
    // (both wounded, so that a healing would show)
    const two = [r, m].map((a) => (a as unknown as { health: { hp: number } }).health);
    for (const h of two) h.hp -= 1;
    const hp = two.map((h) => h.hp);
    let healed = 0, notFighting = 0, over = false;
    const watch = (): void => {
      two.forEach((h, i) => {
        if (h.hp > hp[i]) healed++;
        hp[i] = h.hp;
      });
      if (s.state() !== 'fighting') notFighting++;
      if (leaperOf(r)?.airborne()) over = true;
    };
    /** the player is at `to` from now on: when the ronin is on his way, and when he first warns on the player's floor within his sword's longest reach */
    const chase = (to: Vec3, limit: number) => {
      const from = s.w.sim.time, was = { ...r.pos };
      let away: number | null = null, told: number | null = null, seen = s.warnings(RONIN).length;
      s.stay(to, limit, () => {
        watch();
        const l = leaperOf(r), t = s.w.sim.time - from, n = s.warnings(RONIN).length;
        if (away === null && l && (l.plan !== null || l.inMotion()) && (distXZ(r.pos, was) > 1 || Math.abs(r.pos.y - was.y) > 0.5)) away = t;
        if (n > seen && Math.abs(r.pos.y - to.y) <= 1.5 && distXZ(r.pos, to) <= WANDERER.draw.maxRange) told = t;
        seen = n;
        return told !== null;
      });
      return { away: away as number | null, told: told as number | null };
    };

    const five = chase(onLanding(4), 25);
    console.log(`[watch-sweeps] 2. to landing 5: under way after ${secs(five.away)}, a warning beside him after ${secs(five.told)}; he is at ${show(r.pos)}`);
    over = false;
    const one = chase(onLanding(0), 45), leapt = over;
    console.log(`[watch-sweeps] 2. to landing 1: under way after ${secs(one.away)}, leapt ${leapt}, a warning beside him after ${secs(one.told)}; he is at ${show(r.pos)}`);

    const from = s.w.sim.time;
    over = false;
    let up: number | null = null, alert: number | null = null, cast: number | null = null;
    s.stay(GALLERY, 45, () => {
      watch();
      const t = s.w.sim.time - from;
      if (up === null && r.pos.y >= 77.3 && r.view().grounded && distXZ(r.pos, AXIS) <= W.gallery.r) up = t;
      if (alert === null && m.awareness() === 'alert' && !s.waits(SORCERER)) alert = t;
      if (cast === null && s.warnings(SORCERER, from).length) cast = t;
      return up !== null && cast !== null;
    });
    console.log(`[watch-sweeps] 2. back on the gallery: the ronin up after ${secs(up)} (leapt ${over}), the sorcerer alert after ${secs(alert)}, his first warning after ${secs(cast)}; healed ${healed}, resets ${s.resets()}`);

    expect(five.away ?? Infinity, 'under way to landing 5').toBeLessThanOrEqual(4);
    expect(five.told ?? Infinity, 'a warning on landing 5').toBeLessThanOrEqual(25);
    expect(leapt, 'over the fallen flight').toBe(true);
    expect(one.told ?? Infinity, 'a warning on landing 1').toBeLessThanOrEqual(45);
    expect(up ?? Infinity, 'up on the gallery again').toBeLessThanOrEqual(45);
    // ("at once": he knows of him within a second; his charge may have to wait for the pause after the last)
    expect(alert ?? Infinity, 'the sorcerer knows of him').toBeLessThanOrEqual(1);
    expect(cast ?? Infinity, "the sorcerer's first warning").toBeLessThanOrEqual(10);
    expect([healed, s.resets(), notFighting, s.w.player.alive()], 'healed, resets, steps not fought, the player lives').toEqual([0, 0, 0, true]);
  }, LONG);
});

describe('row 3: the player stays on the gallery', () => {
  it('both know of him and attack for 30 s, step for step as without `wandererLeaps`', () => {
    const fight = (leaps: boolean) => {
      const s = stage(TOP, GALLERY, { edit: (b) => (leaps ? b : { ...b, wandererLeaps: undefined }) }), r = s.ronin!, m = s.sorcerer!, trace: string[] = [];
      expect(!!s.w.sim.level.battles![0].wandererLeaps).toBe(leaps);
      wakeTop(s);
      const from = s.w.sim.time;
      let unaware = 0, lowest = Infinity, leapt = 0;
      s.stay(GALLERY, 30, () => {
        if (s.w.sim.time - from > 2 && [r, m].some((a) => a.awareness() !== 'alert')) unaware++;
        lowest = Math.min(lowest, r.pos.y);
        if (leaperOf(r)?.inMotion()) leapt++;
        trace.push([r, m].map((a) => `${a.view().anim} ${a.hp()} ${show(a.pos)}`).join(' | '));
      });
      return { trace, unaware, lowest, leapt, told: TOP.map((id) => s.warnings(id, from).length), resets: s.resets(), alive: s.w.player.alive() };
    };
    const now = fight(true), before = fight(false), differs = now.trace.findIndex((q, i) => q !== before.trace[i]);
    console.log(`[watch-sweeps] 3. 30 s on the gallery: warnings ronin ${now.told[0]}, sorcerer ${now.told[1]} (without leaps ${before.told.join(', ')}); his lowest y ${now.lowest.toFixed(2)}; first step that differs: ${differs < 0 ? 'none' : `${differs}: ${now.trace[differs]} / ${before.trace[differs]}`}`);
    expect([now.unaware, now.leapt, now.resets, now.alive], 'steps not alert, steps in a leap, resets, the player lives').toEqual([0, 0, 0, true]);
    for (const n of now.told) expect(n, 'warnings of each').toBeGreaterThan(0);
    expect(now.lowest).toBeGreaterThanOrEqual(76.0);
    expect(differs).toBe(-1);
  }, LONG);
});

interface Spot { name: string; pos: Vec3 }
/** Can he stand there: a floor under his middle, and room for all of him over a step's height */
const standable = (q: Vec3): boolean =>
  Math.abs(ph.groundHeight(q.x, q.z, q.y + 0.1).y - q.y) <= 0.1
  && ph.isFree(bodyBox({ pos: { x: q.x, y: q.y + MOVE.stepHeight + 0.02, z: q.z }, radius: BODY_SIZE.player.radius, height: BODY_SIZE.player.height - MOVE.stepHeight - 0.05 }));
/** m his middle can move from there on his feet, a step up or down at a time: across (out from the tower) x along, each at most 6 */
const size = (q: Vec3): string => {
  const d = Math.max(1e-3, distXZ(q, AXIS)), out = { x: (q.x - W.x) / d, z: (q.z - W.z) / d };
  const go = (dx: number, dz: number): number => {
    let m = 0, y = q.y;
    while (m < 3) {
      const x = q.x + dx * (m + 0.05), z = q.z + dz * (m + 0.05), g = ph.groundHeight(x, z, y + MOVE.stepHeight).y;
      if (Math.abs(g - y) > MOVE.stepHeight || !standable({ x, y: g, z })) break;
      m += 0.05;
      y = g;
    }
    return m;
  };
  return `${(go(out.x, out.z) + go(-out.x, -out.z)).toFixed(2)} x ${(go(-out.z, out.x) + go(out.z, -out.x)).toFixed(2)} m`;
};

describe('row 4 (PRINT ONLY): 30 s on each place of the broken stretch and in the low pockets, the two of the gallery alive', () => {
  const FOR = 30;
  const hunt = (what: string, spots: readonly Spot[]): void => {
    const lines: string[] = [];
    for (const { name, pos } of spots) {
      if (!standable(pos)) {
        lines.push(`${name} ${show(pos)}: he cannot stand there`);
        continue;
      }
      const s = stage(TOP, GALLERY), r = s.ronin!;
      wakeTop(s, 1);
      const from = s.w.sim.time;
      let nearest = Infinity, reached: number | null = null;
      s.stay(pos, FOR, () => {
        if (Math.abs(r.pos.y - pos.y) > 1.5) return;
        nearest = Math.min(nearest, distXZ(r.pos, pos));
        if (reached === null && nearest <= WANDERER.cut.start) reached = s.w.sim.time - from;
      });
      const told = TOP.map((id) => s.warnings(id, from));
      const times = [from, ...told.flat().map((e) => e.time).sort((a, b) => a - b), s.w.sim.time];
      const wait = Math.max(...times.slice(1).map((t, i) => t - times[i]));
      const kinds = (l: (typeof told)[number]): string => (l.length ? `${l.length} (${[...new Set(l.map((e) => String(e.p.kind)))].join(', ')})` : '0');
      const thrown = s.w.events('throw', (p) => TOP.includes(p.ownerId as number)).filter((e) => e.time >= from).length;
      const hits = s.w.events('hit', (p) => p.targetId === s.w.player.id).filter((e) => e.time >= from).length;
      lines.push(`${name} ${show(pos)}, room ${size(pos)}: ronin ${reached === null ? `never in reach (nearest on that floor ${nearest === Infinity ? '-' : `${nearest.toFixed(1)} m`}), ends at ${show(r.pos)}` : `in reach after ${secs(reached)}`}; `
        + `warnings ronin ${kinds(told[0])}, sorcerer ${kinds(told[1])}; thrown ${thrown}, hits ${hits}; LONGEST WAIT ${wait.toFixed(1)} s${s.w.player.alive() ? '' : '; HE DIED'}${s.resets() ? `; ${s.resets()} RESETS` : ''}`);
    }
    console.log(`[watch-sweeps] 4. ${what}, ${FOR} s each:\n  ${lines.join('\n  ') || 'NO PLACE FOUND'}`);
  };
  /** each of the walk's round steps, at `r` m from the axis. (The steps overlap: his floor is the highest one under his middle, mostly the next) */
  const walkSpots = (what: string, r: number): Spot[] => {
    const Q = W.broken.walk;
    return watchV2Walk().steps.map((p, j) => {
      const q = around(Q.a0 + ((Q.a1 - Q.a0) * j) / (Q.n - 1), r, p.y);
      return { name: `walk step ${j + 1} ${what}`, pos: { ...q, y: ph.groundHeight(q.x, q.z, p.y + MOVE.stepHeight).y } };
    });
  };

  it('the walk, on his line along the shaft', () => hunt('the walk, on his line', walkSpots('line', W.broken.walk.line)), LONG);
  it('the walk, at its outer edge', () => hunt('the walk, at the edge', walkSpots('edge', W.broken.walk.r + W.broken.walk.disc - 0.05)), LONG);

  it('the sill, its middle and its four edges', () => {
    const { min, max } = L.solids.find((q) => q.tag === T.breakSill)!.box, x = (min.x + max.x) / 2, z = (min.z + max.z) / 2, y = max.y, e = 0.1;
    hunt('the sill', [
      { name: 'sill middle', pos: { x, y, z } },
      { name: 'sill -x', pos: { x: min.x + e, y, z } },
      { name: 'sill +x', pos: { x: max.x - e, y, z } },
      { name: 'sill -z', pos: { x, y, z: min.z + e } },
      { name: 'sill +z', pos: { x, y, z: max.z - e } },
    ]);
  }, LONG);

  it('the low pockets: the shaft\'s ledges at y 54.98, 63.98 and 72.98, under the flight over each', () => {
    const { radius, height } = BODY_SIZE.player;
    // (flights 2, 4 and 6 climb over a ledge; the first is closed to the ground, the third and the fallen fifth have none under them)
    const spots = [1, 3, 5].flatMap((k, i): Spot[] => {
      const y = W.drums[i].top, r = W.drums[i + 1].r + radius + 0.02, all: Vec3[] = [];
      for (let a = k * 90; a <= (k + 1) * 90; a += 2) {
        const q = around(a, r, y), over = bodyBox({ pos: { x: q.x, y: y + height, z: q.z }, radius, height: 5 });
        if (standable(q) && ph.querySolids(over).some((o) => o.tag === T.stair)) all.push(q);
      }
      if (!all.length) return [];
      const picks = [...new Set([0, Math.floor((all.length - 1) / 2), all.length - 1])];
      return picks.map((n) => ({ name: `pocket under flight ${k + 1}, ${['low end', 'middle', 'high end'][n === 0 ? 0 : n === all.length - 1 ? 2 : 1]}`, pos: all[n] }));
    });
    for (const i of [0, 1, 2]) if (!spots.some((q) => q.pos.y === W.drums[i].top)) console.log(`[watch-sweeps] 4. no standable pocket at y ${W.drums[i].top}`);
    hunt('the low pockets', spots);
  }, LONG);
});

/** A place before lookout `i` (from 0). `at`: on his feet at a cover, or hanging before its front or from one of its sides */
interface BaySpot extends Spot { i: number; at: 'cover' | 'front' | 'side'; pose?: AnimState }
const baySpots = (): BaySpot[] => {
  const { bay: B } = W, { radius, height } = BODY_SIZE.player, gap = radius + 0.01, off = radius + 0.03, hang = 0.1 + height;
  return W.landings.flatMap(({ y, r1 }, i): BaySpot[] => {
    const lip = r1 + B.deep, inner = W.landing.half - B.wall;
    return [
      { i, at: 'cover', name: 'at the front cover', pos: side(i, lip - B.wall - gap, 1.2, y) },
      { i, at: 'cover', name: 'at the side cover', pos: side(i, r1 + 0.5, -(inner - gap), y) },
      // (the cover stands flush with the floor's edge: his hands are on its top. The last one is as low as if he held the floor itself)
      { i, at: 'front', name: 'hangs from the front cover', pos: side(i, lip + off, 0, y + B.cover - hang), pose: 'ledgeHang' },
      { i, at: 'side', name: 'hangs from the lower side', pos: side(i, r1 + 1, -(W.landing.half + off), y + B.cover - hang), pose: 'ledgeHang' },
      { i, at: 'side', name: 'hangs from the upper side', pos: side(i, r1 + 1, W.landing.half + off, y + B.cover - hang), pose: 'ledgeHang' },
      { i, at: 'front', name: 'hangs under the front floor edge', pos: side(i, lip + off, 0, y - hang), pose: 'ledgeHang' },
    ];
  });
};
/** lookout 4: alone, its archer does not warn him on its sides (5c asks why) */
const FOURTH = 3;
/** The places where a lookout's archer alone has to answer him; the other 14 are 5b's */
const alone = (q: BaySpot): boolean => q.at === 'cover' || (q.at === 'side' && q.i !== FOURTH);
const label = ({ i, name, pos, pose }: BaySpot): string => {
  const free = pose ? ph.isFree(bodyBox({ pos, radius: BODY_SIZE.player.radius, height: BODY_SIZE.player.height })) : standable(pos);
  return `lookout ${i + 1}, ${name} ${show(pos)}${free ? '' : ' (NO ROOM FOR HIS BODY THERE)'}`;
};
/** s a place, in 5 and 5b */
const BAY_FOR = 10;
/** He is at `q`, `ids` alive, and the lookout's archer is told of him: `from` is that moment */
const atBay = (q: BaySpot, ids: readonly number[]) => {
  const s = stage(ids, q.pos, { pose: q.pose, eyes: ARCHERS[q.i] }), a = s.archer!;
  s.step(q.pos);
  a.notice(s.w.ctx(), { ...q.pos }, 'group');
  const from = s.w.sim.time;
  s.stay(q.pos, BAY_FOR);
  return { s, a, from, hits: s.w.events('hit', (p) => p.targetId === s.w.player.id).length };
};

describe('row 5: 10 s before each lookout\'s archer, she alone alive', () => {
  /** s until her first warning: at a cover; and hanging from a side, where she first tries for 2 s to get away from him (`ARCHER_AI.battleAtBay`) */
  const WITHIN = { cover: 4, side: 6 };
  it('she warns and hits him at her covers, and warns him on her sides (the other 14 places: PRINT ONLY)', () => {
    const lines: string[] = [], wrong: string[] = [], asked = { cover: 0, side: 0 };
    for (const q of baySpots()) {
      const { s, a, from, hits } = atBay(q, [ARCHERS[q.i]]);
      const told = s.warnings(a.id, from), first = told.length ? told[0].time - from : null;
      const line = `${label(q)}: ${first !== null ? `WARNED, first after ${secs(first)} (${told.map((e) => String(e.p.kind)).join(', ')})` : 'NO WARNING'}; arrows ${s.w.releases(a.id).length}, hits ${hits}; battle ${s.state()}, she is ${a.awareness()} at ${show(a.pos)}`;
      lines.push(line);
      if (!alone(q) || q.at === 'front') continue;
      asked[q.at]++;
      if (first === null || first > WITHIN[q.at] + 1e-6 || (q.at === 'cover' && hits === 0)) wrong.push(line);
    }
    console.log(`[watch-sweeps] 5. ${BAY_FOR} s each:\n  ${lines.join('\n  ')}`);
    expect(ARCHERS).toEqual([...F.bays.archers]);
    expect(asked, 'places asked for').toEqual({ cover: 12, side: 10 });
    expect(wrong, `no warning within ${WITHIN.cover} s at a cover or ${WITHIN.side} s on a side, or no hit at a cover`).toEqual([]);
  }, LONG);
});

describe('row 5b (PRINT ONLY): the 14 other places, the lookout\'s pair and the neighbouring lookouts\' pairs alive', () => {
  it('who warns, and after how long', () => {
    const lines: string[] = [], spots = baySpots().filter((q) => !alone(q));
    for (const q of spots) {
      const bays = [q.i - 1, q.i, q.i + 1].filter((k) => k >= 0 && k < ARCHERS.length);
      const { s, from, hits } = atBay(q, bays.flatMap((k) => [ARCHERS[k], REDS[k]]));
      const who = bays.flatMap((k) => ([['archer', ARCHERS[k]], ['red', REDS[k]]] as const).map(([what, id]) => {
        const told = s.warnings(id, from), first = told.length ? told[0].time - from : null, name = `${k === q.i ? 'HIS LOOKOUT\'S' : `lookout ${k + 1}'s`} ${what} ${id}`;
        // (a red stands by until the player's feet are on his landing or its stair, or he or his archer is struck: a hanging player wakes none)
        return { first, text: `${name} ${first === null ? 'never' : `after ${secs(first)}, ${told.length} in all (${[...new Set(told.map((e) => String(e.p.kind)))].join(', ')})`}${s.waits(id) ? ' [still stands by]' : ''}` };
      }));
      const firsts = who.flatMap(({ first }) => (first === null ? [] : [first]));
      lines.push(`${label(q)}: ${firsts.length ? `FIRST WARNING after ${secs(Math.min(...firsts))}` : 'NOBODY WARNS'}; hits ${hits}, battle ${s.state()}${s.resets() ? `, ${s.resets()} RESETS` : ''}\n    ${who.map(({ text }) => text).join('\n    ')}`);
    }
    console.log(`[watch-sweeps] 5b. ${BAY_FOR} s each:\n  ${lines.join('\n  ')}`);
    expect(spots.length).toBe(14);
    expect(REDS).toEqual([...F.bays.reds]);
  }, LONG);
});

describe('row 5c (PRINT ONLY): what bars lookout 4\'s archer from a player hanging from its sides', () => {
  it('from the corners of her box, from her post and from every place she looks for a line', () => {
    const her = L.spawns.enemies.find((e) => e.id === ARCHERS[FOURTH])!, { min, max } = her.guardBox!, floor = her.pos.y;
    const { radius: R, height: H } = BODY_SIZE.ninja, pad = R + 0.05;
    /** every solid on the line, the nearest first; what she shoots through (`isOpenRail`) is left out, as in her own check */
    const onLine = (from: Vec3, to: Vec3): { what: string; at: Vec3 }[] => {
      const passed = new Set<Solid>(), out: { what: string; at: Vec3 }[] = [];
      for (;;) {
        const hit = ph.raycast(from, to, (q) => isOpenRail(q) || passed.has(q));
        if (!hit) return out;
        out.push({ what: hit.solid ? `${hit.solid.tag ?? hit.solid.material} ${hit.solid.id}` : 'the ground', at: hit.point });
        if (!hit.solid) return out;
        passed.add(hit.solid);
      }
    };
    const told = (from: Vec3, to: Vec3): string => onLine(from, to).map((q) => `${q.what} at ${show(q.at)}`).join(', then ') || 'CLEAR';
    /** her bow as she stands at `p` and faces `to` (ArcherActor.bowAt) */
    const bowAt = (p: Vec3, to: Vec3): Vec3 => {
      const yaw = yawToward(p, to);
      return { x: p.x + Math.sin(yaw) * ARCHER_AI.bowForward, y: p.y + ARCHER_AI.bowHeight, z: p.z + Math.cos(yaw) * ARCHER_AI.bowForward };
    };
    const body = (p: Vec3) => ({ min: { x: p.x - R, y: p.y + 0.05, z: p.z - R }, max: { x: p.x + R, y: p.y + H, z: p.z + R } });
    const room = (p: Vec3): boolean => Math.abs(ph.groundHeight(p.x, p.z, floor + 0.6).y - p.y) <= 0.35 && ph.isFree(body(p));
    const count = (m: Map<string, number>, what: string): void => void m.set(what, (m.get(what) ?? 0) + 1);
    const tally = (m: Map<string, number>): string => [...m].sort((a, b) => b[1] - a[1]).map(([what, n]) => `${what} x${n}`).join(', ') || '-';
    const corners = (inset: number): Vec3[] => [min.x + inset, max.x - inset].flatMap((x) => [min.z + inset, max.z - inset].map((z): Vec3 => ({ x, y: floor, z })));
    const spots = baySpots().filter((q) => q.i === FOURTH && q.at === 'side');
    for (const q of spots) {
      const feet = q.pos, chest: Vec3 = { ...feet, y: feet.y + BODY_SIZE.player.height * 0.6 }, lines: string[] = [];
      const both = (name: string, from: Vec3): void => void lines.push(`${name}, from ${show(from)}`, `  to his chest: ${told(from, chest)}`, `  to his feet: ${told(from, feet)}`);
      // (the box's own corners at her bow's height: its lower ones lie under the floor)
      for (const c of corners(0)) both(`corner ${show(c)}`, { ...c, y: floor + ARCHER_AI.bowHeight });
      for (const c of corners(pad)) both(`her bow, she in the corner at ${show(c)}${room(c) ? '' : ' (NO ROOM FOR HER THERE)'}`, bowAt(c, feet));
      both(`her bow, she at her post ${show(her.pos)}`, bowAt(her.pos, feet));
      const { a } = atBay(q, [her.id]);
      both(`her bow where she is ${BAY_FOR} s after she was told of him, ${show(a.pos)}`, bowAt(a.pos, feet));
      // the places she tries herself (ArcherActor.boxLineSpot): what is the first thing in her way from each, and what takes a place from her altogether
      // (the rubble may do that without ever lying on a line)
      let places = 0;
      const first = new Map<string, number>(), taken = new Map<string, number>(), clear: Vec3[] = [];
      for (let x = min.x + pad; x <= max.x - pad + 1e-6; x += 0.4) for (let z = min.z + pad; z <= max.z - pad + 1e-6; z += 0.4) {
        const g = ph.groundHeight(x, z, floor + 0.6), p: Vec3 = { x, y: g.y, z };
        if (Math.abs(g.y - floor) > 0.35) {
          count(taken, `${g.solid?.tag ?? 'the ground'} (as her floor, ${(g.y - floor).toFixed(2)} m off)`);
          continue;
        }
        if (!room(p)) {
          for (const what of new Set(ph.querySolids(body(p)).map((o) => o.tag ?? o.material))) count(taken, what);
          continue;
        }
        places++;
        const [hit] = onLine(bowAt(p, feet), chest);
        if (hit) count(first, hit.what);
        else clear.push(p);
      }
      lines.push(`of the ${places} places she tries, ${clear.length} have a clear line to his chest${clear.length ? `: ${clear.map(show).join(' ')}` : ''}; first in the way from the others: ${tally(first)}`, `places taken from her by: ${tally(taken)}`);
      console.log(`[watch-sweeps] 5c. ${label(q)}, his chest ${show(chest)}; her box x ${min.x} to ${max.x}, z ${min.z} to ${max.z}:\n  ${lines.join('\n  ')}`);
    }
    expect(spots.length).toBe(2);
  }, LONG);
});

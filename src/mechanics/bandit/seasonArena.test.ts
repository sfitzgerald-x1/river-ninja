// THE BANDITS AND THE LIEUTENANT KEEP TO THE OPEN ACT'S ARENA (shared/battle.ts `inArena`): the act's ground and the strip round it. Two acts side by side,
// so that the battle's own edge lies 20 m farther out on that side: whatever stops them at the line is the arena. The stub player, put on his place before
// every step and whole; no runner: the act is opened and who has arrived is told by hand.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type CharacterView, type EnemySpawn, type Level } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { arena, flatLevel } from '../archer/testkit';
import { setActiveActGround, setArrivedInAct, type GardenBattleV2 } from '../shared/battle';
import { yawToward } from '../shared/targeting';
import type { BanditActor } from './bandit';

/** A short fingerprint for the log (FNV-1a, 32 bits); the rows compare the fights themselves. */
const fnv = (s: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
};

/** `on` false: every place is in the arena, for everybody (the classes as they were). */
const guard = vi.hoisted(() => ({ on: true }));
vi.mock('../shared/battle', async (importOriginal) => {
  const real = await importOriginal<typeof import('../shared/battle')>();
  return {
    ...real,
    inArena: (...a: Parameters<typeof real.inArena>) => !guard.on || real.inArena(...a),
    nearestInArena: (...a: Parameters<typeof real.nearestInArena>) => (guard.on ? real.nearestInArena(...a) : null),
  };
});
afterEach(() => {
  guard.on = true;
});

const G = 83, STRIP = 4;
const ACT1 = [box3(0, -2, -10, 20, 10, 10)], ACT2 = [box3(20, -2, -10, 40, 10, 10)];
/** The line on act 2's side. */
const LINE = 20 + STRIP;
const P = (x: number, z = 0): Vec3 => ({ x, y: 0, z });
/** The arena by its numbers, whatever `guard` says. */
const within = (q: { x: number; z: number }) => q.x >= -STRIP - 1e-6 && q.x <= LINE + 1e-6 && Math.abs(q.z) <= 10 + STRIP + 1e-6;

interface WayLike { at: Vec3; path: (Vec3 & { tight: boolean; rest: number })[]; i: number; gen: number; best: number; stuck: number; round: boolean }
interface Inner {
  steer: { seek(phys: unknown, body: unknown, goal: Vec3, ...rest: unknown[]): unknown };
  alongWay(ctx: unknown, w: WayLike, speed: number, drop: number, deck: boolean): string;
  aside: { held: number };
  action: string;
  wish: { x: number; z: number };
}
type Cls = 'bandit' | 'lieutenant';
type Man = readonly [cls: Cls, x: number, z: number];
const FOUR: readonly Man[] = [['bandit', 22, 5], ['bandit', 22, -2], ['bandit', 18, 7], ['bandit', 17, 1]];

/** `acts` false: the same battle without acts. `battle` false: none at all. */
function build(men: readonly Man[], he: Vec3, o: { arrived?: boolean; acts?: boolean; battle?: boolean; yaw?: number; ids?: number } = {}) {
  const ids = men.map((_, k) => (o.ids ?? 8301) + k); // (a man's id is the seed of his choices)
  const spec: GardenBattleV2 = { groupId: G, gap: 0.4, strip: STRIP, ground: [...ACT1, ...ACT2], pressing: { max: 2, within: 6 } };
  if (o.acts !== false) spec.acts = [{ keeper: ids[0], ground: ACT1 }, { keeper: 8399, ground: ACT2 }];
  const base = flatLevel();
  const level: Level = o.battle === false ? base : { ...base, battles: [spec as NonNullable<Level['battles']>[number]] };
  const spawns = men.map(([cls, x, z], k): EnemySpawn => ({ id: ids[k], kind: 'ninja', class: cls, pos: P(x, z), yaw: o.yaw ?? yawToward(P(x, z), he), groupId: G }));
  const w = arena(spawns, he, { level, player: 'stub' });
  if (o.battle !== false) {
    if (o.acts !== false) setActiveActGround(w.sim.physics, G, ACT1);
    if (o.arrived !== false) setArrivedInAct(w.sim.physics, G, new Set(ids));
  }
  const all = w.enemies as unknown as BanditActor[];
  /** Every point their legs were sent to. */
  const goals: Vec3[] = [];
  for (const e of all) {
    const steer = (e as unknown as Inner).steer, seek = steer.seek.bind(steer);
    steer.seek = (phys, body, goal, ...rest) => {
      goals.push({ ...goal });
      return seek(phys, body, goal, ...rest);
    };
  }
  const health = (w.player as unknown as { health: { hp: number; max: number; invuln: number } }).health;
  const p = w.player, view = p.view.bind(p);
  const f = {
    w, all, goals, he: { ...he }, rage: false,
    /** Where each stood at his warning. */
    warned: () => w.events('enemyTelegraph').map((e) => e.p.pos as Vec3),
    hits: () => w.events('hit', (q) => q.targetId === p.id && ids.includes(q.attackerId as number)).length,
    step(): void {
      health.hp = health.max;
      health.invuln = 0;
      for (const e of all) e.health.hp = e.health.max;
      Object.assign(p.pos, f.he);
      Object.assign(p.vel, P(0));
      w.step();
    },
    /** `each` may end it by returning true. */
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let k = Math.round(secs / FIXED_DT); k > 0; k--) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
  };
  p.view = (): CharacterView => (f.rage ? { ...view(), berserk: true } : view());
  f.step(); // (everybody is placed)
  return f;
}

/** ALWAYS ON THE STRIP'S OUTER EDGE: 4 s on act 2's side, then round the corner in 2 s, 4 s on the north side, and back. Whoever stands beside him then
 *  has him on his other side, and gives ground outwards. */
const OUT = 0.2, LEG = 4.8;
function onEdge(t: number): Vec3 {
  const u = t % 12, s = (u < 4 ? 0 : u < 6 ? (u - 4) / 2 : u < 10 ? 1 : 1 - (u - 10) / 2) * 2 * LEG;
  const x = LINE - OUT, z = 10 + STRIP - OUT;
  return s <= LEG ? P(x, z - LEG + s) : P(x - (s - LEG), z);
}

/** 30 s of it. `rageFrom`: from then on he stands 4 m inside in his Berserk, and who fights him backs off toward the line. */
function play(men: readonly Man[], arrived: boolean, rageFrom = Infinity, ids = 8301) {
  const f = build(men, onEdge(0), { arrived, ids });
  f.w.alertAll();
  let outside = 0, t = 0, warnings = 0, last = 0, unwarned = 0, pressed = 0, unpressed = 0;
  const off = f.all.map(() => 0); // (the farthest each has been from him since the last pressure)
  f.run(30, () => {
    for (const e of f.all) if (!within(e.pos)) outside += FIXED_DT;
    t += FIXED_DT;
    if (f.warned().length > warnings) {
      warnings = f.warned().length;
      last = t;
    }
    unwarned = Math.max(unwarned, t - last);
    // PRESSURE, as the game's rule counts it: a warning open, a blow under way, or one of them 8 m nearer (flat and open here: his way is the straight line)
    let now = false;
    f.all.forEach((e, k) => {
      const d = Math.hypot(e.pos.x - f.he.x, e.pos.z - f.he.z), { action } = e as unknown as Inner;
      off[k] = Math.max(off[k], d);
      if (action === 'windup' || action === 'active' || off[k] - d >= 8) now = true;
    });
    if (now) {
      pressed = t;
      off.fill(0);
    }
    unpressed = Math.max(unpressed, t - pressed);
    f.rage = t >= rageFrom;
    f.he = f.rage ? P(LINE - 4, 14 - OUT - LEG) : onEdge(t);
  });
  const out = {
    warnings: f.warned().length,
    warnedOutside: f.warned().filter((q) => !within(q)).length,
    goalsOutside: f.goals.filter((q) => !within(q)).length,
    outside,
    hits: f.hits(),
    /** s, the longest from one warning to the next, and the longest without pressure */
    unwarned,
    unpressed,
  };
  console.log(`[bandit arena] ${men.length} × ${men[0][0]}, 30 s on the edge, ${arrived ? 'arrived' : 'control'}, ids from ${ids}: ${JSON.stringify(out)}`);
  return out;
}
const played = new Map<string, ReturnType<typeof play>>();
/** (rows a and b look at the same fights) */
function four(arrived: boolean, ids = 8301) {
  const key = `${arrived} ${ids}`;
  if (!played.has(key)) played.set(key, play(FOUR, arrived, Infinity, ids));
  return played.get(key)!;
}
const STARTS = [8301, 8311, 8321, 8331, 8341, 8351];

describe('the player on the outer edge of the strip', () => {
  it('a. four bandits, 30 s: no place chosen beyond it, no warning from beyond it, nobody out there', () => {
    // RED IF: closedTo asks closedGround alone (they back over the line), cutToArena is left out of moveTo (places beyond it)
    const o = four(true);
    expect(o).toMatchObject({ goalsOutside: 0, warnedOutside: 0, outside: 0 });
  }, 60_000);
  it('a. the control, not named as arrived: the same play has some of it', () => {
    // RED IF: the play never leads anybody over the line, and the row above shows nothing
    const o = four(false);
    expect(o.goalsOutside + o.warnedOutside + o.outside).toBeGreaterThan(0);
  }, 60_000);
  it('b. the edge is no safe place: in each of six starts under 4 s without pressure, nobody beyond the strip and no warning from there', () => {
    // RED IF: the line keeps them from him (a goal cut short of his reach, `silent` for one who stands inside)
    // (Beside the control it takes them up to half a second longer: whoever makes room for the next one no longer backs out over the edge, so his place is
    // free a little later. Accepted by the Lead, 26 Dec.)
    let over = 0;
    for (const ids of STARTS) {
      const o = four(true, ids), was = four(false, ids);
      console.log(`[bandit arena] start ${ids}: without pressure ${o.unpressed.toFixed(2)} s / control ${was.unpressed.toFixed(2)}; without a warning ${o.unwarned.toFixed(2)} / ${was.unwarned.toFixed(2)}`);
      expect(o).toMatchObject({ goalsOutside: 0, warnedOutside: 0, outside: 0 });
      expect(o.unpressed, `start ${ids}`).toBeLessThan(4);
      over += was.outside;
    }
    expect(over, 'the control goes over the line').toBeGreaterThan(0);
  }, 120_000);
  it('c. the lieutenant alone, whole to the end: the same, his ground given to the Berserk too; the control goes over the line', () => {
    // RED IF: mayBeAt does not come to the arena by `barred`, or his steps back and aside go past moveTo's cut
    const men: Man[] = [['lieutenant', 18, 7]];
    const o = play(men, true, 24), was = play(men, false, 24);
    expect(o).toMatchObject({ goalsOutside: 0, warnedOutside: 0, outside: 0 });
    expect(o.warnings, 'he still warns').toBeGreaterThan(0);
    expect(o.hits, 'he still lands').toBeGreaterThan(0);
    expect(was.outside).toBeGreaterThan(0);
  }, 60_000);
});

describe('d. set 3 m beyond the strip', () => {
  const out = (cls: Cls, on: boolean) => {
    guard.on = on;
    const f = build([[cls, 16, 2]], P(LINE - OUT));
    const e = f.all[0];
    f.w.alertAll();
    Object.assign(e.pos, P(LINE + 3, 2));
    e.yaw = -Math.PI / 2;
    let back = NaN;
    f.run(8, () => {
      if (Number.isNaN(back) && within(e.pos)) back = f.w.sim.time;
    });
    const t0 = FIXED_DT; // (the step in which he was placed)
    return { back: back - t0, warned: f.warned() };
  };
  it.each(['bandit', 'lieutenant'] as const)('the %s is inside again within 3 s, no warning on the way, and fights on', (cls) => {
    // RED IF: comeIn does not ask nearestInArena, or `silent` does not ask for his own feet
    const o = out(cls, true);
    console.log(`[bandit arena] ${cls}, back from 3 m out in ${o.back.toFixed(2)} s`);
    expect(o.back).toBeLessThanOrEqual(3);
    expect(o.warned.filter((q) => !within(q))).toEqual([]);
    expect(o.warned.length, 'inside he warns').toBeGreaterThan(0);
  });
  it.each(['bandit', 'lieutenant'] as const)('the control: without the guard the %s warns from out there', (cls) => {
    // RED IF: he would come in by himself before his first warning, and the row above shows nothing
    expect(out(cls, false).warned.filter((q) => !within(q)).length).toBeGreaterThan(0);
  });
});

describe('e. held to no arena', () => {
  const fight = (on: boolean, o: Parameters<typeof build>[2]) => {
    guard.on = on;
    const f = build([...FOUR, ['lieutenant', 15, 8]], onEdge(0), o);
    f.w.alertAll();
    const path: number[] = [];
    let t = 0;
    f.run(20, () => {
      for (const e of f.all) path.push(e.pos.x, e.pos.y, e.pos.z, e.yaw);
      f.he = onEdge((t += FIXED_DT));
    });
    return { path, log: JSON.stringify(f.w.log), warnings: f.warned().length };
  };
  it.each([
    ['nobody named as arrived', { arrived: false }],
    ['a battle without acts', { acts: false }],
    ['no battle', { battle: false }],
  ] as const)('%s: step for step as with every place in the arena', (name, o) => {
    // RED IF: a condition of the arena's holds without inArena saying no
    const now = fight(true, o), was = fight(false, o);
    // (its fingerprint: the same with the classes as they were before the arena)
    console.log(`[bandit arena] ${name}: ${fnv(JSON.stringify(now.path) + now.log)}`);
    expect(now.warnings).toBeGreaterThan(0);
    expect(now.path).toEqual(was.path);
    expect(now.log).toBe(was.log);
  }, 60_000);
  it('the control: named as arrived, the two differ', () => {
    // RED IF: the comparison above could not tell
    expect(fight(true, {}).path).not.toEqual(fight(false, {}).path);
  }, 60_000);
});

describe('f. on a raised walk, a mate stands in his way right at the line', () => {
  const AT = P(LINE - 0.3);
  /** Mates at these places from him, he on his way north, held up long enough to go round (`caught`): where half a metre of this step's walk takes him. */
  const goes = (mates: readonly (readonly [number, number])[], on: boolean) => {
    guard.on = on;
    const spots = [AT, ...mates.map(([x, z]) => P(AT.x + x, AT.z + z))];
    const f = build(spots.map((q): Man => ['bandit', q.x, q.z]), P(-3), { yaw: 0 });
    f.run(0.2);
    f.all.forEach((e, k) => {
      Object.assign(e.pos, { x: spots[k].x, z: spots[k].z });
      Object.assign(e.vel, P(0));
    });
    const he = f.all[0] as unknown as Inner;
    he.aside.held = 0.5;
    const way: WayLike = { at: P(AT.x, 20), path: [{ ...P(AT.x, 3), tight: false, rest: 0 }], i: 0, gen: 0, best: 3, stuck: 0, round: false };
    expect(he.alongWay(f.w.ctx(), way, 4, 1.5, true)).toBe('on');
    const v = Math.hypot(he.wish.x, he.wish.z);
    return { v, to: v > 0 ? P(AT.x + (he.wish.x / v) * 0.5, AT.z + (he.wish.z / v) * 0.5) : AT };
  };
  const ONE = [[-0.3, 0.62]] as const, ALL = [[-0.3, 0.62], [-0.68, -0.1], [-0.2, -0.7]] as const;
  it('there is room inside: he goes round him there; the control goes round outside', () => {
    // RED IF: turnAside and fitsBeside do not ask for the arena
    const now = goes(ONE, true), was = goes(ONE, false);
    expect(now.v).toBeGreaterThan(0);
    expect(within(now.to)).toBe(true);
    expect(was.v).toBeGreaterThan(0);
    expect(within(was.to)).toBe(false);
  });
  it('there is none: he waits; the control goes round outside', () => {
    // RED IF: turnAside, with no room inside, takes a direction over the line
    expect(goes(ALL, true).v).toBe(0);
    expect(within(goes(ALL, false).to)).toBe(false);
  });
});

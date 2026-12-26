// THE WHITE ASSASSIN IN A BATTLE (Level.battles): the shared turn, being called off and started over, `up`, the edge of the ground, standing
// by, and where he shows himself. Real whites and reds against the stub player, who is put on his spot before every step and stays whole.
// What anybody begins is read from the published events, where he stands from his position. The level check is not asked here (BATTLE_READY).
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Actor, type Battle, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { angleDiff, box3, boxCenter, clamp, distXZ, type Vec3 } from '../../core/math';
import { NinjaActor, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { battleProblems, keepsToEdge, onGround, setBattleWon, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { inPicture } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { PHANTOM } from '../shared/tuning';
import { PHANTOM_AI } from './phantom';
import { SharedTurn } from '../shared/turn';
import { at, flatLevel, setup, solid, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PI = Math.PI, G = 78, GAP = 0.4;
/** The ground of most rows: he comes from z < 0. */
const GROUND = box3(-12, 0, 0, 12, 0, 24);
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
const battle = (rules: Rules = { ground: [GROUND] }): Battle[] => [{ groupId: G, gap: GAP, ...rules }];
/** One on guard (an ordinary phantom), and one who lies in wait (a white; `unseen`: not there until it rises). */
const guard = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), PI, 'phantom', { groupId: G, ...extra });
const white = (id: number, x: number, z: number, unseen = false, extra: Partial<EnemySpawn> = {}) => guard(id, x, z, { ambush: { at: at(x, 0, z), radius: 30, ...(unseen ? { unseen: true } : {}) }, ...extra });
const blade = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), PI, 'blade', { groupId: G, ...extra });
const line = (row: string, text: string) => console.log(`[white battle] ${row}: ${text}`);

/** `runner`: the battle's own clock too (enemies/battle.ts). Rows about the edge alone do without: it would start over after 10 s outside. */
function build(enemies: EnemySpawn[], he: Vec3, battles?: Battle[], runner = false, solids: Level['solids'] = []) {
  const level: Level = { ...flatLevel(solids), ...(battles ? { battles } : {}) };
  level.spawns = { ...level.spawns, enemies };
  const w = setup(enemies, he, level);
  const b = runner ? new Battles(level) : null;
  const f = {
    w, b, a: w.phantoms, he: { ...he }, whole: true,
    /** The way he looks; null: as the stub turns by himself. */
    yaw: 0 as number | null,
    turn: () => squadFor(w.sim.physics, G).turn!,
    step(input: InputState = emptyInput()): void {
      if (f.whole) {
        w.player.health.hp = w.player.health.max;
        Object.assign(w.player.pos, f.he);
      }
      if (f.yaw !== null) w.player.yaw = f.yaw;
      w.step(input);
      b?.step(w.ctx());
    },
    /** `each` may end it by returning true. */
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let i = 0; i < Math.round(secs * 60); i++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
    wake(): void {
      for (const e of w.enemies) e.notice(w.ctx(), { ...w.player.pos }, 'group');
      b?.step(w.ctx());
    },
    tells: (id?: number) => w.events('enemyTelegraph', (p) => id === undefined || p.enemyId === id),
    arrivals: (id?: number) => w.events('teleport', (p) => p.phase === 'appear' && (id === undefined || p.actorId === id)),
    hits: (id: number) => w.events('hit', (p) => p.attackerId === id && p.targetId === w.player.id).length,
    swipe: (e: EnemyActor, damage = 5) => deliverHit(w.ctx(), e, makeHit(w.player, e, { kind: 'swipe', damage, knockback: 0 })),
    /** Is the middle of its body in his picture now? */
    shown: (e: EnemyActor) => inPicture(w.ctx(), boxCenter(e.bounds())),
  };
  f.step(); // (everybody is placed)
  return f;
}
type Fight = ReturnType<typeof build>;

it('storeroom rest: all six sleep at 100 m and notice him on the full-rate step through door 1', async () => {
  const { buildJourney } = await import('../../world/ascent/journey');
  const { components } = await import('../../game/registry');
  const { Sim } = await import('../../core/sim');
  const { isPhantom } = await import('./phantom');
  const world = buildJourney(1), enemies = world.spawns.enemies.filter(e => e.groupId === 542);
  const floor = enemies[0].pos.y, far = at(40, floor + 20, 677);
  function walk(activation: boolean) {
    // Room 1 is clear and its exit open. Keep the actual walls, posts, player and battle runner.
    const level: Level = { ...world, spawns: { ...world.spawns, enemies, player: { ...far }, playerYaw: 0 }, battles: world.battles!.filter(b => b.groupId === 542) };
    const sim = new Sim(level, { activation }), runner = new Battles(level);
    const player = components.createPlayer(sim, level);
    components.spawnSome(sim, level, enemies);
    const guards = sim.actors.filter(isPhantom);
    expect(guards.map(a => a.id)).toEqual([3506, 3507, 3508, 3509, 3510, 3511]);
    const input = emptyInput();
    const step = () => { sim.step(input, FIXED_DT); runner.step(sim.context(input, FIXED_DT)); };
    let updates = 0;
    for (const a of guards) {
      const update = a.update.bind(a);
      a.update = ctx => { updates++; update(ctx); };
    }
    for (let i = 0; i < 660; i++) {
      if (i === 60) updates = 0; // one second to place and settle
      Object.assign(player.pos, far);
      Object.assign(player.vel, at(0, 0, 0));
      step();
    }
    const farUpdates = updates, resting = guards.filter(a => a.atRest()).length;
    expect(Math.min(...guards.map(a => distXZ(a.pos, player.pos)))).toBeGreaterThanOrEqual(100);
    Object.assign(player.pos, at(40, floor + 0.02, 766));
    Object.assign(player.vel, at(0, 0, 0));
    input.down.forward = true;
    input.move.y = 0.5;
    let entered = 0, noticed = 0, alarm = 0;
    for (let i = 1; i <= 240 && !alarm; i++) {
      step();
      if (!entered && player.pos.z >= 771) entered = i;
      if (!noticed && guards.some(a => a.awareness() !== 'unaware')) noticed = i;
      if (runner.roomAlarm(542)) alarm = i;
    }
    return { farUpdates, resting, steps: { entered, noticed, alarm } };
  }
  const full = walk(false), live = walk(true);
  line('storeroom rest', `100m 10s: ${live.resting}/6 resting; updates ${full.farUpdates}→${live.farUpdates}; door 1 step ${live.steps.entered}; first notice ${full.steps.noticed}→${live.steps.noticed}, alarm ${full.steps.alarm}→${live.steps.alarm}`);
  expect(full.farUpdates).toBe(6 * 600);
  expect(full.steps.entered).toBeGreaterThan(0);
  expect(full.steps.noticed).toBeGreaterThanOrEqual(full.steps.entered);
  expect(full.steps.alarm).toBeGreaterThanOrEqual(full.steps.noticed);
  expect(live.steps).toEqual(full.steps);
  expect(live.resting).toBe(6);
  expect(live.farUpdates).toBe(0);
}, 120_000);

function stores(gap = GAP, lanes?: Battle['lanes']) {
  const floor = [box3(-6, 0, 0, 6, 0, 10), box3(-6, 0, 10, 1, 0, 18)];
  const crates = [box3(-5, 0, 5, -4, 0.85, 7), box3(2, 0, 1, 4, 0.75, 2), box3(-1, 0, 14, 0, 0.9, 15)];
  const walls = [box3(-7, 0, -1, -6, 5, 19), box3(-6, 0, -1, 6, 5, 0), box3(6, 0, 0, 7, 5, 10),
    box3(1, 0, 10, 7, 5, 19), box3(-6, 0, 18, 1, 5, 19), box3(-7, 5, -1, 7, 6, 19)];
  const spawns = [[-4, 2], [4, 5], [-4, 9], [3, 8], [-4, 14], [-1, 16]].map(([x, z], i) => guard(3506 + i, x, z, { groupId: 542 }));
  const f = build(spawns, at(-2, 0, 5), [{ groupId: 542, room: true, gap, lanes, ground: floor, pressing: { max: 4, within: 6 } }], true,
    [...walls, ...crates].map(b => solid(b)));
  const { w } = f;
  const eye = at(-2, 2.2, 3);
  Object.assign(w.player, { camera: () => ({ pos: eye, yaw: f.yaw }) });
  f.wake();
  return { f, w, eye, floor };
}

it('storeroom lanes: a pair can warn together but never hit together; one lane remains serial', () => {
  for (const blades of [1, 2] as const) {
    const { f, w, eye } = stores(0.5, { far: [], sep: 0.5, ...(blades === 2 ? { blades } : {}) });
    const turn = squadFor(w.sim.physics, 542).turn!;
    const input = { ...scriptedInput(), cameraPos: eye, aspect: 16 / 9, fovY: 1.15, aimDir: at(0, -0.15, 1) };
    const warned = new Map<number, number>(), marks = new Map<number, { q: Vec3; time: number }>();
    let cursor = 0, peak = 0, last = -Infinity, gap = Infinity, shortest = Infinity, near = Infinity, pair = Infinity, hits = 0;
    for (let i = 0; i < 1800; i++) {
      f.step(input);
      const ctx = w.sim.context(input, FIXED_DT);
      const open = f.a.filter(a => turn.mine(a.id) && a.view().telegraph === 'leap');
      peak = Math.max(peak, open.length);
      if (f.a.filter(a => a.sequencing()).length > blades) throw Error(`too many sequences at ${i}`);
      for (; cursor < w.log.length; cursor++) {
        const { type, p, time } = w.log[cursor];
        if (type === 'teleport' && p.phase === 'appear') {
          const q = p.to as Vec3, id = Number(p.actorId);
          near = Math.min(near, distXZ(q, w.player.pos));
          for (const [other, mark] of marks) if (other !== id && time - mark.time < 0.8 - 1e-9) pair = Math.min(pair, distXZ(q, mark.q));
          marks.set(id, { q, time });
        } else if (type === 'enemyTelegraph') {
          const q = p.pos as Vec3, id = Number(p.enemyId);
          expect(inPicture(ctx, { ...q, y: q.y + BODY_SIZE.ninja.height / 2 })).toBe(true);
          expect(p.duration).toBeCloseTo(0.8);
          warned.set(id, time);
          marks.set(id, { q, time });
        } else if (type === 'hit' && p.targetId === w.player.id) {
          const id = Number(p.attackerId);
          shortest = Math.min(shortest, time - (warned.get(id) ?? Infinity));
          warned.delete(id);
          gap = Math.min(gap, time - last);
          last = time;
          hits++;
        }
      }
    }
    line('storeroom lanes', `30s blades=${blades} peak=${peak} turns=${turn.stats.turns} hits=${hits} gap=${gap.toFixed(3)}s warning=${shortest.toFixed(3)}s nearest=${near.toFixed(2)}m pair=${Number.isFinite(pair) ? pair.toFixed(2) + 'm' : 'none'}`);
    expect(turn.stats).toMatchObject({ clashes: 0, overran: 0 });
    expect(peak).toBe(blades);
    expect(hits).toBeGreaterThan(1);
    expect(gap).toBeGreaterThanOrEqual(0.5 - 1e-9);
    expect(shortest).toBeCloseTo(0.8, 8);
    expect(near).toBeLessThan(Infinity);
    expect(near).toBeGreaterThanOrEqual(2.5);
    if (blades === 2) expect(pair).toBeLessThan(Infinity);
    expect(pair).toBeGreaterThanOrEqual(2.5);
  }
}, 60_000);

it('storeroom: six whites fight for 60 s on an L, with no escape, blind cut or arrival on a crate', () => {
  const { f, w, eye, floor } = stores();
  const warned = new Map<number, number>();
  let cursor = 0, n = 0, blink = 0, hits = 0, least = Infinity, short = Infinity, hurt = 0;
  for (let i = 0; i < 3600; i++) {
    // Walk into both arms, looking through the elbow. Keep combatants alive to exercise a full minute.
    f.he.x = -2 + 4 * Math.max(0, Math.sin(i / 160));
    f.he.z = 5 + 9 * Math.max(0, -Math.sin(i / 160));
    f.yaw = f.he.z > 10 ? PI : f.he.x > 0 ? -PI / 2 : 0;
    eye.x = f.he.x - 2 * Math.sin(f.yaw);
    eye.z = f.he.z - 2 * Math.cos(f.yaw);
    const input = { ...scriptedInput([], [], [], f.yaw), cameraPos: eye, aspect: 16 / 9, fovY: 1.15, aimDir: at(Math.sin(f.yaw), -0.15, Math.cos(f.yaw)) };
    f.step(input);
    const ctx = w.sim.context(input, FIXED_DT);
    if (!(i % 18)) {
      const a = f.a.find(a => a.hp() > 2 && distXZ(a.pos, w.player.pos) < 2.6 && a.alive());
      if (a && deliverHit(ctx, a, makeHit(w.player, a, { kind: 'swipe', damage: Math.min(5, a.hp() - 2), knockback: 3 })).applied) hurt++;
    }
    for (const a of f.a) {
      if (!onGround(floor, a.pos.x, a.pos.z) || a.pos.y + BODY_SIZE.ninja.height > 5.001 || a.hp() <= 0) throw Error(`lost white ${a.id} step ${i}`);
    }
    const seen = (q: Vec3) => inPicture(ctx, { ...q, y: q.y + 0.9 });
    for (; cursor < w.log.length; cursor++) {
      const { type, p, time } = w.log[cursor];
      if (type === 'teleport' && p.phase === 'appear') {
        const q = p.to as Vec3, d = distXZ(q, w.player.pos);
        least = Math.min(least, d);
        n++;
        if (p.portalId === 1) blink++;
        expect(d).toBeGreaterThanOrEqual(2.5);
        expect(d).toBeLessThanOrEqual(6.001);
        expect(onGround(floor, q.x, q.z) && Math.abs(q.y) < 0.01 && seen(q)).toBe(true);
        expect(ctx.physics.lineOfSight({ ...q, y: 0.9 }, { ...w.player.pos, y: 0.9 })).toBe(true);
      } else if (type === 'enemyTelegraph') {
        expect(seen(p.pos as Vec3)).toBe(true);
        expect(p.duration).toBeGreaterThanOrEqual(0.8);
        warned.set(Number(p.enemyId), time);
      } else if (type === 'hit' && p.targetId === w.player.id) {
        const id = Number(p.attackerId);
        short = Math.min(short, time - (warned.get(id) ?? Infinity));
        warned.delete(id);
        hits++;
      }
    }
  }
  line('storeroom', `60s: ${n} arrivals (${blink} blinks), nearest ${least.toFixed(2)}m, ${hits} hits, shortest ${short.toFixed(3)}s, ${hurt} replies; HP ${f.a.map(a => a.hp())}`);
  expect(n).toBeGreaterThan(blink);
  expect(blink).toBeGreaterThan(0);
  expect(hits).toBeGreaterThan(0);
  expect(short).toBeGreaterThanOrEqual(0.8 - 1e-8);
  expect(f.a.some(a => a.hp() <= a.maxHp() / 3 && a.awareness() === 'alert')).toBe(true);
}, 60_000);
/** Not there at all: as an unseen one waits. */
const absent = (a: B): boolean => {
  const v = a.view();
  return v.presence === 0 && v.untargetable === true && v.awareness === 'unaware' && !v.telegraph && !a.alive() && a.noBodyContact === true && a.hp() > 0;
};
/** In an open warning or its cut (a rise and a plain return are neither), or a shuriken of its own still on its way to him. */
const live = (f: Fight, thrownBy: Map<number, number>) => (e: EnemyActor): boolean => {
  if (e instanceof NinjaActor) {
    if (e.alive() && (['windup', 'strike', 'throwWindup'] as string[]).includes(e.debug().action)) return true;
  } else if (e.hp() > 0 && ((e as B).seq === 'leap' || ((e as B).seq === 'tell' && !(e as B).returnPlain))) return true;
  const p = f.w.player.pos;
  return f.w.sim.projectiles.some((q) => {
    const v = q.view();
    return thrownBy.get(q.id) === e.id && q.alive() && !v.stuck && (p.x - v.pos.x) * v.vel.x + (p.z - v.pos.z) * v.vel.z > 0;
  });
};
const clean = (f: Fight, why = '') => expect(f.turn().stats, why).toMatchObject({ overran: 0, clashes: 0 });
/** Runs on until this one's warning is open. */
const untilTell = (f: Fight, id: number, secs = 15) => {
  const n = f.tells(id).length;
  return f.run(secs, () => f.tells(id).length > n);
};

describe('garden fodder', () => {
  it('a marked yard white keeps class HP and the warning mark; a marked white in another battle still has 20', () => {
    const rank = { fodder: true, snowAssassin: true, rest: 'drill' } as const;
    const f = build([guard(3007, 0, 8, rank), guard(3008, 2, 8, { ...rank, groupId: G + 1 })], at(0, 0, 2), [
      ...battle({ ground: [GROUND], yard: { blocks: [{ leader: 3409, ranks: [3007] }], raiseSec: 1.5, waysPerStep: 3 } }),
      { groupId: G + 1, gap: GAP },
    ]);
    expect(f.a.map(a => [a.fodder, a.hp(), a.maxHp()])).toEqual([[true, PHANTOM.hp, PHANTOM.hp], [true, 20, 20]]);
  });

  it('caps both kinds of white at 20 without changing unmarked or debug spawns', () => {
    const f = build([guard(1_101, 0, 8), white(1_102, 2, 8), guard(1_103, 4, 8, { fodder: true }),
      white(1_104, 6, 8, false, { fodder: true }), white(1_105, 8, 8, false, { fodder: true, debugHp: 40 })], at(0, 0, 2));
    expect(f.a.map(a => [a.fodder, a.hp(), a.maxHp()])).toEqual([
      [false, 24, 24], [false, 36, 36], [true, 20, 20], [true, 20, 20], [true, 36, 36],
    ]);
  });

  it('offscreen: a white waits for the lane’s 3 s, then warns for at least 0.8 s', () => {
    const he = at(0, 0, 12), wall = solid(box3(-15, 0, 13.5, 15, 8, 14));
    const f = build([white(9001, 0, 6, false, { fodder: true })], he, battle(), true, [wall]);
    f.wake();
    expect(untilTell(f, 9001)).toBe(true);
    const tell = f.tells(9001)[0];
    expect(f.shown(f.a[0])).toBe(false);
    expect(tell.time).toBeGreaterThanOrEqual(3);
    expect(tell.p.duration).toBeGreaterThanOrEqual(0.8);
    expect(f.turn().behindWarning(9001, tell.time)).toBe(0.8);
    clean(f);
  });

  it('leaves every step and warning of an ordinary white unchanged when fodder is false', () => {
    const replay = (extra: Partial<EnemySpawn>) => {
      const f = build([white(9001, 0, 6, false, extra)], at(0, 0, 12), battle(), true);
      f.wake();
      const frames = [];
      for (let i = 0; i < 360; i++) {
        f.step();
        const a = f.a[0];
        frames.push([a.pos.x, a.pos.y, a.pos.z, a.yaw, a.hp(), a.view().anim, a.view().telegraph]);
      }
      expect(f.tells().length).toBeGreaterThan(0);
      return { frames, tells: f.tells() };
    };
    expect(replay({ fodder: false })).toEqual(replay({}));
  });
});

// ------------------------------------------------------------------------------------------------------------------ a
describe('a. without a battle of its own', () => {
  /** Counts every call of the shared turn while `run` runs. */
  const counted = <T>(run: () => T): { out: T; calls: number } => {
    const proto = SharedTurn.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    const names = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor' && typeof Object.getOwnPropertyDescriptor(proto, n)?.value === 'function'), own = names.map((n) => proto[n]);
    let calls = 0;
    names.forEach((n, k) => {
      proto[n] = function (this: unknown, ...a: unknown[]) {
        calls++;
        return own[k].apply(this, a);
      };
    });
    try {
      const out = run();
      return { out, calls };
    } finally {
      names.forEach((n, k) => (proto[n] = own[k]));
    }
  };
  const recorder = (f: Fight) => {
    let h = 2166136261 >>> 0, read = 0;
    const mix = (s: string) => {
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    };
    return {
      step(): void {
        for (const e of f.a) mix(`${e.pos.x},${e.pos.y},${e.pos.z},${e.yaw},${e.hp()},${e.awareness()},${e.debug().seq};`);
        for (; read < f.w.log.length; read++) mix(`${f.w.log[read].type}@${f.w.log[read].time}${JSON.stringify(f.w.log[read].p)}`);
      },
      hash: () => h.toString(16),
    };
  };
  /** 60 s of two whites against a player who comes up, circles, rolls and strikes; every step and every event of it. */
  const fight = (battles?: Battle[]) => {
    const f = build([white(9001, -3, 8, false, { groupId: 1 }), white(9002, 3, 9, false, { groupId: 1 })], at(0, 0, 0), battles), r = recorder(f);
    f.wake();
    for (let k = 0; k < 3600; k++) {
      const p = f.w.player, t = k / 60, foe = f.a[Math.floor(t / 10) % 2], d = distXZ(p.pos, foe.pos), to = yawToward(p.pos, foe.pos);
      p.health.hp = p.health.max;
      const yaw = distXZ(p.pos, at(0, 0, 8)) > 14 ? yawToward(p.pos, at(0, 0, 8)) : d > 6 || (d > 2.4 && t % 6 < 3) ? to : d < 1.6 ? to + PI : to + PI / 2;
      f.w.step(scriptedInput(['forward'], k % 200 === 150 ? ['dodge'] : [], [], yaw));
      if (k % 23 === 0 && foe.alive() && distXZ(p.pos, foe.pos) < 3) f.swipe(foe, 4);
      for (const e of f.a) if (e.hp() < 20) e.health.hp = e.health.max;
      r.step();
    }
    return { hash: r.hash(), tells: f.tells().length };
  };
  it('step for step the same with no battles in the level and with a battle of another group far away; the turn is never asked', () => {
    // (fails if anything new acts or draws a random number before it has looked whether the battle is its own. The hash is for the owner:
    // the same row on the old phantom.ts must print the same one)
    const off = counted(() => fight()), far = counted(() => fight([{ groupId: 5, gap: GAP, ground: [box3(45, 0, 45, 58, 0, 58)] }]));
    line('a', `no battle ${off.out.hash}, another's ${far.out.hash}; ${off.out.tells} strikes, ${off.calls} + ${far.calls} calls of the turn`);
    expect(off.out.tells, 'it was a fight').toBeGreaterThan(5);
    expect(far.out).toEqual(off.out);
    expect([off.calls, far.calls]).toEqual([0, 0]);
  }, 30_000);
  it("beside another group's battle, the player just inside its edge", () => {
    // (as long as the class is not in BATTLE_READY it keeps to no edge: the same as without a battle. Once it is, it leaves him alone there)
    const beside = (battles?: Battle[]) => {
      const f = build([guard(9001, 0, -4, { groupId: 1, yaw: 0 })], at(0, 0, 1), battles), r = recorder(f);
      for (let k = 0; k < 1200; k++) {
        f.he.x = Math.sin(k / 30) * 1.2;
        f.step(scriptedInput(['forward'], [], [], Math.cos(k / 30) > 0 ? PI / 2 : -PI / 2));
        r.step();
      }
      return { hash: r.hash(), tells: f.tells().length, awake: f.w.events('awareness').length, keeps: keepsToEdge(f.w.sim.physics, f.a[0]) };
    };
    const off = beside(), on = counted(() => beside([{ groupId: 5, gap: GAP, ground: [GROUND] }]));
    line('a2', `no battle ${off.hash}, beside one ${on.out.hash}; strikes ${off.tells} / ${on.out.tells}; keeps to the edge: ${on.out.keeps}`);
    expect(off.tells).toBeGreaterThan(0);
    expect(on.calls).toBe(0);
    if (on.out.keeps) expect(on.out).toMatchObject({ tells: 0, awake: 0 });
    else expect(on.out).toEqual(off);
  }, 30_000);
});

// ------------------------------------------------------------------------------------------------------------------ b
describe('b. the shared turn', () => {
  const watch = (f: Fight, secs: number) => {
    const o = { two: 0, soon: 0, wrongHolder: 0, quiet: 0, waited: 0 }, thrownBy = new Map<number, number>();
    f.w.sim.events.on('throw', (e) => void thrownBy.set(e.projectileId, e.ownerId));
    const is = live(f, thrownBy);
    let quiet = 0, k = 0, ended = -Infinity, before: number[] = [];
    f.run(secs, () => {
      const now = f.w.sim.time - FIXED_DT, on = f.w.enemies.filter(is).map((e) => e.id);
      if (on.length > 1) o.two++;
      if (before.length && !on.length) ended = now;
      if (before.length && on.length && on[0] !== before[0]) o.soon++;
      if (!before.length && on.length && now < ended + GAP - FIXED_DT - 1e-6) o.soon++;
      before = on;
      quiet = on.length ? 0 : quiet + FIXED_DT;
      if (++k > 180) o.quiet = Math.max(o.quiet, quiet);
      for (const a of f.a) if (is(a) !== (f.turn().current() === a.id)) o.wrongHolder++;
      for (const e of f.w.enemies) o.waited = Math.max(o.waited, f.turn().waited(e.id, now));
    });
    return o;
  };
  it('beside a red: one warning at a time, the gap kept, both attack, nobody waits long, 5 seeds', () => {
    // (fails without the ask: the two overlap; without settleTurn: `overran`)
    for (let s = 0; s < 5; s++) {
      const f = build([white(9001 + s * 10, -3, 18), blade(7801 + s * 10, 3, 18)], at(0, 0, 12), battle());
      f.wake();
      const o = watch(f, 30), per = f.w.enemies.map((e) => f.tells(e.id).length);
      line('b', `seed ${s}: ${JSON.stringify({ ...o, ...f.turn().stats, begun: per })}`);
      expect(o, `seed ${s}`).toMatchObject({ two: 0, soon: 0, wrongHolder: 0 });
      clean(f, `seed ${s}`);
      expect(Math.min(...per), `seed ${s}: both attack`).toBeGreaterThan(0);
      expect(o.waited, `seed ${s}`).toBeLessThanOrEqual(12);
      expect(o.quiet, `seed ${s}`).toBeLessThanOrEqual(3);
    }
  }, 30_000);
  it('while somebody else has the turn it warns of nothing and keeps its attack: gone, and it comes as soon as it may', () => {
    // (fails without the pinned clock: maxHold would call the attack off after 2 s, and a whole cooldown would follow)
    const OTHER = 9999, f = build([white(9001, 0, 18)], at(0, 0, 12), battle()), a = f.a[0];
    f.wake();
    f.turn().begin(OTHER, f.w.sim.time, f.w.sim.time + 8); // (as if somebody's attack lasted 8 s)
    f.run(6);
    expect(f.tells()).toEqual([]);
    expect(a.debug().seq).toBe('gone');
    expect(f.w.events('teleportCancelled')).toEqual([]);
    f.turn().end(OTHER, f.w.sim.time);
    const t0 = f.w.sim.time;
    expect(f.run(1, () => f.tells(9001).length > 0)).toBe(true);
    expect(f.tells(9001)[0].time - t0).toBeGreaterThanOrEqual(GAP - FIXED_DT - 1e-6);
    expect(f.turn().current()).toBe(9001);
    clean(f);
  });
  it('it holds the turn from its warning to its cut, and not in its recovery', () => {
    const f = build([white(9001, 0, 18)], at(0, 0, 12), battle()), a = f.a[0];
    f.wake();
    expect(untilTell(f, 9001)).toBe(true);
    expect(f.run(2, () => {
      const seq = a.debug().seq;
      expect(f.turn().current() === a.id, seq).toBe(seq === 'tell' || seq === 'leap');
      return seq === 'recover';
    })).toBe(true);
    expect(f.turn().stats).toEqual({ turns: 1, overran: 0, clashes: 0 });
  });
  const ways: [string, (f: Fight) => void][] = [
    ['he is dead', (f) => void ((f.whole = false), (f.w.player.health.hp = 0))],
    ['he is taken out of the game', (f) => {
      f.whole = false;
      f.w.sim.actors.splice(f.w.sim.actors.indexOf(f.w.player), 1);
      f.w.sim.player = null;
    }],
    ['it is struck', (f) => void f.swipe(f.a[0])],
    ['it is killed', (f) => void f.swipe(f.a[0], 999)],
    ['it is taken out of the game', (f) => f.a[0].retire(f.w.ctx())],
  ];
  it.each(ways)('%s: its open warning is over within a step and the turn is free', (_why, act) => {
    const f = build([white(9001, 0, 18)], at(0, 0, 12), battle());
    f.wake();
    expect(untilTell(f, 9001)).toBe(true);
    f.run(0.35); // (it has a body again: it can be struck)
    expect(f.turn().current()).toBe(9001);
    const hits = f.hits(9001);
    act(f);
    f.step();
    expect(f.turn().current()).toBeNull();
    expect(['tell', 'leap']).not.toContain(f.a[0].debug().seq);
    f.run(1);
    expect(f.hits(9001)).toBe(hits);
    clean(f);
  });
  it("one place within 6 m on foot: two whites and a red, and never two of them stay there", () => {
    // (a portal brings one near him as ever: it is told to go after its recovery)
    const f = build([white(9001, -3, 20), white(9002, 3, 20), blade(7801, 0, 21)], at(0, 0, 10), battle({ ground: [box3(-20, 0, -10, 20, 0, 30)], pressing: { max: 1, within: 6 } }));
    f.wake();
    let crowd = 0, longest = 0;
    f.run(30, () => {
      crowd = f.w.enemies.filter((e) => e.alive() && distXZ(e.pos, f.w.player.pos) < 6 - 1e-6).length > 1 ? crowd + FIXED_DT : 0;
      longest = Math.max(longest, crowd);
    });
    const per = f.w.enemies.map((e) => f.tells(e.id).length);
    line('b', `pressing: at most ${longest.toFixed(2)} s two there, begun ${JSON.stringify(per)}`);
    expect(longest).toBeLessThanOrEqual(4);
    for (const n of per) expect(n).toBeGreaterThan(0);
    clean(f);
  }, 30_000);
});

// ------------------------------------------------------------------------------------------------------------------ c
describe('c. called off, and started over', () => {
  /** Runs on until its sequence is at `seq` (a strike's). */
  const until = (f: Fight, seq: string) => f.run(15, () => f.a[0].debug().seq === seq);
  it.each(['vanish', 'gone', 'tell'])('callOff in its %s: over in that very step, it stands there whole, the turn is free', (seq) => {
    // (fails without settleTurn in endSequence: the turn would stand until the next step)
    const f = build([white(9001, 0, 18)], at(0, 0, 12), battle()), a = f.a[0];
    f.wake();
    expect(until(f, seq)).toBe(true);
    if (seq === 'tell') expect(f.turn().current()).toBe(9001);
    a.callOff(f.w.ctx());
    expect(a.debug()).toMatchObject({ seq: 'none', presence: 1 });
    expect(a.view().telegraph ?? null).toBeNull();
    expect(a.alive()).toBe(true);
    expect(f.turn().current()).toBeNull();
    const n = f.tells().length;
    f.run(1);
    expect(f.hits(9001)).toBe(0);
    expect(f.tells().length, 'its cooldown runs').toBe(n);
    clean(f);
  });
  it('callOff in its leap changes nothing: the cut lands, then the turn is free', () => {
    const f = build([white(9001, 0, 18)], at(0, 0, 12), battle()), a = f.a[0];
    f.wake();
    expect(until(f, 'leap')).toBe(true);
    a.callOff(f.w.ctx());
    expect(a.debug().seq).toBe('leap');
    expect(f.turn().current()).toBe(9001);
    f.run(0.4);
    expect(f.hits(9001)).toBe(1);
    expect(f.turn().current()).toBeNull();
    clean(f);
  });
  it('callOff in mid-leap beside another member, 20 runs: the turn stays held and no other warning opens before it has landed', () => {
    for (let k = 0; k < 20; k++) {
      const wid = 9001 + k, rid = 7801 + k;
      const f = build([white(wid, 0, 18), blade(rid, (k % 2 ? 1 : -1) * 1.8, 12.5)], at(0, 0, 12), battle({ ground: [GROUND], opening: { quiet: 0.1, first: wid, alone: 0 } })), a = f.a[0];
      f.wake();
      expect(until(f, 'leap'), `run ${k}: leap`).toBe(true);
      // advance 1..10 steps into the leap so callOff hits different moments in mid-air
      for (let j = 0; j < 1 + (k % 10); j++) if (a.debug().seq === 'leap') f.step();
      expect(a.debug().seq, `run ${k}: still in leap`).toBe('leap');
      const before = f.tells(rid).length;
      a.callOff(f.w.ctx());
      expect(f.turn().current(), `run ${k}: turn stays held`).toBe(wid);
      while (a.debug().seq === 'leap') {
        expect(f.turn().current(), `run ${k}: held through leap`).toBe(wid);
        expect(f.tells(rid).length, `run ${k}: no other warning before landing`).toBe(before);
        f.step();
      }
      expect(f.tells(rid).length, `run ${k}: none on landing step either`).toBe(before);
      expect(f.turn().current(), `run ${k}: free after landing`).toBeNull();
      clean(f, `run ${k}`);
    }
  });
  it('callOff of one who waits unseen brings nobody up', () => {
    const f = build([white(9001, 0, 20, true)], at(0, 0, -1), battle()), a = f.a[0];
    expect(absent(a)).toBe(true);
    a.callOff(f.w.ctx());
    expect(absent(a)).toBe(true);
    expect(f.w.events('teleportCancelled')).toEqual([]);
  });
  it('a battle without a ground falls asleep: its open warning is gone in that step, and nothing begins while it sleeps', () => {
    const f = build([white(9001, 0, 18)], at(0, 0, 12), battle({}), true), a = f.a[0];
    f.wake();
    expect(untilTell(f, 9001)).toBe(true);
    // (a boss in his fight, as far as the runner asks)
    const far = at(-55, 0, -55);
    const boss = { id: 5001, kind: 'boss', faction: 'enemy', groupId: 99, pos: far, vel: at(0, 0, 0), yaw: 0, alive: () => false, hp: () => 100, maxHp: () => 100, awareness: () => 'alert', notice: () => {}, update: () => {}, bounds: () => box3(-55, 0, -55, -54, 2, -54), bossInfo: () => ({ name: 'boss', fortId: -1, engaged: true, phase: 1 }) } as unknown as Actor;
    f.w.sim.actors.push(boss);
    f.step();
    expect(f.b!.reports()[0].state).toBe('asleep');
    expect(['tell', 'gone', 'vanish']).not.toContain(a.debug().seq);
    expect(f.turn().current()).toBeNull();
    const n = f.tells().length;
    f.run(8);
    expect(f.tells().length).toBe(n);
    expect(f.hits(9001)).toBe(0);
    clean(f);
  });
  it.each([['with the step’s context', true, false], ['without one', false, false], ['with it, one who waits unseen', true, true], ['without it, one who waits unseen', false, true]] as const)('restart %s: whole, at its post, unaware, and the turn is free', (_name, withCtx, unseen) => {
    for (const when of ['tell', 'recover', 'dead']) {
      const f = build([white(9001, 0, 21, unseen)], at(0, 0, 12), battle()), a = f.a[0], post = at(0, 0, 21);
      f.wake();
      expect(untilTell(f, 9001), when).toBe(true);
      f.run(0.35);
      if (when === 'recover') expect(until(f, 'recover')).toBe(true);
      f.swipe(a, when === 'dead' ? 999 : 3);
      expect(a.hp()).toBeLessThan(a.maxHp());
      f.he = at(0, 0, -30); // (out of its circle)
      if (withCtx) a.restart(f.w.ctx());
      else a.restart();
      const check = (why: string) => {
        expect(a.hp(), why).toBe(a.maxHp());
        expect(a.isDead(), why).toBe(false);
        expect(a.awareness(), why).toBe('unaware');
        expect(distXZ(a.pos, post), why).toBeLessThan(0.05);
        expect(Math.abs(angleDiff(a.yaw, PI)), why).toBeLessThan(1e-6);
        expect(Math.hypot(a.vel.x, a.vel.z), why).toBe(0);
        expect(f.turn().current(), why).toBeNull();
        if (unseen) expect(absent(a), why).toBe(true);
        else expect(a.debug(), why).toMatchObject({ seq: 'none', presence: 1, react: 'none', meter: 0, lastKnown: null });
      };
      check(`${when}, at once`);
      f.run(1);
      check(`${when}, a second later`);
      f.he = at(0, 0, 12);
      const n = f.tells().length;
      expect(f.run(15, () => f.tells().length > n), `${when}: it fights again`).toBe(true);
      clean(f, when);
    }
  });
});

// ------------------------------------------------------------------------------------------------------------------ d
describe('d. `up`', () => {
  const risen = (f: Fight) => f.a.filter((a) => a.hp() > 0 && !absent(a)).length;
  it.each([1, 2])('three who wait unseen, at most %i up: his step on the ground calls so many, each fall the next; all of them count as living', (max) => {
    // (fails without heldDown: their circle raises all three at once)
    const f = build([white(9001, -5, 18, true), white(9002, 0, 20, true), white(9003, 5, 18, true)], at(0, 0, -2), battle({ ground: [GROUND], up: { max } }), true);
    f.run(2, () => expect(risen(f), 'he stands in their circle, outside the edge').toBe(0));
    f.he = at(0, 0, 8);
    let most = 0;
    const see = () => void (most = Math.max(most, risen(f)));
    f.run(3 * FIXED_DT, see);
    expect(risen(f)).toBe(max);
    f.run(6, see);
    const order: number[] = [];
    for (let fallen = 1; fallen <= 3; fallen++) {
      expect(f.run(10, () => (see(), f.a.some((a) => a.alive()))), 'one has a body').toBe(true);
      const one = f.a.find((a) => a.alive())!;
      order.push(one.id);
      expect(f.swipe(one, 999).killed).toBe(true);
      f.run(3 * FIXED_DT, see);
      expect(risen(f), `after ${fallen} fell`).toBe(Math.min(max, 3 - fallen));
      expect(f.b!.reports()[0].state).toBe(fallen < 3 ? 'fighting' : 'won');
    }
    line('d', `max ${max}: at most ${most} up, fallen in the order ${order.join(', ')}, ${f.w.events('ambush').length} cue`);
    expect(most).toBe(max);
    expect(f.w.events('ambush')).toHaveLength(1);
    clean(f);
  });
  it('a red who is up fills the only place: the white waits though he stands in its circle, and comes as the red falls', () => {
    const f = build([blade(7801, 0, 16), white(9001, 0, 20, true)], at(0, 0, 10), battle({ ground: [GROUND], up: { max: 1 } }), true), a = f.a[0];
    f.wake();
    f.run(5, () => expect(absent(a)).toBe(true));
    expect(f.w.events('ambush')).toEqual([]);
    expect(f.swipe(f.w.enemies[0], 999).killed).toBe(true);
    f.run(3 * FIXED_DT);
    expect(absent(a)).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------------------------ e
describe('e. the edge', () => {
  /** He runs to and fro along z = `z` for `secs`; when it was first not unaware (s), NaN: never. */
  const pass = (f: Fight, z: number, secs: number) => {
    let when = NaN;
    f.yaw = null;
    f.he.z = z;
    for (let k = 0; k < secs * 60 && Number.isNaN(when); k++) {
      f.he.x = clamp(f.w.player.pos.x, -3, 3);
      f.step(scriptedInput(['forward'], [], [], Math.floor(k / 40) % 2 ? PI / 2 : -PI / 2));
      if (f.a[0].awareness() !== 'unaware') when = (k + 1) / 60;
    }
    return when;
  };
  it('running in full view, behind its back, and past one who lies in wait: never noticed in 10 s; one step inside: noticed as ever', () => {
    const out: string[] = [];
    for (const [name, spec] of [['seen', guard(9001, 0, 8)], ['heard', guard(9001, 0, 4, { yaw: 0 })], ['in wait', white(9001, 0, 8)]] as const) {
      const control = pass(build([spec], at(0, 0, -1)), -1, 10), f = build([spec], at(0, 0, -1), battle());
      expect(control, `${name}: the control notices him`).toBeLessThan(4);
      expect(pass(f, -1, 10), name).toBeNaN();
      expect(f.a[0].debug().meter, name).toBe(0);
      const inside = pass(f, 0.3, 4);
      expect(inside, `${name}: inside`).toBeLessThan(4);
      out.push(`${name}: outside never, inside after ${inside.toFixed(2)} s, without a battle ${control.toFixed(2)} s`);
    }
    line('e', out.join('; '));
  });
  const SQUARE = box3(-8, 0, 0, 8, 0, 16);
  /** For 20 s he runs through the middle to the edge, 3 m out over it, and back, along one of 8 lines. */
  const lure = (k: number, won: boolean) => {
    const a = (k * PI) / 4, fx = Math.sin(a), fz = Math.cos(a), far = 8 / Math.max(Math.abs(fx), Math.abs(fz));
    const spot = (r: number) => at(fx * r, 0, 8 + fz * r);
    const f = build([white(9001 + k, 0, 8)], spot(5), battle({ ground: [SQUARE] })), h = f.a[0];
    if (won) setBattleWon(f.w.sim.physics, G, true);
    let r = 5, goal = far - 0.3, wait = 0, off = 0, across = 0, badLanding = 0, seen = 0;
    const inside = (q: Vec3) => onGround([SQUARE], q.x, q.z);
    f.wake();
    f.run(20, () => {
      if (!inside(h.pos)) off++;
      const to = h.debug().leapTo;
      if (to && !inside(to)) badLanding++;
      if (f.tells().length > seen) {
        seen = f.tells().length;
        if (!inside(f.w.player.pos)) across++;
      }
      if (Math.abs(goal - r) > 0.11) r += Math.sign(goal - r) * 0.1;
      else if (++wait > 60) [goal, wait] = [goal === far - 0.3 ? far + 3 : goal > far ? -3 : far - 0.3, 0];
      f.he = spot(r);
    });
    const points = f.arrivals().filter((e) => !inside(e.p.to as Vec3)).length;
    return { off, across, badLanding, points, arrivals: f.arrivals().length };
  };
  it('lured to the edge at 8 angles: no step, no arrival and no landing beyond it, and nothing begun at him outside', () => {
    // (fails without the edge in appearFilter, finalLanding and keepOnSide: the control, the same with the battle won, goes over it)
    const on = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => lure(k, false)), free = [0, 1, 2, 3].map((k) => lure(k, true));
    const sum = (q: typeof on, key: keyof (typeof on)[number]) => q.reduce((s, v) => s + v[key], 0);
    line('e', `lured: ${sum(on, 'arrivals')} arrivals, steps outside ${sum(on, 'off')} (won: ${sum(free, 'off')}), points outside ${sum(on, 'points')} (${sum(free, 'points')})`);
    expect(sum(on, 'arrivals')).toBeGreaterThan(8);
    expect(sum(free, 'off'), 'the control goes over it').toBeGreaterThan(0);
    on.forEach((v, k) => expect(v, `angle ${k * 45}`).toMatchObject({ off: 0, across: 0, badLanding: 0, points: 0 }));
  }, 30_000);
  it('put outside it walks straight back in and begins nothing on the way', () => {
    // (fails without comeIn: it stays out there)
    for (let k = 0; k < 4; k++) {
      const f = build([white(9001 + k, 0, 7)], at(0, 0, 4), battle()), h = f.a[0];
      f.wake();
      expect(f.run(20, () => f.tells().length > 0 && h.debug().seq === 'none'), `run ${k}: it fights`).toBe(true);
      Object.assign(h.pos, at((k % 2 ? 1 : -1) * (2 + k), 0, -1.5 - k * 0.5));
      (h as B).untilVanish = 0; // (it could begin at once)
      const n = f.w.log.length;
      const begun = () => f.w.log.slice(n).filter((e) => e.type === 'enemyTelegraph' || e.type === 'teleport').length;
      expect(f.run(4, () => {
        if (h.pos.z >= 0) return true;
        expect(begun(), `run ${k}`).toBe(0);
      }), `run ${k}: it is back`).toBe(true);
      const m = f.tells().length;
      expect(f.run(15, () => f.tells().length > m), `run ${k}: and fights on`).toBe(true);
    }
  });
  it('he steps out: a warning still open lands, then nothing begins and it stays inside; back in, it fights again', () => {
    const f = build([white(9001, 0, 8)], at(0, 0, 0.3), battle()), h = f.a[0];
    f.wake();
    expect(untilTell(f, 9001)).toBe(true);
    f.he = at(0, 0, -0.3);
    const n = f.tells().length, arrived = f.arrivals().length;
    f.run(1);
    expect(f.w.events('swipe', (p) => p.ownerId === 9001).length, 'the cut it had warned of').toBe(1);
    f.he = at(0, 0, -3);
    f.run(12, () => expect(h.pos.z).toBeGreaterThanOrEqual(0));
    expect(f.tells().length).toBe(n);
    expect(f.arrivals().length).toBe(arrived);
    f.he = at(0, 0, 5);
    expect(f.run(15, () => f.tells().length > n), 'back in').toBe(true);
    clean(f);
  });
});

// ------------------------------------------------------------------------------------------------------------------ f
/** From its next arrival or warning on: is it in his picture for the whole of the 0.5 s it takes to appear? */
const seenAppearing = (f: Fight, a: EnemyActor): boolean => {
  let all = f.shown(a);
  f.run(PHANTOM.appearTell - FIXED_DT, () => void (all &&= f.shown(a)));
  return all;
};
describe('f. standing by, and how a battle opens', () => {
  const S = 9003, post = at(0, 0, 20);
  const den = () => {
    const f = build([blade(7801, -2, 14), blade(7802, 3, 15), guard(S, post.x, post.z)], at(0, 0, 8), battle({ ground: [GROUND], standBy: [{ id: S, fallen: 1 }] }), true);
    f.wake();
    f.run(1);
    expect(standsBy(f.w.sim.physics, f.a[0])).toBe(true);
    return f;
  };
  it('10 s: at its post, turned to him, nothing begun', () => {
    // (fails without keepPost: it vanishes and asks for turns)
    const f = den(), a = f.a[0], t0 = f.w.sim.time;
    let away = 0, turned = 0;
    f.run(10, () => {
      f.he.x = Math.sin((f.w.sim.time - t0) * 0.4) * 5;
      away = Math.max(away, distXZ(a.pos, post));
      turned = Math.max(turned, Math.abs(angleDiff(a.yaw, yawToward(a.pos, f.w.player.pos))));
      expect(a.debug().seq).toBe('none');
      expect(a.canBeAssassinatedBy(f.w.player)).toBe(false);
    });
    line('f', `${away.toFixed(2)} m from its post, at most ${((turned * 180) / PI).toFixed(1)}° off him`);
    expect(away).toBeLessThanOrEqual(0.4);
    expect(turned).toBeLessThan(0.25);
    expect(f.tells(S)).toEqual([]);
    expect(f.tells().length, 'the others fight').toBeGreaterThan(0);
  });
  it.each([['let in as another falls', false], ['struck', true]] as const)('%s: it joins, and its first warning comes 0.5 s later or more, in his view', (_name, struck) => {
    const f = den(), a = f.a[0], hp = a.hp(), t0 = f.w.sim.time;
    if (struck) expect(f.swipe(a)).toMatchObject({ applied: false, damage: 0 });
    else expect(f.swipe(f.w.enemies[0], 999).killed).toBe(true);
    f.step();
    expect(standsBy(f.w.sim.physics, a)).toBe(false);
    expect(a.hp()).toBe(hp);
    expect(f.run(20, () => f.tells(S).length > 0), 'it fights').toBe(true);
    expect(f.tells(S)[0].time - t0).toBeGreaterThanOrEqual(0.5 - 1e-6);
    expect(seenAppearing(f, a)).toBe(true);
    clean(f);
  });
  it('an opening: nothing in the quiet, and the first turn is its own', () => {
    const f = build([blade(7801, 3, 17), white(9001, -2, 18)], at(0, 0, 10), battle({ ground: [GROUND], opening: { quiet: 1.5, first: 9001, alone: 6 } }), true);
    f.wake();
    const t0 = f.w.sim.time;
    f.run(1.4, () => expect(f.tells()).toEqual([]));
    expect(f.run(12, () => f.tells().length > 0)).toBe(true);
    line('f', `first warning ${(f.tells()[0].time - t0).toFixed(2)} s after it began`);
    expect(f.tells()[0].time - t0).toBeGreaterThanOrEqual(1.5 - 1e-6);
    expect(f.tells()[0].p.enemyId).toBe(9001);
    clean(f);
  });
});

// ------------------------------------------------------------------------------------------------------------------ g
describe('g. it rises, and strikes for the first time, in his view', () => {
  it.each([['with its circle', {}], ['called up', { up: { max: 1 } }]] as [string, Rules][])('%s: its post behind him or beside him, 4 ways he may look', (name, more) => {
    // (fails without searchInFrame in `rise`: it comes up at its post, behind his back)
    const field = box3(-20, 0, -20, 20, 0, 20);
    let behind = 0;
    for (let k = 0; k < 4; k++) {
      const yaw = (k * PI) / 2, f = build([white(9001 + k, 0, -9, true)], at(0, 0, 25), battle({ ground: [field], ...more }), true), a = f.a[0];
      f.yaw = yaw;
      expect(absent(a)).toBe(true);
      f.he = at(0, 0, 0);
      expect(f.run(0.2, () => f.arrivals().length > 0), `${k}: it rises`).toBe(true);
      if (!inPicture(f.w.ctx(), at(0, 1, -9))) behind++;
      expect(distXZ(a.pos, f.w.player.pos)).toBeGreaterThanOrEqual(PHANTOM.appearDistMin - 1e-6);
      expect(seenAppearing(f, a), `${k}: its rise`).toBe(true);
      expect(f.tells(), `${k}: a rise is no warning`).toEqual([]);
      expect(untilTell(f, a.id), `${k}: it strikes`).toBe(true);
      expect(seenAppearing(f, a), `${k}: its first strike`).toBe(true);
      clean(f);
    }
    line('g', `${name}: its post out of his view ${behind} of 4 times`);
    expect(behind).toBeGreaterThan(0);
  });

  it('a battle on a hunt ground with no quiet place is refused even though phantom is ready; a battle member white is not what refuses it', () => {
    const hunt = { id: 1, bounds: [{ x: -20, z: -20 }, { x: 20, z: -20 }, { x: 20, z: 30 }, { x: -20, z: 30 }], trails: [] };
    const hunter = spawn(9101, at(10, 0, 10), 0, 'phantom', { groupId: 99, ambush: { at: at(10, 0, 10), radius: 5, hunt: 1 } });
    const member = white(9001, 0, 8);
    const onHunt: Level = { ...flatLevel(), battles: battle({ ground: [GROUND] }), hunts: [hunt], spawns: { ...flatLevel().spawns, enemies: [member, hunter] } };
    const problems = battleProblems(onHunt);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/hunt 1/);
    // without the hunt, the battle's own white member causes no refusal
    const noHunt: Level = { ...flatLevel(), battles: battle({ ground: [GROUND] }), spawns: { ...flatLevel().spawns, enemies: [member] } };
    expect(battleProblems(noHunt)).toEqual([]);
  });
  it('the level check lets a phantom into a battle, and refuses an unseen white in standBy when up is set', () => {
    const mk = (spawns: EnemySpawn[], b: Battle[]): Level => ({ ...flatLevel(), battles: b, spawns: { ...flatLevel().spawns, enemies: spawns } });
    expect(battleProblems(mk([white(9001, 0, 8), white(9002, 4, 8, true)], battle({ ground: [GROUND], up: { max: 1 } })))).toEqual([]);
    const bad = battleProblems(mk([white(9001, 0, 8), white(9002, 4, 8, true)], battle({ ground: [GROUND], up: { max: 1 }, standBy: [{ id: 9002, fallen: 1 }] })));
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatch(/standBy 9002.*unseen.*up/);
    // without unseen (visible guard standing by), or without up, standBy is allowed
    expect(battleProblems(mk([white(9001, 0, 8), guard(9002, 4, 8)], battle({ ground: [GROUND], up: { max: 1 }, standBy: [{ id: 9002, fallen: 1 }] })))).toEqual([]);
    expect(battleProblems(mk([white(9001, 0, 8), white(9002, 4, 8, true)], battle({ ground: [GROUND], standBy: [{ id: 9002, fallen: 1 }] })))).toEqual([]);
  });

  it('per-battle search budget (Lead 5a1519e7): two battle whites never run an appear search on the same sim step', () => {
    const f = build([white(1, -6, 8), white(2, 6, 8)], at(0, 0, 8), battle({ ground: [GROUND] }));
    const [a, b] = f.a;
    let prevA = a.debug().searches, prevB = b.debug().searches, sameStep = 0;
    for (let k = 0; k < 30 * 60; k++) {
      // walk in a circle inside GROUND so both whites vanish and repeatedly refresh appear points
      const ang = k * 0.04;
      f.w.player.pos = at(Math.sin(ang) * 6, 0, 8 + Math.cos(ang) * 6);
      f.w.step();
      const curA = a.debug().searches, curB = b.debug().searches;
      if (curA > prevA && curB > prevB) sameStep++;
      prevA = curA;
      prevB = curB;
    }
    expect(a.debug().searches, 'first white searched').toBeGreaterThan(2);
    expect(b.debug().searches, 'second white searched').toBeGreaterThan(2);
    expect(sameStep, 'two battle whites searched on the same step').toBe(0);
    clean(f);
  });

  it('throttled strikeExistsAgainst (Lead 9117200e): due phase-out waits 1 step instead of wiping noStrikeT', () => {
    const f = build([guard(1, -6, 8), guard(2, 6, 8)], at(0, 12, 8), battle({ ground: [GROUND] }));
    const [a, b] = f.a;
    // Alert b, player at y=12 behind b with sinceSeen > trackGrace (lost sight -> :3017 path, no strike exists)
    b.notice(f.w.ctx(), at(0, 12, 8), 'group');
    (b as B).yaw = Math.PI / 2; // facing +X, away from player at x=0
    (b as B).lastKnown = at(6, 0, 8);
    let sawThrottle = false;
    let dueStep = -1;
    let phasedStep = -1;
    for (let k = 0; k < Math.ceil((PHANTOM_AI.perchPhaseOut * 2.5) / FIXED_DT); k++) {
      const bAny = b as B;
      bAny.sinceSeen = 1.0; // stay alert in lost-sight (:3012/:3017) past perchPhaseOut
      // On the exact step where b hits due, have `a` spend the battle's ticket for this step's ctx.time (sim.time + dt)
      if (!sawThrottle && bAny.noStrikeT >= PHANTOM_AI.perchPhaseOut - 1.5 * FIXED_DT) {
        // Test BOTH time conventions: Sim advances time before or after update; spend the ticket at the active step time
        const ctxNow = { ...f.w.ctx(), time: f.w.sim.time };
        (a as B).strikeExistsAgainst(ctxNow, f.he, true);
        expect((b as B).strikeExistsAgainst(ctxNow, f.he, true), 'throttled probe returns null').toBeNull();
        sawThrottle = true;
        dueStep = k;
      }
      f.step();
      if (sawThrottle && k === dueStep) {
        // Throttled on due step: b must NOT have phased out yet AND must NOT have wiped noStrikeT to 0
        expect(b.debug().seq, 'waited on throttled due step').toBe('none');
        expect((b as B).noStrikeT, 'noStrikeT not wiped on throttled step').toBeGreaterThanOrEqual(PHANTOM_AI.perchPhaseOut - 1e-6);
      }
      if (b.debug().seq === 'vanish' || b.debug().seq === 'gone') {
        phasedStep = k;
        break;
      }
    }
    expect(sawThrottle, 'collided on b due step').toBe(true);
    expect(phasedStep - dueStep, 'phased out on the very next step (1 step after throttled due)').toBe(1);
  });
});

// ------------------------------------------------------------------------------------------------------------------ h
describe('h. returns in his view', () => {
  it('20 returns after its first strike, 4 ways he may look: each place is chosen in his view, and each warning opens and stays there', () => {
    // (fails where only the first strike is held to his view: the others come up behind his back)
    const f = build([white(9001, 0, 18)], at(0, 0, 12), battle()), a = f.a[0];
    f.wake();
    expect(untilTell(f, a.id), 'its first strike').toBe(true);
    f.run(1); // (its cut is over)
    let chosen = 0;
    for (let n = 1; n <= 20; n++) {
      f.yaw = ((n % 4) * PI) / 2;
      const came = f.arrivals(a.id).length, warned = f.tells(a.id).length;
      let place = a.debug().appearAt, picks = 0;
      expect(f.run(15, () => {
        // (the place its vanish began with is an ordinary one, out of his view; the one it comes back at is chosen while it is gone)
        const d = a.debug(), q = d.appearAt;
        if (d.seq === 'gone' && q && (!place || distXZ(place, q) > 1e-6)) {
          picks++;
          expect(distXZ(a.pos, q), `return ${n}: it waits at its place`).toBeLessThan(1e-6);
          expect(f.shown(a), `return ${n}: its place as it is chosen`).toBe(true);
        }
        place = q;
        return f.tells(a.id).length > warned;
      }), `return ${n}: it strikes`).toBe(true);
      expect(f.arrivals(a.id).length, `return ${n}: by its portal`).toBe(came + 1);
      expect(picks, `return ${n}: a place chosen while it was gone`).toBeGreaterThan(0);
      expect(seenAppearing(f, a), `return ${n}: its warning`).toBe(true);
      chosen += picks;
      f.run(0.5); // (its cut is over: he may turn)
    }
    line('h', `20 returns in his view, ${chosen} places chosen`);
    clean(f);
  }, 30_000);

  it('he faces a wall, no place in his view is free: it looks there first, then comes from behind him all the same', () => {
    // (fails where only the first strike looks in his view: `noneInView` is never set; without the fallback it never comes)
    const he = at(0, 0, 12), wall = solid(box3(-15, 0, he.z + 1.5, 15, 8, he.z + 2));
    const f = build([white(9001, 0, 6)], he, battle(), false, [wall]), a = f.a[0], none = () => (a as B).noneInView as number;
    f.yaw = PI; // (its first strike: he looks away from the wall)
    f.wake();
    expect(untilTell(f, a.id), 'its first strike').toBe(true);
    expect(seenAppearing(f, a), 'its first strike is in his view').toBe(true);
    expect(none(), 'so far there was always a place in his view').toBe(-Infinity);
    f.run(0.5);
    f.yaw = 0;
    for (let n = 1; n <= 3; n++) {
      const came = f.arrivals(a.id).length;
      expect(untilTell(f, a.id), `return ${n}: it still strikes`).toBe(true);
      const tell = f.tells(a.id).at(-1)!, to = f.arrivals(a.id).at(-1)!.p.to as Vec3;
      expect(f.arrivals(a.id).length, `return ${n}: by its portal`).toBe(came + 1);
      expect(none(), `return ${n}: his view was searched just before, and had no place`).toBeGreaterThanOrEqual(tell.time - 1e-6);
      expect(f.shown(a), `return ${n}: out of his view`).toBe(false);
      expect(to.z, `return ${n}: behind him`).toBeLessThan(he.z);
      expect(distXZ(to, he)).toBeGreaterThanOrEqual(PHANTOM.appearDistMin - 1e-6);
      f.run(1);
    }
    clean(f);
  });

  it('two whites for 25 s, he walks and turns: never two searches in one step, both come back again and again', () => {
    const f = build([white(9001, -4, 18), white(9002, 4, 18)], at(0, 0, 15), battle()), [a, b] = f.a, p = f.w.player;
    // (a camera behind him, as in the game: without one searchInFrame finds nothing, and its cost would not be in the time below)
    (p as B).camera = () => ({ pos: at(p.pos.x - Math.sin(p.yaw) * 4, p.pos.y + 2.6, p.pos.z - Math.cos(p.yaw) * 4), yaw: p.yaw });
    f.wake();
    let [wasA, wasB] = [a.debug().searches, b.debug().searches], sameStep = 0, worst = 0;
    for (let k = 0; k < 25 * 60; k++) {
      f.he = at(Math.sin(k * 0.01) * 3, 0, 12 + Math.cos(k * 0.01) * 3);
      f.yaw = k * 0.013;
      const t0 = performance.now();
      f.step();
      worst = Math.max(worst, performance.now() - t0);
      const nowA = a.debug().searches, nowB = b.debug().searches;
      if (nowA > wasA && nowB > wasB) sameStep++;
      [wasA, wasB] = [nowA, nowB];
    }
    const came = [a, b].map((e) => f.arrivals(e.id).length);
    line('h', `two whites, 25 s: ${came.join(' + ')} arrivals, ${wasA} + ${wasB} searches, worst step ${worst.toFixed(2)} ms`);
    expect(sameStep, 'two searches in one step').toBe(0);
    expect(Math.min(...came), 'both come back again and again').toBeGreaterThanOrEqual(3);
    clean(f);
  }, 30_000);
  // (outside a battle nothing of this acts: section a, step for step)
});

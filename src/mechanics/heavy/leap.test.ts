// THE BLUE KNIGHT's LEAP between the platforms of a stairless tower (HEAVY_LEAP; a battle whose level data names `leaps`): up and down one
// platform at a time, no warning, no blow, no turn, never onto the player, never left in the air; and nothing of it for any other heavy.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, box3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { setCompanyWaits, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { HEAVY } from '../shared/tuning';
import type { WayPlanner } from '../shared/wayOnFoot';
import { H, HEAVY_AI, HEAVY_LEAP, R, type BattleLeap, type HeavyActor } from './heavy';
import { alertOn, at, flatLevel, setup, solid, spawn } from './testkit';

type World = ReturnType<typeof setup>;
type Phase = 'windup' | 'flight' | 'land';
const G = 78, ID = 8001, PI = Math.PI;
const GROUND = box3(-30, 0, -30, 30, 0, 30);

/** Three platforms of 3.5 m on one another, ledges 3.5 m deep; the marks are on the -z side. */
const TOWER: [number, number][] = [[10, 3.5], [6.5, 7], [3, 10.5]];
const LEAPS: BattleLeap[] = [
  { low: at(0, 0, -11.5), high: at(0, 3.5, -8.75) },
  { low: at(0, 3.5, -8), high: at(0, 7, -5.25) },
  { low: at(0, 7, -4.5), high: at(0, 10.5, -1.75) },
];
const up = (p: Vec3): Vec3 => ({ ...p, y: p.y + 0.002 });
const line = (row: string, text: string) => console.log(`[heavy leap] ${row}: ${text}`);
const leapOf = (h: HeavyActor) => (h as unknown as { leap: { phase: Phase; t: number; to: Vec3 } | null }).leap;
const phaseOf = (h: HeavyActor): Phase | null => leapOf(h)?.phase ?? null;

interface Setting { extra?: Box3[]; tower?: [number, number][]; leaps?: BattleLeap[]; ground?: Box3; battle?: 'his' | 'none' | 'other' }
/** One knight at `post`, alert to a player who is heard wherever he is, kept on his `spot` and unhurt. */
function scene(post: Vec3, spot: Vec3, o: Setting = {}, alert = true) {
  const tower = o.tower ?? TOWER, whose = o.battle ?? 'his';
  const level: Level = flatLevel(tower.map(([half, y]) => solid(box3(-half, 0, -half, half, y, half))));
  for (const b of o.extra ?? []) level.solids.push(solid(b));
  if (whose !== 'none') level.battles = [{ groupId: whose === 'his' ? G : 79, gap: 0.4, ground: [whose === 'his' ? o.ground ?? GROUND : box3(42, 0, 42, 58, 0, 58)], leaps: o.leaps ?? LEAPS } as Battle];
  const s = spawn(ID, up(post), 0, 'heavy', { groupId: G });
  level.spawns = { ...level.spawns, enemies: [s] };
  const w = setup([s], up(spot), level, 0), h = w.heavies[0], p = w.player;
  p.stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 60 });
  const f = {
    w, h, spot: up(spot),
    pin(): void {
      Object.assign(p.pos, f.spot);
      Object.assign(p.vel, at(0, 0, 0));
      p.health.hp = p.health.max;
    },
    /** Until `each` returns true (then true), or for `secs`. */
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
        w.step();
        f.pin();
        if (each() === true) return true;
      }
      return false;
    },
    /** The player through these points at 14 m/s. */
    glide(points: Vec3[], each: () => void = () => {}): void {
      for (const q of points) {
        const a = { ...f.spot }, n = Math.max(1, Math.ceil(Math.hypot(q.x - a.x, q.y - a.y, q.z - a.z) / (14 * FIXED_DT)));
        for (let i = 1; i <= n; i++) {
          f.spot = at(a.x + ((q.x - a.x) * i) / n, a.y + ((q.y - a.y) * i) / n, a.z + ((q.z - a.z) * i) / n);
          f.run(FIXED_DT, each);
        }
      }
    },
    hit: (kind: 'swipe' | 'shuriken', damage: number, poiseDamage: number) => deliverHit(w.ctx(), h, makeHit(p, h, { kind, damage, poiseDamage, knockback: 0 })),
    /** On until he is `secs` into his flight. */
    airborne: (secs = 0.2) => f.run(10, () => phaseOf(h) === 'flight' && leapOf(h)!.t >= secs - 1e-9),
  };
  f.run(FIXED_DT);
  if (alert) alertOn(w, h as never);
  return f;
}
const turnOf = (w: World) => squadFor(w.sim.physics, G).turn?.current() ?? null;
const tells = (w: World) => w.events('enemyTelegraph', (p) => p.enemyId === ID);
/** He stands on something, and his body is in nothing. */
function standsFree(w: World, h: HeavyActor, why = ''): void {
  expect(h.view().grounded, `${why} grounded`).toBe(true);
  expect(w.sim.physics.isFree(bodyBox({ pos: { ...h.pos, y: h.pos.y + 0.03 }, radius: R, height: H - 0.05 })), `${why} in no solid`).toBe(true);
  expect(w.sim.physics.isFree(bodyBox({ pos: { ...h.pos, y: h.pos.y - 0.06 }, radius: R, height: 0.05 })), `${why} something under him`).toBe(false);
}

// An independent standBy.on fixture, not a prescription for where a season starts its siege.
describe('tower standBy.on', () => {
  const post = at(0, 10.5, 1.5), rim = at(0, 10.5, -2.5), below = at(0, 7, -4.5);
  const floor = box3(-3, 10.5, -3, 3, 10.5, 3);
  function tower(hold = true, mate?: number) {
    const s = spawn(ID, up(post), PI, 'heavy', { groupId: G });
    const level = flatLevel(TOWER.map(([r, y]) => solid(box3(-r, 0, -r, r, y, r))));
    level.spawns.enemies = [s];
    if (mate) level.spawns.enemies.push(spawn(mate, up(at(2, 10.5, 0)), PI, 'blade', { groupId: G }));
    level.battles = [{ groupId: G, gap: 0.4, ground: [GROUND], leaps: LEAPS,
      ...(hold ? { standBy: [{ id: ID, on: [floor], also: mate ? [mate] : undefined }] } : {}) }];
    const w = setup(level.spawns.enemies, up(below), level), h = w.heavies[0], p = w.player, runner = new Battles(level);
    const view = p.view.bind(p);
    const step = (q: Vec3, hanging = false) => {
      Object.assign(p.pos, up(q));
      Object.assign(p.vel, at(0, 0, 0));
      p.health.hp = p.health.max;
      p.view = hanging ? () => ({ ...view(), grounded: false, anim: 'ledgeHang' }) : view;
      w.step();
      runner.step(w.ctx());
    };
    step(below);
    alertOn(w, h as never);
    runner.step(w.ctx());
    const waits = () => standsBy(w.sim.physics, h);
    return { w, h, step, waits };
  }

  it('holds through a climb and a hang; joins on the first grounded step, then gives half a second', () => {
    const { w, h, step, waits } = tower();
    for (let i = 0; i < 600; i++) {
      step(i < 300 ? below : rim, i >= 300);
      expect(waits()).toBe(true);
      expect(distXZ(h.pos, post)).toBeLessThan(0.001);
      expect(phaseOf(h)).toBeNull();
    }
    expect(tells(w)).toEqual([]);
    step(rim);
    expect(waits()).toBe(false);
    const stood = w.sim.time;
    for (let i = 0; i < 480 && !tells(w).length; i++) step(rim);
    expect(tells(w)[0]?.time).toBeGreaterThanOrEqual(stood + 0.5 - 1e-6);
  });

  it('joins when struck from below and comes down without waiting for feet on top', () => {
    const { w, h, step, waits } = tower();
    for (let i = 0; i < 120; i++) step(below);
    expect(waits()).toBe(true);
    expect(deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'shuriken', damage: 5, knockback: 0 })).deflected).toBe(true);
    expect(waits()).toBe(false);
    for (let i = 0; i < 480 && phaseOf(h) !== 'land'; i++) step(below);
    expect(phaseOf(h)).toBe('land');
    expect(h.pos.y).toBeCloseTo(below.y, 1);
  });

  it('joins when the red named in also is struck while the player is still below', () => {
    const { w, step, waits } = tower(true, 8002);
    const red = w.enemies[1];
    expect(waits()).toBe(true);
    deliverHit(w.ctx(), red, makeHit(w.player, red, { kind: 'shuriken', damage: 5, knockback: 0 }));
    step(below);
    expect(waits()).toBe(false);
  });

  it('once released, takes the same steps down as a knight without standBy', () => {
    const held = tower(), plain = tower(false);
    expect(held.waits()).toBe(true);
    // The ordinary knight raises his sword on alert; the one already on guard
    // does not repeat that flourish. Release him as the other's flourish ends.
    const warm = Math.round(HEAVY_AI.alertFlourish / FIXED_DT);
    for (let i = 0; i < warm; i++) {
      const q = i === warm - 1 ? rim : below;
      plain.step(q);
      held.step(q);
    }
    expect(held.waits()).toBe(false);
    const frame = (h: HeavyActor) => [h.pos.x, h.pos.y, h.pos.z, h.yaw, h.view().anim, phaseOf(h)];
    for (let i = 0; i < 180; i++) {
      held.step(below);
      plain.step(below);
      expect(frame(held.h), `step ${i}`).toEqual(frame(plain.h));
    }
    expect(held.h.pos.y).toBeCloseTo(below.y, 1);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 1
describe('1. each step of the tower, up and down', () => {
  const rows = LEAPS.flatMap((l, k) => [
    { name: `up step ${k + 1}`, from: l.low, mark: l.high },
    { name: `down step ${k + 1}`, from: l.high, mark: l.low },
  ]);
  it.each(rows)('$name: a crouch of 1 s, on the mark, no warning, no turn, and no attack for 0.8 s', ({ name, from, mark }) => {
    // (the player stands near enough to be struck at once)
    const f = scene(from, { ...mark, x: 2.5 }), { w, h } = f;
    let crouched = NaN, flew = NaN, landed = NaN, turn = false;
    const anims = new Set<string>();
    f.run(8, () => {
      const phase = phaseOf(h), now = w.sim.time - FIXED_DT;
      if (phase === 'windup' && Number.isNaN(crouched)) crouched = now;
      if (phase === 'flight' && Number.isNaN(flew)) flew = now;
      if (phase) (turn ||= turnOf(w) === ID), anims.add(`${phase} ${h.view().anim}`);
      if (phase !== 'land') return false;
      landed = now;
      return true;
    });
    expect(landed, 'he lands').not.toBeNaN();
    expect(flew - crouched).toBeGreaterThanOrEqual(1 - 1e-6);
    expect(landed - flew).toBeCloseTo(HEAVY_LEAP.flight, 1);
    expect(distXZ(h.pos, mark)).toBeLessThan(0.3);
    expect(Math.abs(h.pos.y - mark.y)).toBeLessThan(0.3);
    expect(tells(w), 'no warning').toEqual([]);
    expect(turn, 'no turn').toBe(false);
    for (const a of ['windup crouch', 'flight jump', 'flight fall', 'land land']) expect([...anims]).toContain(a);
    f.run(6, () => tells(w).length > 0);
    expect(tells(w).length, 'then he fights').toBeGreaterThan(0);
    expect(tells(w)[0].time - landed).toBeGreaterThanOrEqual(HEAVY_LEAP.postAttackHold - 1e-6);
    line('1', `${name}: crouch ${(flew - crouched).toFixed(2)} s, flight ${(landed - flew).toFixed(2)} s, first warning ${(tells(w)[0].time - landed).toFixed(2)} s after the landing`);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 2
it('2. the player on the top, the knight on the ground: under way within 4 s, on the top within 12 s', () => {
  const post = at(3, 0, -19), f = scene(post, at(0, 10.5, 0.5)), { w, h } = f, t0 = w.sim.time;
  let under = NaN, top = NaN;
  f.run(14, () => {
    if (Number.isNaN(under) && distXZ(h.pos, post) > 0.5) under = w.sim.time - t0;
    if (h.pos.y > 10.2 && h.view().grounded) top = w.sim.time - t0;
    return !Number.isNaN(top);
  });
  line('2', `under way after ${under.toFixed(2)} s, on the top after ${top.toFixed(2)} s`);
  expect(under).toBeLessThanOrEqual(4);
  expect(top).toBeLessThanOrEqual(12);
}, 60_000);

describe('a separate perch is not a terrace', () => {
  const post = LEAPS[2].high, ground = box3(-40, 0, -40, 40, 0, 40);
  it.each([2.7, 3.5])('comes to the foot of a %s m ledge 30 m away and holds outside plunge range', (height) => {
    const spot = at(0, height, -30), edge = -28;
    const { h, w, run } = scene(post, spot, { ground, extra: [box3(-3, 0, -32, 3, height, edge)] });
    const start = w.sim.time;
    let moving = Infinity, arrived = Infinity, nearest = Infinity;
    run(20, () => {
      if (distXZ(h.pos, post) > 0.5) moving = Math.min(moving, w.sim.time - start);
      nearest = Math.min(nearest, distXZ(h.pos, spot));
      if (h.pos.z - edge <= 3) arrived = Math.min(arrived, w.sim.time - start);
    });
    const distance = distXZ(h.pos, spot);
    line('foot', `${height} m: moving ${moving.toFixed(2)} s, arrived ${arrived.toFixed(2)} s; cannot strike: ${distance.toFixed(2)} m from player, ${(h.pos.z - edge).toFixed(2)} m from foot`);
    expect(moving).toBeLessThanOrEqual(4);
    expect(arrived).toBeLessThanOrEqual(20);
    expect(nearest).toBeGreaterThanOrEqual(HEAVY_AI.plungeClear);
    expect(distance).toBeLessThanOrEqual(HEAVY_AI.plungeClear + 0.5);
    expect(h.pos.y).toBeCloseTo(0, 1);
    expect(Math.abs(angleDiff(h.yaw, yawToward(h.pos, spot)))).toBeLessThan(0.1);
    expect(tells(w)).toEqual([]);
    standsFree(w, h);
  });

  it.each([['landing', 5], ['west stair', 8]] as const)('walks up the %s and warns within four seconds of reaching the player', (name, count) => {
    const spot = at(0, count * 0.3, -30);
    const steps = Array.from({ length: count }, (_, i) => box3(-2, 0, -32, 2, (i + 1) * 0.3, -29.25 + (count - i - 1) * 0.75));
    const { h, w, run } = scene(post, spot, { ground, extra: steps });
    const start = w.sim.time;
    let arrived = Infinity, moving = Infinity;
    run(24, () => {
      if (distXZ(h.pos, post) > 0.5) moving = Math.min(moving, w.sim.time - start);
      if (distXZ(h.pos, spot) <= 3 && Math.abs(h.pos.y - spot.y) <= HEAVY_AI.overhead) arrived = Math.min(arrived, w.sim.time - start);
      // He can telegraph a thrust from farther away and close the last metre during it.
      return Number.isFinite(arrived) && tells(w).length > 0;
    });
    const warned = (tells(w)[0]?.time ?? Infinity) - start;
    line('foot', `${name}: moving ${moving.toFixed(2)} s, beside him ${arrived.toFixed(2)} s, first warning ${warned.toFixed(2)} s`);
    expect(moving).toBeLessThanOrEqual(4);
    expect(arrived).toBeLessThanOrEqual(20);
    expect(Math.abs(warned - arrived)).toBeLessThanOrEqual(4);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 3
it('3. the player stands on the mark above him and throws: within 6 s he lands beside him along the rim, 2 m off at the least', () => {
  const mark = LEAPS[0].high, f = scene(at(0, 0, -16), mark), { w, h } = f, t0 = w.sim.time;
  let k = 0;
  const landed = f.run(6, () => {
    if (++k % 30 === 0) f.hit('shuriken', 6, 4);
    return phaseOf(h) === 'land';
  });
  line('3', `landed after ${(w.sim.time - t0).toFixed(2)} s, ${distXZ(h.pos, w.player.pos).toFixed(2)} m from him`);
  expect(landed).toBe(true);
  expect(Math.abs(h.pos.y - mark.y)).toBeLessThan(0.3);
  expect(Math.abs(h.pos.z - mark.z), 'along the rim').toBeLessThan(0.3);
  expect(distXZ(h.pos, w.player.pos)).toBeGreaterThanOrEqual(HEAVY_LEAP.playerClear - 1e-6);
}, 60_000);

// ------------------------------------------------------------------------------------------------------------------ 4
it('4. a minute of a player who hops between two platforms: he keeps coming, and gets to him', () => {
  const low = at(3, 3.502, -8.2), high = at(3, 7.002, -4.8);
  const f = scene(at(-3, 3.5, -8), at(3, 7, -4.8)), { w, h } = f, t0 = w.sim.time;
  let was = { ...h.pos }, idle = 0, worst = 0, leaps = 0, last: Phase | null = null;
  const reached: number[] = [];
  const each = () => {
    const near = distXZ(h.pos, w.player.pos) <= HEAVY_AI.closeRange + 0.4 && Math.abs(h.pos.y - w.player.pos.y) <= HEAVY_AI.overhead;
    const comes = distXZ(was, h.pos) / FIXED_DT >= 0.3 || leapOf(h) !== null;
    idle = near || comes ? 0 : idle + FIXED_DT;
    worst = Math.max(worst, idle);
    if (near) reached.push(w.sim.time - t0);
    const phase = phaseOf(h);
    if (phase === 'flight' && last !== 'flight') leaps++;
    last = phase;
    was = { ...h.pos };
    // (he is to outlive the minute, and the player's place is his own)
    h.health.hp = h.health.max;
  };
  for (let k = 0; w.sim.time - t0 < 60; k++) {
    f.run(10, each);
    f.glide(k % 2 ? [at(3, 8.5, -7), high] : [at(3, 8, -7), low], each);
  }
  const first = [0, 30].map((from) => (reached.find((t) => t >= from) ?? Infinity) - from);
  line('4', `${leaps} leaps; longest without coming ${worst.toFixed(2)} s; at him ${first.map((t) => t.toFixed(1)).join(' / ')} s into each half minute`);
  expect(leaps).toBeGreaterThanOrEqual(2);
  expect(worst).toBeLessThanOrEqual(4);
  for (const t of first) expect(t).toBeLessThanOrEqual(20);
}, 60_000);

it('4b. player drops from top to middle platform and returns within 3 s: knight stays on or returns to top, never 4 s without coming or attacking', () => {
  const top = at(0, 10.502, 0), mid = at(3, 7.002, -4.8);
  const f = scene(at(-2, 10.5, 0), top), { w, h } = f;
  let was = { ...h.pos }, idle = 0, worst = 0;
  const each = () => {
    const near = distXZ(h.pos, w.player.pos) <= HEAVY_AI.closeRange + 0.4 && Math.abs(h.pos.y - w.player.pos.y) <= HEAVY_AI.overhead;
    const comes = distXZ(was, h.pos) / FIXED_DT >= 0.3 || leapOf(h) !== null || !!h.view().telegraph;
    idle = near || comes ? 0 : idle + FIXED_DT;
    worst = Math.max(worst, idle);
    was = { ...h.pos };
    h.health.hp = h.health.max;
  };
  f.run(2, each);
  // Player drops to middle platform, stays briefly, and returns to top within 3 s
  f.glide([at(3, 11.5, -3), mid], each);
  f.run(1.5, each);
  f.glide([at(3, 11.5, -3), top], each);
  // Knight must be on the top (or back on it) and never > 4 s without coming or attacking
  f.run(10, each);
  expect(h.pos.y, 'knight is on top platform').toBeGreaterThan(10.0);
  expect(worst, 'never 4 s without coming or attacking').toBeLessThanOrEqual(4);
}, 60_000);

// ------------------------------------------------------------------------------------------------------------------ 5
describe('5. struck in the air', () => {
  const leaping = () => {
    const f = scene(LEAPS[0].low, at(4, 3.5, -8.75));
    expect(f.airborne()).toBe(true);
    return f;
  };
  it('blade and star cost him health from the front too, and he lands as he would', () => {
    const f = leaping(), { h } = f;
    for (const kind of ['swipe', 'shuriken'] as const) {
      const hp = h.hp(), poise = h.poise, r = f.hit(kind, 10, 8);
      expect(r.applied, kind).toBe(true);
      expect(h.hp(), kind).toBeLessThan(hp);
      expect(h.poise, kind).toBeLessThan(poise);
      expect([phaseOf(h), h.debug().action], kind).toEqual(['flight', 'none']);
    }
    expect(f.run(1, () => phaseOf(h) === 'land')).toBe(true);
    expect(h.debug().action).toBe('none');
    expect(distXZ(h.pos, LEAPS[0].high)).toBeLessThan(0.3);
  });
  it('his poise broken in the air: no stagger there, and the stagger as he lands', () => {
    const f = leaping(), { h } = f;
    expect(f.hit('swipe', 10, HEAVY.poise + 10).applied).toBe(true);
    let steps = 0;
    const down = f.run(1, () => {
      if (phaseOf(h) !== 'flight') return true;
      steps++;
      expect(h.debug().action).toBe('none');
      expect(h.view().anim).not.toBe('stagger');
      return false;
    });
    expect(down).toBe(true);
    expect(steps, 'he flew on').toBeGreaterThan(5);
    expect([h.debug().action, h.view().anim, h.view().grounded]).toEqual(['stagger', 'stagger', true]);
    expect(distXZ(h.pos, LEAPS[0].high)).toBeLessThan(0.3);
    f.run(HEAVY.staggerTime + 0.1);
    expect(h.debug().action, 'and it ends like any other').not.toBe('stagger');
    expect(h.poise).toBeGreaterThan(0);
  });
  it.each([0.05, 0.2, 0.35, 0.5])('killed %s s into the flight: he falls to the ground and is dead once', (secs) => {
    const f = scene(LEAPS[0].low, at(4, 3.5, -8.75)), { w, h } = f;
    expect(f.airborne(secs)).toBe(true);
    const y = h.pos.y;
    expect(f.hit('swipe', 9999, 8).killed).toBe(true);
    expect([h.alive(), leapOf(h)]).toEqual([false, null]);
    let top = -Infinity;
    f.run(3, () => void (top = Math.max(top, h.pos.y)));
    expect(top, 'he rises no further').toBeLessThanOrEqual(y + 0.01);
    standsFree(w, h);
    expect(f.hit('swipe', 10, 8).applied).toBe(false);
    expect(w.events('hit', (p) => p.targetId === ID && p.killed === true)).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 6
describe('6. taken out of a leap', () => {
  const POST = at(2, 0, -14);
  const leaping = (secs: number) => {
    const f = scene(POST, at(4, 3.5, -8.75));
    expect(f.airborne(secs)).toBe(true);
    f.hit('swipe', 10, HEAVY.poise + 10); // (hurt, and owed a stagger)
    return f;
  };
  it('restart: behind his door, whole and unaware', () => {
    const { w, h, run } = leaping(0.25);
    h.restart(w.ctx());
    expect([distXZ(h.pos, POST), h.hp(), h.poise, h.awareness(), h.debug().action, leapOf(h)]).toEqual([0, HEAVY.hp, HEAVY.poise, 'unaware', 'none', null]);
    run(2 * FIXED_DT);
    expect(distXZ(h.pos, POST)).toBeLessThan(0.05);
    expect(h.debug().action, 'no stagger is left over').toBe('none');
    standsFree(w, h);
  });
  it('standDown with restore: at his post at once, whole', () => {
    const { w, h } = leaping(0.25);
    h.standDown(w.ctx(), { restore: true });
    expect([h.hp(), h.poise, h.awareness(), h.debug().action, leapOf(h)]).toEqual([HEAVY.hp, HEAVY.poise, 'unaware', 'none', null]);
    expect(distXZ(h.pos, POST)).toBeLessThan(1e-9);
    standsFree(w, h);
  });
  it.each([0.02, 0.1, 0.2, 0.3, 0.4, 0.5])('callOff %s s into the flight: on the ground, in no wall, free to act', (secs) => {
    const { w, h, run } = leaping(secs);
    h.callOff(w.ctx());
    expect([leapOf(h), h.debug().action, h.poise]).toEqual([null, 'none', HEAVY.poise]);
    standsFree(w, h, 'at once');
    const y = h.pos.y;
    run(FIXED_DT);
    expect(Math.abs(h.pos.y - y), 'he falls no further').toBeLessThan(0.1);
    expect(h.debug().action).toBe('none');
  });
});

// ------------------------------------------------------------------------------------------------------------------ 7
describe('7. where he does not leap', () => {
  const never = (f: ReturnType<typeof scene>, secs = 8, each: () => void = () => {}) => {
    const leapt = f.run(secs, () => (each(), leapOf(f.h) !== null));
    expect(leapt).toBe(false);
    expect(f.h.pos.y).toBeLessThan(0.3);
  };
  /** The first platform 3.5 m up, and the wall of the next one `deep` m behind its rim. */
  const ledge = (deep: number) => scene(at(0, 0, -14), at(4, 3.5, -10 + deep / 2), { tower: [[10, 3.5], [10 - deep, 7]], leaps: [{ low: at(0, 0, -11.5), high: at(0, 3.5, -10 + deep / 2) }] });
  it('a ledge of 2.0 or 2.4 m: never; one of 2.5 m: he does', () => {
    never(ledge(2));
    never(ledge(2.4));
    const f = ledge(2.5);
    expect(f.run(8, () => phaseOf(f.h) === 'land')).toBe(true);
  }, 60_000);
  it("the player outside the battle's ground", () => {
    never(scene(at(0, 0, -14), at(4, 3.5, -8.75), { ground: box3(-30, 0, -30, 30, 0, -10.2) }));
  }, 60_000);
  it('the player on his own level, jumping', () => {
    const f = scene(at(0, 0, -14), at(5, 0, -14));
    let k = 0;
    never(f, 8, () => void (f.spot = at(5, 0.002 + 3 * Math.abs(Math.sin((++k * PI) / 45)), -14)));
  }, 60_000);
  it.each(['none', 'other'] as const)('outside a battle of his own (%s)', (battle) => {
    never(scene(at(0, 0, -14), at(4, 3.5, -8.75), { battle }));
  }, 60_000);
  it('a battle that names no leaps', () => {
    never(scene(at(0, 0, -14), at(4, 3.5, -8.75), { leaps: [] }));
  }, 60_000);
  it('there is a way on foot: he takes it', () => {
    const f = scene(at(0, 0, -16), at(0, 3.5, -8.75));
    const planner: WayPlanner = { path: () => [at(-14, 0, -14), at(-14, 1.2, 0), at(-12, 2.4, 0), at(-9, 3.5, 0)] };
    f.h.wayPlanner = () => planner;
    never(f, 3);
    expect(f.h.pos.x, 'on that way').toBeLessThan(-3);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 8
it('8. three heavies outside a battle: a fight of 15 s is the same step for step', () => {
  // (the hash is for the owner: the same row on the old heavy.ts must print the same one)
  const hash = (battles?: Battle[]) => {
    const spawns = [spawn(8001, at(-3, 0, 8), PI), spawn(8002, at(0, 0, 10), PI), spawn(8003, at(3, 0, 9), PI)];
    const level: Level = { ...flatLevel(), ...(battles ? { battles } : {}) };
    level.spawns = { ...level.spawns, enemies: spawns };
    const w = setup(spawns, at(0, 0, 0), level);
    let v = 2166136261 >>> 0, read = 0;
    const mix = (s: string) => {
      for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 16777619) >>> 0;
    };
    w.step();
    for (const h of w.heavies) h.notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let k = 0; k < 900; k++) {
      const p = w.player, t = k / 60, foe = w.heavies[Math.floor(t / 5) % 3], d = distXZ(p.pos, foe.pos), to = yawToward(p.pos, foe.pos);
      p.health.hp = p.health.max;
      const yaw = d > 6 || (d > 2.4 && t % 6 < 3) ? to : d < 1.6 ? to + PI : to + PI / 2;
      w.step(scriptedInput(['forward'], k % 200 === 150 ? ['dodge'] : [], [], yaw));
      if (k % 23 === 0 && distXZ(p.pos, foe.pos) < 3) deliverHit(w.ctx(), foe, makeHit(p, foe, { kind: 'swipe', damage: 8, knockback: 0 }));
      for (const h of w.heavies) {
        if (h.hp() < 60) h.health.hp = h.health.max;
        mix(`${h.pos.x},${h.pos.y},${h.pos.z},${h.yaw},${h.hp()},${h.poise},${h.awareness()};`);
      }
      for (; read < w.log.length; read++) mix(`${w.log[read].type}@${w.log[read].time}${JSON.stringify(w.log[read].p)}`);
    }
    return { hash: v.toString(16), tells: w.events('enemyTelegraph').length };
  };
  const off = hash(), far = hash([{ groupId: 79, gap: 0.4, ground: [box3(42, 0, 42, 58, 0, 58)], leaps: LEAPS } as Battle]);
  line('8', `no battle ${off.hash}, another's ${far.hash}; ${off.tells} attacks`);
  expect(off.tells, 'it was a fight').toBeGreaterThan(0);
  expect(far).toEqual(off);
}, 60_000);

// ------------------------------------------------------------------------------------------------------------------ 9
describe('9. his entrance up the platforms', () => {
  const FROM = at(0, 0, -16), TO = at(0, 10.5, 0), AWAY = at(25, 0, 25);
  const start = () => {
    const f = scene(at(0, 0, -18), AWAY, {}, false);
    return { ...f, secs: f.h.enter(f.w.ctx(), FROM, TO) };
  };
  const ready = (w: World, h: HeavyActor, why = '') => {
    const v = h.view();
    expect(h.untargetableNow(), why).toBe(false);
    expect([v.anim, v.awareness, h.hp(), h.poise, h.debug().action], why).toEqual(['idle', 'alert', HEAVY.hp, HEAVY.poise, 'none']);
    expect(distXZ(h.pos, TO), why).toBeLessThan(0.06);
    expect(Math.abs(h.pos.y - TO.y), why).toBeLessThan(0.05);
    standsFree(w, h, why);
  };
  it('summer: three flights and two runs in 1.7 s, then guard up at the last landing, identical after skip or retry', () => {
    // As on the summer tower, the two landings are about 3.1 and 2.4 m from the next take-off.
    const marks = LEAPS.map(({ low, high }, i) => {
      const x = [-3, 0, -2.3][i];
      return { low: { ...low, x }, high: { ...high, x } };
    });
    const from = marks[0].low, top = marks[2].high;
    const watch = (mode: 'watch' | 'skip' | 'retry') => {
      const { w, h, run } = scene(FROM, AWAY, { leaps: marks }, false);
      setCompanyWaits(w.sim.physics, ID, true);
      if (mode === 'retry') {
        h.enter(w.ctx(), from, top);
        run(0.85);
        h.restart(w.ctx());
        run(2 * FIXED_DT); // first ordinary step places him back at his post
        expect(distXZ(h.pos, FROM)).toBeLessThan(0.05);
        standsFree(w, h);
      }
      expect(h.enter(w.ctx(), from, top)).toBeCloseTo(2.1);
      for (let i = 1; i <= 126; i++) {
        const old = { ...h.pos };
        run(FIXED_DT);
        expect(turnOf(w)).not.toBe(ID);
        expect(distXZ(h.pos, w.player.pos)).toBeGreaterThan(6);
        expect(distXZ(old, h.pos), `no snap at ${i}`).toBeLessThan(0.17);
        if (mode === 'skip' && i === 51) {
          h.skipEnter(w.ctx());
          break;
        }
        if ([1, 43, 85].includes(i)) expect(h.view().anim).toBe('jump');
        if ([18, 60, 102].includes(i)) {
          standsFree(w, h);
          expect(distXZ(h.pos, marks[(i - 18) / 42].high)).toBeLessThan(0.01);
        }
        if (i === 102) {
          expect(h.view().anim).toBe('alerted');
          expect(h.view().yaw).toBeCloseTo(yawToward(top, AWAY));
        }
      }
      expect(h.untargetableNow()).toBe(false);
      run(0.5);
      expect(tells(w)).toEqual([]);
      expect(w.events('hit')).toEqual([]);
      expect(distXZ(h.pos, top)).toBeLessThan(0.01);
      standsFree(w, h);
      const { pos, yaw, anim, guard, hp } = h.view();
      return { pos, yaw, anim, guard, hp };
    };
    const done = watch('watch');
    expect(watch('skip')).toEqual(done);
    expect(watch('retry')).toEqual(done);
  });
  it('a 10 m terrace takes longer than summer’s short run, never faster than 8 m/s', () => {
    const a = { low: at(-5, 0, -11.5), high: at(-5, 3.5, -8.75) };
    const b = { low: at(5, 3.5, -8.75), high: at(5, 7, -5.25) };
    const { w, h, run } = scene(FROM, AWAY, { leaps: [a, b] }, false);
    expect(h.enter(w.ctx(), a.low, b.high)).toBeCloseTo(0.3 + 10 / 8 + 0.3 + 0.4);
    run(0.3);
    let last = a.high;
    run(10 / 8, () => {
      expect(distXZ(last, h.pos)).toBeLessThanOrEqual(8 * FIXED_DT + 1e-6);
      last = { ...h.pos };
    });
    expect(distXZ(h.pos, b.low)).toBeLessThan(0.01);
  });
  it.each(['near', 'below'])('after control returns: 1.5 s grace even in reach; a full crouch on every fighting leap (player %s)', (where) => {
    const f = scene(FROM, at(2.5, 0, -11.5)), { w, h } = f;
    const b = new Battles(w.ctx().level);
    b.step(w.ctx());
    b.holdEntrance(w.ctx(), G);
    f.run(h.enter(w.ctx(), LEAPS[0].low, LEAPS[2].high));
    b.releaseEntrance(w.ctx(), G);
    if (where === 'near') {
      // Start in range immediately AFTER release, bypassing the runner's initial clear space.
      f.spot = up({ ...LEAPS[2].high, x: 1.8 });
      f.pin();
    }
    const control = w.sim.time, crouches: number[] = [], flights: number[] = [];
    let prev: Phase | null = null;
    f.run(20, () => {
      b.step(w.ctx());
      const phase = phaseOf(h);
      if (phase !== prev && phase === 'windup') crouches.push(w.sim.time);
      if (phase !== prev && phase === 'flight') flights.push(w.sim.time);
      prev = phase;
      return tells(w).length > 0;
    });
    expect(flights).toHaveLength(where === 'near' ? 0 : 3);
    for (const [i, start] of flights.entries()) expect(start - crouches[i]).toBeCloseTo(1, 6);
    expect(tells(w).length).toBeGreaterThan(0);
    expect(tells(w)[0].time - control).toBeGreaterThanOrEqual(1.5 - 1e-6);
    line('9', `${where}: ${flights.length} fighting leaps, first warning ${(tells(w)[0].time - control).toFixed(2)} s after release`);
  }, 60_000);
  it('he leaps up all three, harmless and unharmed, in the time it says', () => {
    const { w, h, run, hit, secs } = start(), anims = new Set<string>();
    line('9', `${secs.toFixed(2)} s from the ground to the top`);
    const all = Math.floor(secs / FIXED_DT) - 1;
    let high = 0;
    for (let i = 0; i < all; i++) {
      expect([h.untargetableNow(), h.view().telegraph, h.debug().action], `step ${i}`).toEqual([true, undefined, 'none']);
      if (i % 20 === 0) expect(hit('swipe', 40, 55).applied, `step ${i}`).toBe(false);
      run(FIXED_DT);
      anims.add(h.view().anim);
      high = Math.max(high, h.pos.y);
    }
    run(4 * FIXED_DT, () => !h.untargetableNow());
    ready(w, h);
    expect(high).toBeGreaterThan(TO.y + 1);
    for (const a of ['walk', 'crouch', 'jump', 'fall']) expect([...anims]).toContain(a);
    expect(tells(w)).toEqual([]);
  });
  it('skipped at any moment he stands at its end, ready', () => {
    for (const share of [0, 0.1, 0.3, 0.45, 0.6, 0.8, 0.95]) {
      const { w, h, run, secs } = start();
      run(secs * share);
      h.skipEnter(w.ctx());
      ready(w, h, `after ${share} of it`);
    }
  });
  it('restart in the middle of it: at his post', () => {
    const { w, h, run, secs } = start();
    run(secs / 2);
    h.restart(w.ctx());
    run(2 * FIXED_DT);
    expect(distXZ(h.pos, at(0, 0, -18))).toBeLessThan(0.05);
    standsFree(w, h);
  });
});

describe('leap and leash side by side', () => {
  it('in a battle he leaps beyond his own guardLeash and is never touched by the leash rule; outside a battle, struck from beyond his leash, he comes and never leaps', () => {
    // 1. In a battle: post at (0, 0, -18), player on top platform (0, 10.5, 0) — 18 m > guardLeash (14 m)
    const fb = scene(at(0, 0, -18), at(0, 10.5, 0));
    expect(fb.run(12, () => fb.h.pos.y > 10 && fb.h.view().grounded)).toBe(true);
    // Still fighting on top (not pulled back by leash) and struck there
    fb.h.receiveHit({ attackerId: fb.w.player.id, kind: 'shuriken', damage: 2, knockback: at(0, 0, 0), pos: { ...fb.h.pos }, heavy: false }, fb.w.ctx());
    fb.run(2);
    expect(fb.h.pos.y, 'stays on top platform, untouched by leash').toBeGreaterThan(10);
    expect(distXZ(fb.h.pos, at(0, 0, -18)), 'remains beyond guardLeash on battle ground').toBeGreaterThan(14);

    // 2. Outside a battle: struck from 18 m (> guardLeash 14 m) — stretches leash to come, and NEVER leaps
    const fo = scene(at(0, 0, -18), at(18, 0, -18), { battle: 'none' }, false);
    let leapt = false;
    fo.h.receiveHit({ attackerId: fo.w.player.id, kind: 'shuriken', damage: 2, knockback: at(0, 0, 0), pos: { ...fo.h.pos }, heavy: false }, fo.w.ctx());
    fo.run(6, () => { if (leapOf(fo.h) !== null) leapt = true; });
    expect(leapt, 'heavy outside a battle never leaps').toBe(false);
    expect(distXZ(fo.h.pos, fo.w.player.pos), 'outside battle he stretched his leash and came').toBeLessThan(10);
  }, 30_000);
});

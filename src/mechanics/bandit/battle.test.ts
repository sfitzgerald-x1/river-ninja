// THE BANDIT AND THE LIEUTENANT IN A BATTLE (Level.battles): the shared turn, the places near the player and the ring, callOff, the edge of their
// ground, standing by, being put back, walking in and breaking. Real bandits, lieutenants, reds and archers; the player is the stub, put on his spot
// before every step and whole. What anybody begins is read from the published telegraphs, where he stands from his position. The level check is not
// asked here (BATTLE_READY has neither class yet; for a MEMBER of a battle nothing they use asks that list).
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type CharacterView, type EnemySpawn, type InputState, type Level, type NinjaClass, type Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { angleDiff, box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { ArcherActor } from '../archer/archer';
import { arena, at, factory, flatLevel, solid } from '../archer/testkit';
import { NinjaActor, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { onGround, setStandsBy } from '../shared/battle';
import { BERSERK_RESPECT } from '../shared/berserkRespect';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { yawToward } from '../shared/targeting';
import { BANDIT_AI, BanditActor } from './bandit';
import { flatLevel as campGround, setup as kingWorld, spawn as kingSpawn } from './kingkit';
import { LieutenantActor } from './lieutenant';

const PI = Math.PI, G = 78, GAP = 0.4, DT = FIXED_DT;
/** The ground of most rows: outside is z < 0. */
const GROUND = box3(-14, 0, 0, 14, 0, 28);
const HALL = box3(-25, 0, -25, 25, 0, 25);
const make = (cls: NinjaClass) => (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: at(x, 0, z), yaw: PI, groupId: G, ...extra });
const bandit = make('bandit'), lieutenant = make('lieutenant'), red = make('blade'), archer = make('archer');
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
interface Options {
  solids?: Solid[];
  level?: Partial<Level>;
  /** The battle's own clock too (enemies/battle.ts). */
  runner?: boolean;
}
const line = (row: string, text: string) => console.log(`[bandit battle] ${row}: ${text}`);

/** `rules` null: a level without battles of theirs (the controls). */
function build(enemies: EnemySpawn[], he: Vec3, rules: Rules | null = { ground: [GROUND] }, o: Options = {}) {
  const level: Level = { ...flatLevel(o.solids), ...o.level, ...(rules ? { battles: [{ groupId: G, gap: GAP, ...rules }] } : {}) };
  level.spawns = { ...level.spawns, enemies };
  const w = arena(enemies, he, { level, player: 'stub' });
  const b = o.runner ? new Battles(level) : null;
  const health = (w.player as unknown as { health: { hp: number; max: number; invuln: number } }).health;
  const f = {
    w, he: { ...he },
    men: () => w.enemies.filter((e): e is BanditActor => e instanceof BanditActor),
    by: (id: number) => w.enemies.find((e) => e.id === id)!,
    squad: () => squadFor(w.sim.physics, G),
    turn: () => squadFor(w.sim.physics, G).turn!,
    /** Who waits, and who has a place near him. */
    inner: () => squadFor(w.sim.physics, G).turn as unknown as { waiters: Map<number, unknown>; places: Map<number, unknown> },
    step(input: InputState = emptyInput()): void {
      health.hp = health.max;
      health.invuln = 0;
      Object.assign(w.player.pos, f.he);
      w.step(input);
      b?.step(w.ctx());
    },
    /** `each` may end it by returning true. */
    run(secs: number, each: () => boolean | void = () => {}, input?: () => InputState): boolean {
      for (let k = 0; k < Math.round(secs * 60); k++) {
        f.step(input?.());
        if (each() === true) return true;
      }
      return false;
    },
    tells: (id?: number, kind?: string) => w.events('enemyTelegraph', (p) => (id === undefined || p.enemyId === id) && (kind === undefined || p.kind === kind)),
    cuts: (id: number) => w.events('swipe', (p) => p.ownerId === id),
    hits: (id?: number) => w.events('hit', (p) => p.targetId === w.player.id && (id === undefined || p.attackerId === id)),
    swipe: (e: EnemyActor, damage = 10, knockback = 0) => deliverHit(w.ctx(), e, makeHit(w.player, e, { kind: 'swipe', damage, knockback })),
    star: (e: EnemyActor) => deliverHit(w.ctx(), e, { ...makeHit(w.player, e, { kind: 'shuriken', damage: 1, knockback: 3 }), thrownFrom: { ...w.player.pos, y: w.player.pos.y + 1.1 } }),
  };
  f.step(); // (everybody is placed)
  return f;
}
type Fight = ReturnType<typeof build>;

const act = (e: EnemyActor): string => (e instanceof BanditActor ? e.debug().action : e instanceof NinjaActor ? e.debug().action : e instanceof ArcherActor ? e.debug().shot : 'none');
/** In a warning or a cut. */
const strikes = (e: EnemyActor): boolean => e.alive() && ['windup', 'active', 'strike', 'throwWindup', 'draw', 'jab', 'jabStrike'].includes(act(e));
/** Until this one warns (of `kind`); fails if he does not. */
function untilTell(f: Fight, id: number, kind?: string, secs = 40): void {
  const n = f.tells(id, kind).length;
  expect(f.run(secs, () => f.tells(id, kind).length > n), `${id} warns${kind ? ` of a ${kind}` : ''}`).toBe(true);
}

// ------------------------------------------------------------------------------------------------------------------ 1, 2
/** Four bandits, the lieutenant and a red round him. */
const crowd = () => {
  const f = build([bandit(8001, -5, 16), bandit(8002, 5, 16), bandit(8003, -3, 19), bandit(8004, 3, 19), lieutenant(8005, 0, 20), red(8006, 7, 20)], at(0, 0, 11), { ground: [GROUND] }, { runner: true });
  f.w.alertAll();
  return f;
};
describe('1. one warning at a time', () => {
  it('four bandits, the lieutenant and a red, 30 s: never two at once, the gap after each, and everyone has his turns', () => {
    // (fails without turn.ask in openStrike: two at once, `clashes`; without settleTurn: `overran`; with `ask` before his own conditions: turns that nobody uses)
    const f = crowd(), owner = new Map<number, number>();
    f.w.sim.events.on('throw', (e) => void owner.set(e.projectileId, e.ownerId));
    /** (a red's shuriken belongs to his turn until it is past him) */
    const flies = (e: EnemyActor) => f.w.sim.projectiles.some((q) => {
      const v = q.view(), p = f.w.player.pos;
      return owner.get(q.id) === e.id && q.alive() && !v.stuck && (p.x - v.pos.x) * v.vel.x + (p.z - v.pos.z) * v.vel.z > 0;
    });
    let most = 0, busyAt = -Infinity, told = 0;
    const gaps: number[] = [];
    f.run(30, () => {
      const tells = f.tells();
      if (tells.length > told && busyAt > -Infinity) gaps.push(tells[told].time - busyAt);
      told = tells.length;
      const live = f.w.enemies.filter((e) => strikes(e) || flies(e)).length;
      most = Math.max(most, live);
      if (live) busyAt = f.w.sim.time;
    });
    const begun = f.w.enemies.map((e) => f.tells(e.id).length), stats = f.turn().stats;
    line('1', `at most ${most} at once; begun ${JSON.stringify(begun)}; shortest gap ${Math.min(...gaps).toFixed(2)} s; ${JSON.stringify(stats)}`);
    expect(most).toBe(1);
    expect(gaps.length).toBeGreaterThan(5);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(GAP - 2 * DT);
    expect(stats).toMatchObject({ overran: 0, clashes: 0 });
    for (const [i, n] of begun.entries()) expect(n, `${f.w.enemies[i].id} has begun something`).toBeGreaterThan(0);
  }, 60_000);
});
describe('2. no hit without its warning', () => {
  it('every hit on him belongs to a warning of the same enemy that ran its full length', () => {
    // (fails if a swing opens without its enemyTelegraph, or if a warning is cut short to fit a turn)
    const f = crowd();
    f.run(30);
    const hits = f.hits();
    let shortest = Infinity;
    for (const h of hits) {
      const told = f.tells(h.p.attackerId as number).filter((t) => t.time <= h.time);
      expect(told.length, `${h.p.attackerId as number} had warned`).toBeGreaterThan(0);
      const last = told[told.length - 1], lag = h.time - last.time - (last.p.duration as number);
      shortest = Math.min(shortest, lag);
      expect(lag, 'its full length').toBeGreaterThanOrEqual(-2 * DT);
      if (f.by(h.p.attackerId as number) instanceof BanditActor) expect(lag, 'and it is that one').toBeLessThanOrEqual(0.3);
    }
    line('2', `${hits.length} hits, the earliest ${shortest.toFixed(3)} s after its warning's end`);
    expect(hits.length, 'they do strike him').toBeGreaterThan(5);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 3
describe('3. at most four press him', () => {
  it('seven of them, he stands still: never more than four within 6 m, the others at 8 to 12 m, and the places change hands', () => {
    // (fails without askPlace: all seven close in; without holdsRing: whoever has no place stands anywhere)
    const ring = [0, 1, 2, 3, 4, 5].map((k) => bandit(8011 + k, Math.sin((k * PI) / 3) * 13, Math.cos((k * PI) / 3) * 13, { yaw: (k * PI) / 3 + PI }));
    const f = build([...ring, lieutenant(8017, 7, 14)], at(0, 0, 0), { ground: [HALL], pressing: { max: 4, within: 6 } });
    f.w.alertAll();
    let most = 0, near = Infinity, far = 0, watched = 0, changed = NaN;
    const without = new Map<number, number>(), pressed = new Set<number>();
    f.run(40, () => {
      const close = f.w.enemies.filter((e) => distXZ(e.pos, f.w.player.pos) < 6);
      most = Math.max(most, close.length);
      for (const e of close) pressed.add(e.id);
      if (Number.isNaN(changed) && pressed.size > 4) changed = f.w.sim.time;
      for (const e of f.w.enemies) {
        const s = f.inner().places.has(e.id) ? 0 : (without.get(e.id) ?? 0) + DT;
        without.set(e.id, s);
        if (s < 4) continue; // (he has had the time to get there)
        const d = distXZ(e.pos, f.w.player.pos);
        near = Math.min(near, d);
        far = Math.max(far, d);
        watched++;
      }
    });
    line('3', `at most ${most} within 6 m; the others ${near.toFixed(2)} to ${far.toFixed(2)} m off (${watched} looks); a fifth one pressed after ${changed.toFixed(1)} s, ${pressed.size} of 7 in 40 s`);
    expect(most).toBeLessThanOrEqual(4);
    expect(most, 'and they do press him').toBeGreaterThan(1);
    expect(watched).toBeGreaterThan(0);
    expect(near).toBeGreaterThanOrEqual(BANDIT_AI.ringMin - 0.3);
    expect(far).toBeLessThanOrEqual(BANDIT_AI.ringMax + 0.3);
    expect(changed).toBeLessThanOrEqual(20);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 4
const alone = (cls: 'bandit' | 'lieutenant') => {
  const f = build([(cls === 'bandit' ? bandit : lieutenant)(8021, 0, 14)], at(0, 0, 9));
  f.w.alertAll();
  return { f, a: f.by(8021) as BanditActor };
};
const SWINGS = [['bandit', 'slash'], ['lieutenant', 'slash'], ['lieutenant', 'sweep']] as const;
describe('4. called off', () => {
  it.each(SWINGS)("the %s's %s in the middle of its warning: over in that call, no hit, the turn free; a second call changes nothing", (cls, kind) => {
    // (fails without callOff's abortSwing: the cut falls; without its settleTurn: the turn is free only a step later)
    const { f, a } = alone(cls);
    untilTell(f, a.id, kind);
    f.run(0.25);
    expect(act(a)).toBe('windup');
    expect(f.turn().current()).toBe(a.id);
    const cuts = f.cuts(a.id).length, hits = f.hits().length;
    a.callOff(f.w.ctx());
    expect(act(a)).toBe('none');
    expect(a.view().telegraph).toBeUndefined();
    expect(a.view().comboIndex, 'no reaping swing any more').toBe(0);
    expect(f.turn().current(), 'free in that very call').toBeNull();
    expect(f.squad().melee.has(a.id)).toBe(false);
    const all = () => JSON.stringify([a.debug(), a.view(), f.turn().stats, f.w.log.length, f.squad().melee.size]);
    const before = all();
    a.callOff(f.w.ctx());
    expect(all()).toBe(before);
    f.run(0.8); // (shorter than the gap and his next warning)
    line('4', `${cls} ${kind}: ${f.cuts(a.id).length - cuts} cuts and ${f.hits().length - hits} hits after it`);
    expect(f.cuts(a.id)).toHaveLength(cuts);
    expect(f.hits()).toHaveLength(hits);
  });
  it.each(SWINGS)("the %s's %s already falling: it lands all the same, and the turn is his until then", (cls, kind) => {
    // (fails if callOff aborts an 'active' swing)
    const { f, a } = alone(cls);
    untilTell(f, a.id, kind);
    f.he = at(0, 0, 5); // (out of its reach until it falls: the hit must come after the call)
    const hits = f.hits().length;
    expect(f.run(1.5, () => act(a) === 'active'), 'it falls').toBe(true);
    a.callOff(f.w.ctx());
    expect(act(a)).toBe('active');
    expect(f.turn().current()).toBe(a.id);
    const yaw = a.view().yaw;
    f.he = at(a.pos.x + Math.sin(yaw) * 1.2, 0, a.pos.z + Math.cos(yaw) * 1.2);
    f.run(0.3);
    expect(f.hits().length, 'it lands').toBeGreaterThan(hits);
    expect(f.turn().current()).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------------------------ 5
describe('5. broken off', () => {
  type Blow = (f: Fight, a: BanditActor) => { applied: boolean };
  const BLOWS: [string, Blow][] = [
    ['a cut', (f, a) => f.swipe(a, 5)],
    ['a knockdown', (f, a) => deliverHit(f.w.ctx(), a, makeHit(f.w.player, a, { kind: 'legSweep', damage: 5, knockback: 2 }))],
    ['a finisher', (f, a) => {
      a.health.hp = 1; // (wounded: with the streak's mark he may be finished in his warning)
      return deliverHit(f.w.ctx(), a, { ...makeHit(f.w.player, a, { kind: 'finisher', damage: 99, knockback: 0 }), finisherTier3: true } as ReturnType<typeof makeHit>);
    }],
    ['his death', (f, a) => f.swipe(a, 999)],
  ];
  it.each(BLOWS)('%s in the warning: the turn is free within a step', (what, blow) => {
    // (fails without settleTurn: the turn is held until `latest`, `overran`)
    const { f, a } = alone('bandit');
    untilTell(f, a.id);
    f.run(0.1);
    expect(f.turn().current()).toBe(a.id);
    expect(blow(f, a).applied).toBe(true);
    f.step();
    line('5', `${what}: ${a.alive() ? act(a) : 'dead'}, the turn ${f.turn().current() ?? 'free'}`);
    expect(f.turn().current()).toBeNull();
    f.run(1);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });
});

// ------------------------------------------------------------------------------------------------------------------ 6
describe('6. the edge, both ways', () => {
  it.each([['in plain sight', 6, PI], ['loud', 3, 0]] as const)('%s and outside for 10 s, a mate shouting: nobody notices him; the control without a battle does', (how, z, yaw) => {
    // (fails without `apart` in hears (loud), and in notice / relay (the shout); canSee asks it itself)
    const spawns = () => [bandit(8031, -1.5, z, { yaw }), lieutenant(8032, 1.5, z, { yaw })];
    const runs = () => scriptedInput(['forward']);
    const noticed = (f: Fight, secs: number) => f.run(secs, () => f.w.enemies.some((e) => e.awareness() !== 'unaware'), runs);
    expect(noticed(build(spawns(), at(0, 0, -1), null), 5), 'the control: no battle').toBe(true);
    const f = build(spawns(), at(0, 0, -1));
    expect(noticed(f, 10)).toBe(false);
    f.squad().share({ ...f.w.player.pos }, f.w.sim.time, 3);
    f.w.alertAll();
    for (const m of f.men()) m.relay(f.w.ctx(), { ...f.w.player.pos }, f.w.sim.time);
    expect(noticed(f, 1), 'nor by a shout').toBe(false);
    for (const why of ['noise', 'hit'] as const) {
      for (const m of f.men()) m.notice(f.w.ctx(), { ...f.w.player.pos }, why);
      expect(noticed(f, 0.5), `nor by word of a ${why}`).toBe(false);
    }
    f.he = at(0, 0, 0.5);
    expect(noticed(f, 5), 'inside').toBe(true);
    line('6', `${how}: unnoticed outside for 11 s, noticed inside`);
  });
  it('chased, thrown at, shoved and slipping from stars for 30 s: none of them ever leaves the ground; without a battle they do', () => {
    // (fails without keepOnSide in update (a shove), and without steer.closed / barred they press against it all the time)
    const SMALL = box3(-6, 0, 0, 6, 0, 12);
    const harried = (rules: Rules | null) => {
      const f = build([bandit(8041, -2, 8), bandit(8042, 2, 8), lieutenant(8043, 0, 10)], at(0, 0, 4), rules);
      f.w.alertAll();
      let off = 0, k = 0, went = 0;
      const was = new Map(f.men().map((m) => [m.id, { ...m.pos }]));
      f.run(30, () => {
        const t = ++k / 60, men = f.men();
        f.he = at(Math.sin(t * 0.9) * 5.5, 0, 6 + Math.sin(t * 0.5) * 7);
        for (const m of men) m.health.hp = m.health.max;
        if (k % 25 === 0) f.star(men[(k / 25) % 3]);
        if (k % 110 === 0) f.swipe(men[(k / 110) % 3], 1, 12);
        for (const m of men) {
          if (!onGround([SMALL], m.pos.x, m.pos.z)) off++;
          went += distXZ(m.pos, was.get(m.id)!);
          was.set(m.id, { ...m.pos });
        }
      });
      return { off, went, evaded: f.men().reduce((n, m) => n + (m.starGuard?.n ?? 0), 0), begun: f.tells().length };
    };
    const held = harried({ ground: [SMALL] }), free = harried(null);
    line('6', `steps outside ${held.off} (no battle ${free.off}); they went ${held.went.toFixed(0)} m, evaded ${held.evaded} stars, began ${held.begun}`);
    expect(free.off, 'the control').toBeGreaterThan(0);
    expect(held.off).toBe(0);
    expect(held.went).toBeGreaterThan(20);
    expect(held.evaded).toBeGreaterThan(0);
  }, 60_000);
  it.each(['bandit', 'lieutenant'] as const)('he steps out under the open warning of a %s: it is finished, and nothing else begins until he is back', (cls) => {
    // (fails without `silent` in openStrike and `looksAfter`: the next swing is begun at the edge)
    const f = build([(cls === 'bandit' ? bandit : lieutenant)(8051, 0, 5)], at(0, 0, 0.4));
    f.w.alertAll();
    untilTell(f, 8051);
    f.run(0.2);
    f.he = at(0, 0, -0.4);
    const n = f.tells().length, cuts = f.cuts(8051).length;
    f.run(10);
    line('6', `stepped out under a ${cls}'s warning: ${f.cuts(8051).length - cuts} cut, ${f.tells().length - n} new warnings`);
    expect(f.cuts(8051)).toHaveLength(cuts + 1);
    expect(f.tells()).toHaveLength(n);
    f.he = at(0, 0, 0.4);
    f.w.alertAll();
    expect(f.run(12, () => f.tells().length > n), 'back in').toBe(true);
  });
  it('put outside with the player out there too, he walks straight back in by his own steps, and begins nothing', () => {
    // (fails without comeIn: he stands out there and looks after the player)
    const f = build([bandit(8055, 0, 22)], at(6, 0, 27)), a = f.by(8055);
    f.w.alertAll();
    f.run(0.6);
    Object.assign(a.pos, at(0, 0, 32));
    f.he = at(6, 0, 30);
    const n = f.tells().length;
    let was = { ...a.pos }, longest = 0;
    expect(f.run(2, () => {
      longest = Math.max(longest, distXZ(a.pos, was));
      was = { ...a.pos };
      expect(f.tells()).toHaveLength(n);
      return onGround([GROUND], a.pos.x, a.pos.z);
    }), 'he is back').toBe(true);
    expect(longest, 'no jump').toBeLessThan(0.3);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 7
describe('7. standing by', () => {
  it.each(['bandit', 'lieutenant'] as const)('a %s, 10 s: at his post, his eyes on him, nothing begun; let in, he joins', (cls) => {
    // (fails without keepPost: he comes; without `keeps` in askPlace: he takes up a place near him)
    const f = build([(cls === 'bandit' ? bandit : lieutenant)(8061, 6, 18), bandit(8062, -4, 14)], at(0, 0, 9)), s = f.by(8061), post = { ...s.pos };
    setStandsBy(f.w.sim.physics, s.id, true);
    f.w.alertAll();
    let away = 0, asked = 0;
    f.run(10, () => {
      away = Math.max(away, distXZ(s.pos, post));
      if (f.inner().waiters.has(s.id) || f.inner().places.has(s.id)) asked++;
    });
    const off = Math.abs(angleDiff(s.view().yaw, yawToward(s.pos, f.w.player.pos)));
    line('7', `${cls}: ${away.toFixed(2)} m from his post at most, ${off.toFixed(2)} rad off him; the other began ${f.tells(8062).length}`);
    expect(f.tells(s.id)).toHaveLength(0);
    expect(asked, 'no place, no turn asked for').toBe(0);
    expect(f.tells(8062).length, 'the other fights').toBeGreaterThan(0);
    expect(away).toBeLessThanOrEqual(0.5);
    expect(off).toBeLessThan(0.2);
    setStandsBy(f.w.sim.physics, s.id, false);
    expect(f.run(20, () => f.tells(s.id).length > 0), 'then he fights').toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 8
describe('8. put back', () => {
  it('in the middle of a fight all are retired and fresh ones come under the same ids: whole, at their posts, unaware; alerted, they fight', () => {
    // (fails without turn.drop in retire: the old one's turn, place and wait are the fresh one's)
    const spawns = [bandit(8071, -4, 16), bandit(8072, 4, 16), bandit(8073, 0, 18), lieutenant(8074, 0, 21)];
    const f = build(spawns, at(0, 0, 11), { ground: [GROUND], pressing: { max: 4, within: 6 } });
    f.w.alertAll();
    f.run(4);
    for (const m of f.men()) f.swipe(m, 5);
    expect(f.run(20, () => f.men().some((m) => act(m) === 'windup')), 'one warns').toBe(true);
    f.run(0.1);
    const old = f.men();
    for (const m of old) m.retire(f.w.ctx());
    const { waiters, places } = f.inner();
    expect(f.turn().current()).toBeNull();
    expect([waiters.size, places.size, f.squad().members.size, f.squad().melee.size], 'nothing left behind').toEqual([0, 0, 0, 0]);
    f.w.sim.actors = f.w.sim.actors.filter((a) => !(old as unknown[]).includes(a));
    const fresh = spawns.map((s) => factory(s, f.w.sim.level, { shuriken: f.w.kit.shuriken }));
    f.w.enemies.splice(0, f.w.enemies.length, ...fresh);
    for (const e of fresh) f.w.sim.add(e);
    f.he = at(0, 0, -40);
    f.run(1);
    for (const [i, e] of f.men().entries()) {
      expect(e.awareness()).toBe('unaware');
      expect(e.hp()).toBe(e.maxHp());
      expect(distXZ(e.pos, spawns[i].pos)).toBeLessThan(0.5);
    }
    f.he = at(0, 0, 11);
    f.step(); // (so far in one step looks like a respawn to them)
    f.w.alertAll();
    const n = f.tells().length;
    f.run(20);
    const begun = f.men().map((e) => f.tells(e.id).filter((t) => f.tells().indexOf(t) >= n).length);
    line('8', `the fresh ones began ${JSON.stringify(begun)} in 20 s; ${JSON.stringify(f.turn().stats)}`);
    expect(begun.reduce((a, b) => a + b, 0)).toBeGreaterThan(3);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 9
describe('9. arriving', () => {
  it('four and the lieutenant walk in through a gap from outside: all there within 8 s, one struck on the way too, and no warning before its time', () => {
    // (fails without `arriving` in step: comeIn takes each only over the edge; without `quietTo` in silent: a warning at once)
    const walls = [solid(box3(-14, 0, -0.8, -1.8, 3, -0.4)), solid(box3(1.8, 0, -0.8, 14, 3, -0.4))];
    const from: [number, number, number][] = [[8081, -0.8, -4], [8082, 0.8, -4], [8083, -0.8, -6.5], [8084, 0.8, -6.5], [8085, 0, -9]];
    const goals = [at(-0.8, 0, 12), at(0.8, 0, 12), at(-0.8, 0, 9.5), at(0.8, 0, 9.5), at(0, 0, 7)];
    const f = build(from.map(([id, x, z]) => (id === 8085 ? lieutenant : bandit)(id, x, z, { yaw: 0 })), at(0, 0, 18), { ground: [GROUND] }, { solids: walls });
    const men = f.men(), began = f.w.sim.time, quietTo = began + 9;
    men.forEach((m, i) => m.walkIn(f.w.ctx(), goals[i], quietTo));
    let k = 0, knew = 0;
    const there = new Map<number, number>();
    f.run(8, () => {
      if (++k === 30) expect(f.swipe(men[0], 5).applied, 'struck on his way').toBe(true);
      men.forEach((m, i) => {
        if (!there.has(m.id) && distXZ(m.pos, goals[i]) <= BANDIT_AI.walkInNear + 0.05) there.set(m.id, f.w.sim.time - began);
        if (!there.has(m.id) && m.awareness() !== 'unaware') knew++;
      });
    });
    expect(there.size, 'all have got there').toBe(5);
    for (const m of men) {
      expect(onGround([GROUND], m.pos.x, m.pos.z), `${m.id} is inside`).toBe(true);
      expect(m.awareness()).toBe('alert');
    }
    expect(knew, 'no senses on the way').toBe(0);
    expect(f.run(10, () => f.tells().length > 0), 'then they fight').toBe(true);
    const first = f.tells()[0].time;
    line('9', `there after ${[...there.values()].map((t) => t.toFixed(1)).join(', ')} s; the first warning ${(first - quietTo).toFixed(2)} s after its time`);
    expect(first).toBeGreaterThanOrEqual(quietTo - 1e-6);
    expect(first - quietTo).toBeLessThanOrEqual(8);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 10
describe('10. breaking', () => {
  it('in the middle of the fight they flee, one of them in his warning: nothing of theirs begins any more, all leave by the exit outside, and the red goes on', () => {
    // (fails without `fleeTo` in update's steer.closed: they stop at the edge; without turn.drop in flee: a place and a turn are held by nobody.
    // No runner: it takes members who left alive for a fault of the game and starts over after 3 s, BATTLE.missing)
    const f = build([bandit(8091, -4, 16), bandit(8092, 4, 16), bandit(8093, 0, 18), lieutenant(8094, 0, 21), red(8095, 6, 20)], at(0, 0, 12));
    const exit = at(13, 0, -6); // (aside: straight back they would have to walk through him)
    f.w.alertAll();
    f.run(3);
    expect(f.run(20, () => f.men().some((m) => act(m) === 'windup')), 'one warns').toBe(true);
    const men = f.men(), n = men.map((m) => f.tells(m.id).length), hits = men.map((m) => f.hits(m.id).length);
    for (const m of men) m.flee(f.w.ctx(), exit);
    expect(f.turn().current()).toBeNull();
    const last = new Map<number, Vec3>(), reds = f.tells(8095).length;
    let held = 0;
    f.run(20, () => {
      for (const m of men) {
        if (!m.isGone()) last.set(m.id, { ...m.pos });
        if (f.turn().current() === m.id || f.inner().places.has(m.id) || f.inner().waiters.has(m.id)) held++;
      }
    });
    line('10', `left at ${men.map((m) => distXZ(last.get(m.id)!, exit).toFixed(1)).join(', ')} m from the exit; the red began ${f.tells(8095).length - reds} more`);
    expect(men.map((m) => f.tells(m.id).length)).toEqual(n);
    expect(men.map((m) => f.hits(m.id).length), 'nor does the open one land').toEqual(hits);
    expect(held).toBe(0);
    for (const m of men) {
      expect(m.isGone(), `${m.id} is gone`).toBe(true);
      expect(distXZ(last.get(m.id)!, exit)).toBeLessThan(1);
    }
    expect(f.tells(8095).length - reds).toBeGreaterThan(1);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 11
describe('11. the lieutenant in a mixed crowd', () => {
  const WORDS = BERSERK_RESPECT.classes as Set<string>, listed = WORDS.has('lieutenant');
  afterEach(() => void (listed ? WORDS.add('lieutenant') : WORDS.delete('lieutenant')));
  type Peek = { menAlive(): boolean; yieldUntil: number };
  const peek = (l: LieutenantActor) => l as unknown as Peek;
  it('with two reds and an archer but no bandit alive he fights as one without men', () => {
    // (fails without `instanceof BanditActor` in menAlive: the reds count as his men; without the turn in giveWay and `opened`: he stands back for them)
    const f = build([lieutenant(8101, 0, 15), red(8102, 5, 18), red(8103, -5, 18), archer(8104, 0, 24), bandit(8105, 3, 15)], at(0, 0, 10));
    const l = f.by(8101) as LieutenantActor;
    expect(peek(l).menAlive(), 'the bandit is his man').toBe(true);
    f.swipe(f.by(8105), 999);
    f.step();
    expect(peek(l).menAlive()).toBe(false);
    f.w.alertAll();
    let yields = 0;
    f.run(30, () => void (peek(l).yieldUntil > f.w.sim.time && yields++));
    line('11', `he began ${f.tells(8101).length} in 30 s, the others ${[8102, 8103, 8104].map((id) => f.tells(id).length).join(', ')}`);
    expect(f.tells(8101).length).toBeGreaterThan(2);
    expect(yields).toBe(0);
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  }, 60_000);
  it('the player in Berserk: he holds neither turn nor place, never crosses the edge, and the others go on', () => {
    // (fails without wantsPlace: he keeps his place; without `barred` in mayBeAt his ways and leaps end at the edge)
    WORDS.add('lieutenant');
    const f = build([lieutenant(8111, 0, 6), bandit(8112, 4, 14), bandit(8113, -4, 14)], at(0, 0, 10), { ground: [GROUND], pressing: { max: 4, within: 6 } });
    const l = f.by(8111) as LieutenantActor, p = f.w.player, view = p.view.bind(p);
    let rage = false;
    p.view = (): CharacterView => (rage ? { ...view(), berserk: true } : view());
    f.w.alertAll();
    f.run(6);
    f.run(3, () => !strikes(l)); // (not in a swing of his own as it begins)
    rage = true;
    f.run(2 * DT);
    const his = f.tells(8111).length, others = f.tells().length - his;
    let held = 0, off = 0, k = 0;
    const watch = () => {
      if (++k % 90 === 0) f.swipe(l, 12, 6); // (past half his health he breaks away)
      if (f.turn().current() === l.id || f.inner().places.has(l.id) || f.inner().waiters.has(l.id)) held++;
      if (!onGround([GROUND], l.pos.x, l.pos.z)) off++;
    };
    f.run(10, watch);
    const away = distXZ(l.pos, p.pos);
    rage = false;
    f.run(0.45, watch);
    const more = f.tells().length - f.tells(8111).length - others;
    line('11', `Berserk 10 s: held ${held} steps, outside ${off}; he is ${away.toFixed(1)} m off; the others began ${more}`);
    expect(held).toBe(0);
    expect(off).toBe(0);
    expect(f.tells(8111)).toHaveLength(his);
    expect(more).toBeGreaterThan(0);
    if (l.alive()) expect(f.run(25, () => f.tells(8111).length > his), 'after it he fights again').toBe(true);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 12
describe('12. outside a battle', () => {
  // (these compare a level without battles with one whose battle is another group's, 200 m away: they fail if anything new acts, or draws a random number,
  // before `bound` has said whose battle it is. That nothing has changed since the last main only main's own hash can say: the printed ones are for that)
  const mixer = () => {
    let h = 2166136261 >>> 0;
    return { add: (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; }, hash: () => h.toString(16) };
  };
  const FAR: Battle[] = [{ groupId: 79, gap: GAP, pressing: { max: 4, within: 6 }, ground: [box3(192, 0, 192, 208, 0, 208)] }];
  const script = (k: number) => scriptedInput([k % 240 < 120 ? 'left' : 'right', ...(k % 600 > 400 ? ['forward' as const] : [])], k % 97 === 40 ? ['dodge'] : []);
  const wide: Partial<Level> = { bounds: box3(-80, -30, -80, 220, 60, 220), terrain: terrainFromFn(-80, -80, 1, 301, 301, () => 0) };
  const own = { groupId: 1 };
  /** Short walls all over the place, 2.5 m high, a way of 3 m between them. */
  const WALLS: Solid[] = [-12, -6, 0, 6, 12].flatMap((x) => [-9, -3, 3, 9].map((z) => solid(box3(x - 1.5, 0, z - 0.2, x + 1.5, 2.5, z + 0.2))));
  it.each([
    ['two bandits', () => [bandit(8201, -4, 12, own), bandit(8202, 4, 12, own)]],
    ['the lieutenant with two men', () => [lieutenant(8211, 0, 14, own), bandit(8212, -4, 12, own), bandit(8213, 4, 12, own)]],
    // (fails with `!!this.steer.closed` in steerTo once their words are on the ready list: near a wall they would look ahead another way than ever)
    ['two bandits among walls', () => [bandit(8221, -4, 12, own), bandit(8222, 4, 12, own)], WALLS],
  ] as [string, () => EnemySpawn[], Solid[]?][])('%s, 30 s against a player who runs, rolls, throws and cuts: the same step for step, event for event', (name, spawns, solids) => {
    const run = (battles?: Battle[]) => {
      const f = build([...spawns(), red(8290, 200, 200, { groupId: 79 })], at(0, 0, 0), null, { solids, level: { ...wide, ...(battles ? { battles } : {}) } });
      const { w } = f, m = mixer(), mine = f.men(), health = (w.player as unknown as { health: { hp: number; max: number } }).health;
      for (const e of mine) e.notice(w.ctx(), { ...w.player.pos }, 'group'); // (the red of the other group sleeps on)
      let read = 0;
      for (let k = 0; k < 1800; k++) {
        const foe = mine[Math.floor(k / 600) % mine.length];
        health.hp = health.max;
        w.setCamera(yawToward(w.player.pos, foe.pos));
        w.step(script(k));
        if (k % 130 === 60) f.star(foe);
        if (k % 310 === 200) f.swipe(foe, 1, 4);
        for (const e of mine) m.add(`${e.pos.x},${e.pos.y},${e.pos.z},${e.yaw},${e.hp()},${e.awareness()},${act(e)};`);
        for (; read < w.log.length; read++) m.add(`${w.log[read].type}@${w.log[read].time}${JSON.stringify(w.log[read].p)}`);
      }
      return { hash: m.hash(), begun: f.tells().length };
    };
    const off = run(), far = run(FAR);
    line('12', `${name}: no battle ${off.hash}, another's ${far.hash}; ${off.begun} warnings`);
    expect(off.begun, 'it was a fight').toBeGreaterThan(3);
    expect(far).toEqual(off);
  }, 60_000);
  it('the Bandit King with his men, 30 s: the same step for step, event for event', () => {
    const run = (battles?: Battle[]) => {
      const level: Level = { ...campGround(), ...(battles ? { battles } : {}) };
      const w = kingWorld([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 0), yaw: 0, groupId: 9 }, kingSpawn(301, at(8, 0, 0), 0, { groupId: 9 })], at(0, 0, 12), level, PI, { check: false });
      const m = mixer(), health = w.player.health;
      let read = 0, men = 0;
      for (let k = 0; k < 1800; k++) {
        const mates = w.bandits().filter((b) => b.alive()), foe = mates[Math.floor(k / 200) % Math.max(1, mates.length)] ?? w.king();
        health.hp = health.max;
        const input = script(k), yaw = yawToward(w.player.pos, w.king().pos);
        input.cameraYaw = yaw;
        w.step(input);
        if (k % 130 === 60) deliverHit(w.ctx(), foe, { ...makeHit(w.player, foe, { kind: 'shuriken', damage: 1, knockback: 3 }), thrownFrom: { ...w.player.pos, y: w.player.pos.y + 1.1 } });
        if (k % 310 === 200) deliverHit(w.ctx(), foe, makeHit(w.player, foe, { kind: 'swipe', damage: 1, knockback: 4 }));
        men = Math.max(men, w.king().henchmenList().length);
        for (const a of w.sim.actors) m.add(`${a.id}:${a.pos.x},${a.pos.y},${a.pos.z},${a.alive() ? 1 : 0};`);
        for (; read < w.log.length; read++) m.add(`${w.log[read].type}@${w.log[read].time}${JSON.stringify(w.log[read].p)}`);
      }
      return { hash: m.hash(), men, begun: w.events('enemyTelegraph').length };
    };
    const off = run(), far = run(FAR);
    line('12', `the King: no battle ${off.hash}, another's ${far.hash}; ${off.men} men, ${off.begun} warnings`);
    expect(off.men, 'his men are there').toBeGreaterThan(0);
    expect(off.begun, 'it was a fight').toBeGreaterThan(3);
    expect(far).toEqual(off);
  }, 120_000);
});

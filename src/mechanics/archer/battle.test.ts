// THE ARCHER IN A BATTLE (Level.battles): the shared turn from her warning to her arrow's end, callOff, the edge of its ground and standing by, where
// she is silent, her own box and the walk back, and a roll under a gallery's arrow. Real archers and reds; unless a row says otherwise the player is
// the stub, put on his spot before every step and whole. What anybody begins is read from the published telegraphs, where she stands from her position.
// The level check is not asked here (BATTLE_READY).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Battle, type EnemySpawn, type InputState, type Level, type Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, dist3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { fight } from '../bandit/bots';
import { NinjaActor, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { onGround, setStandsBy, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { yawToward } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import { ArcherActor } from './archer';
import { PRESSURE, turnsInUse } from './pressure';
import { archerSpawn, arena, at, bladeSpawn, flatLevel, solid, type PlayerKind } from './testkit';

const PI = Math.PI, G = 78, GAP = 0.4;
/** The ground of most rows: he comes from z < 0. */
const GROUND = box3(-14, 0, 0, 14, 0, 28);
const archer = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}, y = 0) => archerSpawn(id, at(x, y, z), PI, { groupId: G, ...extra });
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
interface Options {
  solids?: Solid[];
  level?: Partial<Level>;
  player?: PlayerKind;
  /** The battle's own clock too (enemies/battle.ts). Rows about the edge do without: it would start over after 10 s outside. */
  runner?: boolean;
}
const line = (row: string, text: string) => console.log(`[archer battle] ${row}: ${text}`);

/** `rules` null: a level without battles (the controls). */
function build(enemies: EnemySpawn[], he: Vec3, rules: Rules | null = { ground: [GROUND] }, o: Options = {}) {
  const level: Level = { ...flatLevel(o.solids), ...o.level, ...(rules ? { battles: [{ groupId: G, gap: GAP, ...rules }] } : {}) };
  level.spawns = { ...level.spawns, enemies };
  const w = arena(enemies, he, { level, player: o.player ?? 'stub' });
  const b = o.runner ? new Battles(level) : null;
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  const f = {
    w, a: w.archers, he: { ...he },
    turn: () => squadFor(w.sim.physics, G).turn!,
    step(input: InputState = emptyInput()): void {
      health.hp = health.max;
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
    tells: (id?: number) => w.events('enemyTelegraph', (p) => id === undefined || p.enemyId === id),
    draws: (id?: number) => w.events('enemyTelegraph', (p) => p.kind === 'shoot' && (id === undefined || p.enemyId === id)),
    swipe: (e: EnemyActor, damage = 10, knockback = 0) => deliverHit(w.ctx(), e, makeHit(w.player, e, { kind: 'swipe', damage, knockback })),
    star: (e: EnemyActor) => deliverHit(w.ctx(), e, { ...makeHit(w.player, e, { kind: 'shuriken', damage: 1, knockback: 3 }), thrownFrom: { ...w.player.pos, y: w.player.pos.y + 1.1 } }),
  };
  f.step(); // (everybody is placed)
  return f;
}
type Fight = ReturnType<typeof build>;
/** Until she draws; fails if she does not. */
const untilDraw = (f: Fight, a: ArcherActor, secs = 12) => expect(f.run(secs, () => a.drawStartedAt() !== null), `${a.id} draws`).toBe(true);

// ------------------------------------------------------------------------------------------------------------------ 1
describe('1. one warning at a time', () => {
  it('three archers and a red, 30 s: never two at once, the gap after each arrow, at most two archers at him', () => {
    // (fails without myTurn: two at once; without turnArrow: a warning opens under an arrow in the air; without settleTurn: `overran`)
    const f = build([archer(7801, -9, 20), archer(7802, 0, 22), archer(7803, 9, 20), bladeSpawn(7804, at(6, 0, 12), PI, { groupId: G })], at(0, 0, 5), { ground: [GROUND] }, { runner: true });
    const owner = new Map<number, number>();
    f.w.sim.events.on('throw', (e) => void owner.set(e.projectileId, e.ownerId));
    /** In a warning or a strike, or something of its own in the air: an arrow until it ends, a shuriken until it is past him. */
    const live = (e: EnemyActor): boolean => {
      const acts = e instanceof ArcherActor ? ['draw', 'jab', 'jabStrike'].includes(e.debug().shot) : e instanceof NinjaActor && (['windup', 'strike', 'throwWindup'] as string[]).includes(e.debug().action);
      return (e.alive() && acts) || f.w.sim.projectiles.some((q) => {
        const v = q.view(), p = f.w.player.pos;
        return owner.get(q.id) === e.id && q.alive() && !v.stuck && (v.kind === 'arrow' || (p.x - v.pos.x) * v.vel.x + (p.z - v.pos.z) * v.vel.z > 0);
      });
    };
    f.w.alertAll();
    let most = 0, aiming = 0;
    f.run(30, () => {
      most = Math.max(most, f.w.enemies.filter(live).length);
      aiming = Math.max(aiming, turnsInUse(f.w.sim.physics, f.w.sim.actors, f.w.player.id).length);
    });
    const tells = f.tells(), arrows = new Set(f.w.releases().map((e) => e.p.projectileId));
    const gaps = f.w.events('projectileImpact', (p) => arrows.has(p.projectileId)).flatMap((e) => {
      const next = tells.find((t) => t.time > e.time);
      return next ? [next.time - e.time] : [];
    });
    const begun = f.w.enemies.map((e) => f.tells(e.id).length), stats = f.turn().stats;
    line('1', `at most ${most} at once, ${aiming} archers at him; begun ${JSON.stringify(begun)}; ${arrows.size} arrows, shortest gap ${Math.min(...gaps).toFixed(2)} s; ${JSON.stringify(stats)}`);
    expect(most).toBe(1);
    expect(aiming).toBeGreaterThan(0);
    expect(aiming).toBeLessThanOrEqual(PRESSURE.k);
    expect(gaps.length, 'arrows landed, and a warning followed').toBeGreaterThan(2);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(GAP - 1e-6);
    expect(stats).toMatchObject({ overran: 0, clashes: 0 });
    for (const [i, n] of begun.entries()) expect(n, `${f.w.enemies[i].id} has begun something`).toBeGreaterThan(0);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 2
describe('2. called off', () => {
  const pair = () => {
    const f = build([archer(7801, -7, 20), archer(7802, 7, 20)], at(0, 0, 4));
    f.w.alertAll();
    expect(f.run(12, () => f.a.some((a) => a.drawStartedAt() !== null)), 'one draws').toBe(true);
    const her = f.a.find((a) => a.drawStartedAt() !== null)!;
    return { f, her, mate: f.a.find((a) => a !== her)! };
  };
  it('in the middle of her draw: over in that call, no arrow leaves, the turn and her reservations are free, and her mate begins after the gap', () => {
    const { f, her, mate } = pair();
    f.run(0.4);
    expect(f.turn().current()).toBe(her.id);
    her.callOff(f.w.ctx());
    const off = f.w.sim.time, n = f.tells().length;
    expect(her.debug().shot).toBe('none');
    expect(her.view().telegraph).toBeUndefined();
    expect(her.landings()).toEqual([]);
    expect(her.debug().reservations.some(([id]) => id === her.id)).toBe(false);
    expect(f.turn().current(), 'free in that very call').toBeNull();
    expect(f.run(5, () => f.tells().length > n), 'somebody warns again').toBe(true);
    const next = f.tells()[n];
    line('2', `the next warning ${(next.time - off).toFixed(2)} s after it, by ${next.p.enemyId === mate.id ? 'her mate' : 'her'}`);
    expect(next.p.enemyId).toBe(mate.id);
    expect(next.time - off).toBeGreaterThanOrEqual(GAP - 1e-6);
    expect(f.w.releases(her.id)).toHaveLength(0);
  });
  it('with her arrow in the air it still lands, and the turn is hers until then; a second call changes nothing', () => {
    const { f, her } = pair();
    expect(f.run(2, () => f.w.releases(her.id).length > 0)).toBe(true);
    her.callOff(f.w.ctx());
    her.callOff(f.w.ctx());
    expect(f.turn().current()).toBe(her.id);
    const id = f.w.releases(her.id)[0].p.projectileId;
    expect(f.run(ARCHER.arrowLife + 0.1, () => f.w.events('projectileImpact', (p) => p.projectileId === id).length > 0), 'it lands').toBe(true);
    f.run(3 * FIXED_DT);
    expect(f.turn().current()).toBeNull();
  });
  it.each(['a cut', 'her death'])('%s in her draw frees the turn within a step', (what) => {
    const { f, her } = pair();
    f.run(0.3);
    f.swipe(her, what === 'a cut' ? 5 : 999);
    f.run(2 * FIXED_DT);
    expect(f.turn().current()).toBeNull();
    expect(f.w.releases(her.id)).toHaveLength(0);
  });
  it('nothing heals her: hurt, she loses him, goes home and rests, and is as hurt as before', () => {
    const f = build([archer(7801, 0, 14)], at(0, 0, 3)), a = f.a[0];
    f.swipe(a, 10);
    const hp = a.hp();
    f.he = at(0, 0, -30);
    f.run(40);
    expect(a.awareness(), 'she has calmed down').toBe('unaware');
    expect(hp).toBeLessThan(a.maxHp());
    expect(a.hp()).toBe(hp);
  }, 60_000);
});

// ------------------------------------------------------------------------------------------------------------------ 3
describe('3. the edge, and standing by', () => {
  it.each([['seen', 8, PI], ['heard', 4, 0]] as const)('%s: 10 s outside it she never notices him, nor by a shout; the control does; inside she is alert and draws', (_how, z, yaw) => {
    // (seen: canSee asks the edge itself; heard and the shout: hers)
    const runs = () => scriptedInput(['forward']);
    const noticed = (f: Fight, secs: number) => f.run(secs, () => f.a[0].awareness() !== 'unaware', runs);
    const spawn = () => archer(7801, 0, z, { yaw });
    expect(noticed(build([spawn()], at(0, 0, -1), null), 5), 'the control: no battle').toBe(true);
    const f = build([spawn()], at(0, 0, -1)), a = f.a[0];
    expect(noticed(f, 10)).toBe(false);
    expect(a.debug().meter).toBe(0);
    f.w.alertAll();
    f.run(1);
    expect(a.awareness(), 'no word of him reaches her').toBe('unaware');
    expect(f.tells()).toHaveLength(0);
    f.he = at(0, 0, 0.4);
    expect(noticed(f, 5), 'inside').toBe(true);
    f.w.alertAll();
    untilDraw(f, a);
  });
  it('he steps out under her draw: it is finished, one arrow, and no other begins; back in, she draws again', () => {
    // (fails without `eyes` in perceive: she loses sight of him at the edge and drops the draw after 0.3 s)
    const f = build([archer(7801, 0, 15)], at(0, 0, 0.4)), a = f.a[0];
    f.w.alertAll();
    untilDraw(f, a);
    f.run(0.2);
    f.he = at(0, 0, -0.4);
    f.run(10);
    line('3', `stepped out under a draw: ${f.w.releases().length} arrow, ${f.draws().length} draw, ${f.w.arrowHits().length} hit`);
    expect(f.w.releases()).toHaveLength(1);
    expect(f.draws()).toHaveLength(1);
    expect(a.aborts.sight).toBe(0);
    f.he = at(0, 0, 0.4);
    f.w.alertAll();
    expect(f.run(12, () => f.draws().length > 1), 'back in').toBe(true);
  });
  it.each(['let in', 'struck'])('she stands by at her post and begins nothing for 10 s; %s, she joins', (how) => {
    const f = build([archer(7801, -7, 20), archer(7802, 7, 20)], at(0, 0, 4)), s = f.a[1], post = { ...s.pos };
    setStandsBy(f.w.sim.physics, s.id, true);
    f.w.alertAll();
    let away = 0;
    f.run(10, () => void (away = Math.max(away, distXZ(s.pos, post))));
    expect(f.tells(s.id)).toHaveLength(0);
    expect(f.tells().length, 'the other fights').toBeGreaterThan(0);
    expect(away).toBeLessThanOrEqual(0.5);
    if (how === 'let in') setStandsBy(f.w.sim.physics, s.id, false);
    else {
      const hp = s.hp();
      expect(f.swipe(s)).toMatchObject({ applied: false, deflected: true });
      expect(s.hp()).toBe(hp);
    }
    expect(standsBy(f.w.sim.physics, s)).toBe(false);
    expect(f.run(15, () => f.tells(s.id).length > 0), 'then she fights').toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 4
describe('4. where she is silent', () => {
  /** She stands on a pillar 2.5 m high, so that she holds her place however near he comes; he is `d` m from her, feet to feet. */
  const pillar = (d: number, rules: Rules | null, secs = 10) => {
    const top = 2.5, f = build([archer(7801, 0, 14, {}, top)], at(0, 0, 14 - Math.sqrt(d * d - top * top)), rules, { solids: [solid(box3(-0.6, 0, 13.4, 0.6, top, 14.6))] });
    expect(dist3(f.a[0].pos, f.w.player.pos)).toBeCloseTo(d, 1);
    f.w.alertAll();
    f.run(secs);
    return f.draws().length;
  };
  it('within 6 m of her (Lead 521f54e0): silent before 2 s at 4 and 5.9 m; cornered with no retreat she turns at bay after 2 s; at 8 m she draws at once', () => {
    const row = [4, 5.9, 8].map((d) => ({ d, early: pillar(d, { ground: [GROUND] }, 1.9), on: pillar(d, { ground: [GROUND] }, 10), off: pillar(d, null, 10) }));
    line('4', row.map((r) => `${r.d} m: early=${r.early}, 10s=${r.on} draws (without a battle ${r.off})`).join('; '));
    for (const r of row) expect(r.off, `the control at ${r.d} m`).toBeGreaterThan(0);
    expect(row[0].early, 'silent before 2 s at 4 m').toBe(0);
    expect(row[1].early, 'silent before 2 s at 5.9 m').toBe(0);
    expect(row[0].on, 'cornered on pillar turns at bay after 2 s at 4 m').toBeGreaterThan(0);
    expect(row[1].on, 'cornered on pillar turns at bay after 2 s at 5.9 m').toBeGreaterThan(0);
    expect(row[2].on, 'at 8 m draws as before').toBeGreaterThan(0);
  });
  it('at a shrine: nothing, and there she would shoot without it', () => {
    const draws = (shrine: boolean) => {
      const he = at(0, 0, 4), f = build([archer(7801, 0, 20)], he, { ground: [GROUND] }, { level: shrine ? { checkpoints: [{ id: 1, pos: { ...he }, shrine: true, name: 'test shrine' }] } : {} });
      f.w.alertAll();
      f.run(10);
      return f.draws().length;
    };
    expect(draws(false), 'the control').toBeGreaterThan(0);
    expect(draws(true)).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 5
describe('5. her ground', () => {
  const BOX = box3(-4, 0, 8, 4, 0, 14), SMALL = box3(-6, 0, 0, 6, 0, 14);
  /** 30 s in which he comes up to her and goes again, throws at her and now and then cuts her away from him; steps she stood outside `own`. */
  const harried = (own: Box3, rules: Rules | null, extra: Partial<EnemySpawn> = {}) => {
    const f = build([archer(7801, 0, 11, extra)], at(0, 0, 3), rules), a = f.a[0];
    f.w.alertAll();
    let off = 0, k = 0, travelled = 0, was = { ...a.pos };
    f.run(30, () => {
      const t = ++k / 60;
      f.he = at(Math.sin(t * 0.7) * 4, 0, 4.5 + 4 * Math.sin(t * 0.4));
      a.health.hp = a.health.max;
      if (k % 45 === 0) f.star(a);
      if (k % 400 === 0) f.swipe(a, 1, 8);
      if (!onGround([own], a.pos.x, a.pos.z)) off++;
      travelled += distXZ(a.pos, was);
      was = { ...a.pos };
    });
    return { off, travelled, evaded: a.starGuard.n };
  };
  it('hurried, thrown at and knocked about for 30 s she never leaves her box, in a battle or out of one, nor the edge; without a battle there is no edge', () => {
    const box = harried(BOX, { ground: [GROUND] }, { guardBox: BOX }), edge = harried(SMALL, { ground: [SMALL] });
    // (her box is hers without a battle too: border2051.test.ts)
    const freeBox = harried(BOX, null, { guardBox: BOX }), freeEdge = harried(SMALL, null);
    line('5', `steps outside: box ${box.off} (no battle ${freeBox.off}), edge ${edge.off} (${freeEdge.off}); she went ${box.travelled.toFixed(1)} / ${edge.travelled.toFixed(1)} m, evaded ${box.evaded} / ${edge.evaded} stars`);
    expect(freeBox.off).toBe(0);
    expect(freeBox.travelled).toBeGreaterThan(1);
    expect(freeEdge.off).toBeGreaterThan(0);
    for (const r of [box, edge]) {
      expect(r.off).toBe(0);
      expect(r.travelled).toBeGreaterThan(1);
      expect(r.evaded).toBeGreaterThan(0);
    }
  }, 60_000);
  it.each([
    ['out of her box', BOX, { guardBox: BOX }, at(1, 0, 17)],
    ['out of the battle', SMALL, {}, at(1, 0, 17)],
  ] as [string, Box3, Partial<EnemySpawn>, Vec3][])('%s: alert she walks back by her own steps and begins nothing on the way, then fights on', (_name, own, extra, out) => {
    const f = build([archer(7801, 0, 11, extra)], at(0, 0, 1), { ground: [own === BOX ? GROUND : SMALL] }), a = f.a[0];
    f.w.alertAll();
    f.run(1);
    if (a.drawStartedAt() !== null) a.callOff(f.w.ctx());
    Object.assign(a.pos, out);
    const n = f.tells().length;
    let was = { ...a.pos }, longest = 0;
    expect(f.run(6, () => {
      longest = Math.max(longest, distXZ(a.pos, was));
      was = { ...a.pos };
      if (onGround([own], a.pos.x, a.pos.z)) return true;
      expect(f.tells(), 'nothing begun out there').toHaveLength(n);
    }), 'she is back').toBe(true);
    expect(longest, 'no jump: her own steps').toBeLessThan(0.3);
    expect(f.run(15, () => f.tells().length > n), 'and fights on').toBe(true);
  });
  it('unaware, pushed out: she walks back in and on to her post', () => {
    const f = build([archer(7801, 0, 11, { guardBox: BOX })], at(0, 0, -30)), a = f.a[0];
    f.step();
    Object.assign(a.pos, at(1, 0, 17));
    f.run(12);
    expect(a.awareness()).toBe('unaware');
    expect(distXZ(a.pos, at(0, 0, 11))).toBeLessThanOrEqual(0.5);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 6
describe('6. from a gallery 4.8 m up', () => {
  const HALL = box3(-40, 0, -40, 40, 0, 40);
  /** One arrow at the real player, 14 m off. He rolls `t` s after her warning on these keys and runs on that way; no roll: he stands. */
  const shot = (id: number, top: number, roll?: { t: number; keys: Action[] }) => {
    const level: Level = { ...flatLevel(top ? [solid(box3(-3, 0, 15, 3, top, 18))] : []), battles: [{ groupId: G, gap: GAP, ground: [HALL] }] };
    level.spawns = { ...level.spawns, enemies: [archer(id, 0, 16, {}, top)] };
    const w = arena(level.spawns.enemies, at(0, 0, 2), { level, player: 'real' }), a = w.archers[0];
    w.run(0.1);
    w.alertAll();
    w.run(10, undefined, () => a.drawStartedAt() !== null);
    const tells = w.events('enemyTelegraph'), began = a.drawStartedAt();
    const first = tells.length === 1 && tells[0].p.kind === 'shoot' && tells[0].p.duration === ARCHER.drawTelegraph && tells[0].time === began;
    let pressed = false, letGo = false;
    w.run(ARCHER.drawTelegraph + ARCHER.arrowLife + 0.2, (t) => {
      w.setCamera(yawToward(w.player.pos, a.pos));
      if (!roll || began === null || t < began + roll.t - 1e-9) return w.input();
      if (!pressed) {
        pressed = letGo = true;
        return w.input(roll.keys, ['dodge']);
      }
      const up: Action[] = letGo ? ['dodge'] : [];
      letGo = false;
      return w.input(roll.keys, [], up);
    });
    return { first, loosed: w.releases(id).length, hit: w.arrowHits().length > 0, lag: w.releases(id).length && began !== null ? w.releases(id)[0].time - began : NaN };
  };
  const WAYS: Action[][] = [['left'], ['right'], ['forward'], ['back'], ['left', 'forward'], ['right', 'forward'], ['left', 'back'], ['right', 'back']];
  it.each([['from the gallery', 4.8], ['on level ground', 0]] as const)('%s: the warning is there on the first step of her draw, and a roll on it gets him out of the arrow', (name, top) => {
    let loosed = 0, missed = 0, id = 7900;
    const hits: string[] = [];
    for (const keys of WAYS) for (const t of [0.33, 0.6, 0.75]) for (let s = 0; s < 2; s++) {
      const r = shot(id++, top, { t, keys });
      expect(r.first, `${keys.join('+')} ${t}: warned of on its first step, for ${ARCHER.drawTelegraph} s`).toBe(true);
      if (!r.loosed) continue;
      loosed++;
      expect(r.lag, 'and it leaves no sooner than announced').toBeGreaterThanOrEqual(ARCHER.drawTelegraph - FIXED_DT - 1e-6);
      if (r.hit) hits.push(`${keys.join('+')} ${t}`);
      else missed++;
    }
    const still = Array.from({ length: 6 }, (_, k) => shot(7960 + k, top)).filter((r) => r.hit).length;
    line('6', `${name}: a roll dodges ${missed} of ${loosed}${hits.length ? ` (hit: ${hits.join(', ')})` : ''}; standing still he is hit by ${still} of 6`);
    expect(still, 'the control: her arrows do reach him').toBeGreaterThanOrEqual(5);
    expect(loosed).toBeGreaterThanOrEqual(24);
    expect(missed / loosed).toBeGreaterThanOrEqual(0.9);
  }, 120_000);
});

// ------------------------------------------------------------------------------------------------------------------ 7
describe('7. outside a battle', () => {
  const mixer = () => {
    let h = 2166136261 >>> 0;
    return { add: (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; }, hash: () => h.toString(16) };
  };
  // (these compare a level without battles with one whose battle is another group's and far away: they fail if anything new acts, or draws a random
  // number, before it has looked whose battle it is. That nothing at all has changed since the last main, only main's own hash can say: the printed
  // ones are for that, and pressure.identity.test.ts, IDENT=1, has main's pinned)
  it('30 s of two archers and a red against a player who runs, rolls, throws and cuts: the same step for step, event for event', () => {
    const run = (battles?: Battle[]) => {
      const f = build([archer(7801, -6, 18, { groupId: 1 }), archer(7802, 6, 20, { groupId: 1 }), bladeSpawn(7803, at(0, 0, 14), PI), bladeSpawn(7901, at(60, 0, 60), 0, { groupId: 79 })], at(0, 0, 0), null, { level: battles ? { battles } : {} });
      const { w } = f, m = mixer(), mine = w.enemies.filter((e) => e.groupId === 1);
      for (const e of mine) e.notice(w.ctx(), { ...w.player.pos }, 'group'); // (the red of the other group sleeps on)
      let read = 0;
      const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
      for (let k = 0; k < 1800; k++) {
        const foe = mine[Math.floor(k / 600) % 3], to = yawToward(w.player.pos, foe.pos);
        health.hp = health.max;
        w.setCamera(to);
        w.step(scriptedInput([k % 240 < 120 ? 'left' : 'right', ...(k % 600 > 400 ? ['forward' as const] : [])], k % 97 === 40 ? ['dodge'] : []));
        if (k % 130 === 60) f.star(foe);
        if (k % 310 === 200) f.swipe(foe, 1, 4);
        for (const e of mine) m.add(`${e.pos.x},${e.pos.y},${e.pos.z},${e.yaw},${e.hp()},${e.awareness()};`);
        for (; read < w.log.length; read++) m.add(`${w.log[read].type}@${w.log[read].time}${JSON.stringify(w.log[read].p)}`);
      }
      return { hash: m.hash(), draws: f.draws().length, arrows: w.releases().length };
    };
    const off = run(), far = run([{ groupId: 79, gap: GAP, ground: [box3(52, 0, 52, 68, 0, 68)] }]);
    line('7', `no battle ${off.hash}, another's ${far.hash}; ${off.draws} draws, ${off.arrows} arrows`);
    expect(off.arrows, 'it was a fight').toBeGreaterThan(3);
    expect(far).toEqual(off);
  }, 60_000);
  it("the Bandit King's fort, seed 1, 30 s: the same step for step", () => {
    const run = (battles?: Battle[]) => {
      const m = mixer();
      let level: Level | null = null, steps = 0, archers = 0;
      try {
        fight('decent', 1, {
          camp: 'fort', maxTime: 30, audit: false,
          onStep: (w) => {
            if (!level) {
              level = w.sim.level;
              archers = w.sim.actors.filter((a) => a instanceof ArcherActor).length;
              if (battles) level.battles = battles;
            }
            steps++;
            for (const a of w.sim.actors) m.add(`${a.id}:${a.pos.x},${a.pos.y},${a.pos.z},${a.alive() ? 1 : 0};`);
          },
        });
      } finally {
        if (level && battles) delete (level as Level).battles; // (the bench may keep its level)
      }
      return { hash: m.hash(), steps, archers };
    };
    const off = run(), far = run([{ groupId: 990, gap: GAP, ground: [box3(5000, 0, 5000, 5010, 0, 5010)] }]);
    line('7', `the King's fort: no battle ${off.hash}, another's ${far.hash}; ${off.steps} steps, ${off.archers} archers`);
    expect(off.archers).toBeGreaterThan(0);
    expect(far).toEqual(off);
  }, 120_000);
});

// ------------------------------------------------------------------------------------------------------------------ 8
describe('8. two-lane battle (far lane settleTurn)', () => {
  const twoLane = (far: number[]) => ({ ground: [GROUND], lanes: { far } });

  it('callOff while a blade holds the blades lane frees the far lane at once (red before !t.holds fix)', () => {
    const f = build([archer(7801, -4, 14), bladeSpawn(7803, at(0, 0, 4), PI, { groupId: G })], at(0, 0, 3), twoLane([7801]));
    f.w.alertAll();
    const t = squadFor(f.w.sim.physics, G).turn!;
    // Wait until archer 7801 holds the far lane (drawing)
    expect(f.run(6, () => t.holds(7801))).toBe(true);
    // Blade 7803 holds the blades lane at the same moment (so t.current() === 7803 !== 7801)
    t.begin(7803, f.w.sim.time, f.w.sim.time + 2);
    expect(t.current()).toBe(7803);
    expect(t.holds(7801)).toBe(true);
    // Calling off the archer's draw must free the far lane immediately even while blade 7803 holds the blades lane
    f.a[0].callOff(f.w.ctx());
    expect(t.holds(7801), 'far lane freed immediately on callOff while blade holds blades lane').toBe(false);
    expect(t.holds(7803), 'blade still holds blades lane').toBe(true);
  });

  it('two archers and a blade in a two-lane battle for 30 s: far lane frees within one step of every arrow landing and never has two holders', () => {
    const f = build([archer(7801, -5, 16), archer(7802, 5, 16), bladeSpawn(7803, at(0, 0, 5), PI, { groupId: G })], at(0, 0, 4), twoLane([7801, 7802]));
    f.w.alertAll();
    const t = squadFor(f.w.sim.physics, G).turn!;
    let maxBowOpen = 0, farStuck = 0, arrows = 0;
    const endedArrows = new Map<number, number>(); // archerId -> step when its arrow became dead/stuck
    for (let i = 0; i < 30 * 60; i++) {
      f.step();
      const openDraws = f.a.filter((a) => a.debug().shot === 'draw').length;
      if (openDraws > maxBowOpen) maxBowOpen = openDraws;
      for (const a of f.a) {
        const raw = a as unknown as { turnArrow: { alive(): boolean; view(): { stuck?: boolean } } | null; shot: string };
        const busy = raw.shot === 'draw' || raw.shot === 'jab' || raw.shot === 'jabStrike' || (raw.turnArrow !== null && raw.turnArrow.alive() && !raw.turnArrow.view().stuck);
        if (!busy && t.holds(a.id)) {
          const prev = endedArrows.get(a.id);
          if (prev === undefined) endedArrows.set(a.id, i);
          else if (i - prev >= 1) farStuck++;
        } else endedArrows.delete(a.id);
      }
      arrows = f.w.releases().length;
    }
    const stats = t.stats;
    line('8', `two-lane 30 s: maxBowOpen=${maxBowOpen}, arrows=${arrows}, farStuck=${farStuck}, stats=${JSON.stringify(stats)}`);
    expect(arrows, 'archers shoot in two-lane battle').toBeGreaterThan(0);
    expect(maxBowOpen, 'never two far warnings open at once').toBeLessThanOrEqual(1);
    expect(farStuck, 'far lane always freed within 1 step of arrow landing/abort').toBe(0);
    expect(stats.overran, 'no far-lane overrun').toBe(0);
  }, 60_000);
});

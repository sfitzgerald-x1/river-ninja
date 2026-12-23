// Rows for the findings of the second reading of the heart battles (REVIEW.md), and for the code its table found without a row. Real reds,
// real wisps, the real player. Each row names the line it GUARDS: without that line it fails.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Battle, type EnemySpawn, type InputState, type Level, type SimContext, type Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { angleDiff, box3, distXZ, Rng, yawOf, type Vec3 } from '../../core/math';
import { createCombatKit } from '../combat';
import type { Player } from '../player';
import { battleProblems, onGround, standsBy, wrongSide } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { stealthOf } from '../shared/perception';
import { NINJA, STEALTH } from '../shared/tuning';
import { isWisp } from '../wisp';
import { Battles } from './battle';
import { createNinja, type NinjaActor } from './index';
import { forgetSquad, squadFor } from './squad';
import { at, flatLevel, setupReal, solid, spawn, type World } from './testkit';

const PI = Math.PI;
const G = 78;
const GAP = 0.4;
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
interface Said { reset: number[]; won: number[] }
interface Fight { w: World; b: Battles }

/** One of the battle's reds, facing the origin unless told otherwise. */
const red = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), Math.atan2(-x, -z), { groupId: G, ...extra });
const levelOf = (enemies: EnemySpawn[], rules: Rules | null, solids: Solid[] = []): Level => {
  const l: Level = { ...flatLevel(solids), ...(rules ? { battles: [{ groupId: G, gap: GAP, ...rules }] } : {}) };
  l.spawns = { ...l.spawns, enemies };
  return l;
};
/** The input of a player whose camera stands behind him, looking along `yaw`. */
const going = (w: World, yaw: number, down: Action[] = [], pressed: Action[] = []): InputState => ({
  ...scriptedInput(down, pressed, [], yaw),
  cameraPos: at(w.player.pos.x - Math.sin(yaw) * 4, w.player.pos.y + 2.2, w.player.pos.z - Math.cos(yaw) * 4),
});
const build = (enemies: EnemySpawn[], rules: Rules | null, he: Vec3, solids: Solid[] = [], opts: { autoRespawn?: boolean } = {}): Fight => {
  const l = levelOf(enemies, rules, solids), w = setupReal(enemies, he, l, 0, opts) as unknown as World;
  w.step(going(w, 0)); // (everybody is placed, and he has a camera)
  const b = new Battles(l);
  begun.push(b);
  return { w, b };
};
const wake = (f: Fight, at0: Vec3 = f.w.player.pos) => { for (const n of f.w.ninjas) n.notice(f.w.ctx(), { ...at0 }, 'group'); };
const runner = (f: Fight): Said => f.b.step(f.w.ctx());
const noRunner = (): Said => ({ reset: [], won: [] });
/** `secs` in which he stays whole and stands at `p`; the battles' runner after each step, then `each`. */
const stand = (f: Fight, p: Vec3, secs: number, each: (said: Said) => void = () => {}, turn: (f: Fight) => Said = runner) => {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    f.w.player.health.hp = f.w.player.health.max;
    Object.assign(f.w.player.pos, p);
    f.w.step(going(f.w, 0));
    each(turn(f));
  }
};
const swipe = (f: Fight, n: NinjaActor, damage: number): HitResultEx => deliverHit(f.w.ctx(), n, makeHit(f.w.player, n, { kind: 'swipe', damage, knockback: 0 }));
const tells = (f: Fight, id: number) => f.w.events('enemyTelegraph', (p) => p.enemyId === id).length;
const state = (f: Fight) => f.b.reports()[0].state;
/** The members leave the simulation as the game takes a group out; `fresh` of their spawns come back at once. */
const replace = (f: Fight, fresh: EnemySpawn[]) => {
  const { w } = f;
  for (const n of w.ninjas) {
    n.retire(w.ctx());
    const i = w.sim.actors.indexOf(n);
    if (i >= 0) w.sim.actors.splice(i, 1);
  }
  forgetSquad(w.sim.physics, G);
  w.ninjas.length = 0;
  for (const s of fresh) join(f, s);
};
const join = (f: Fight, s: EnemySpawn): NinjaActor => {
  const n = createNinja(s, f.w.sim.level, { shuriken: createCombatKit().shuriken }) as NinjaActor;
  f.w.ninjas.push(n);
  f.w.sim.add(n);
  return n;
};

/** NOBODY IS EVER GONE ALIVE in a fight here (Battles.missing): the day one is, it is a fault to look into, not a restart to live with. */
const begun: Battles[] = [];
afterEach(() => {
  for (const b of begun.splice(0)) for (const m of b.missing()) expect(m, 'gone alive').toEqual({ groupId: m.groupId, now: 0, ever: 0 });
});

describe('1: one who stands by stays at his post', () => {
  const S = 7803, post = at(0, 0, 0);
  // (the other member: a guard with a box of his own, far off, so that nobody shoves the one who is watched)
  const guard = () => red(7801, -25, 5, { guardBox: box3(-26, 0, 4, -24, 0, 6) });
  const box = () => solid(box3(4.5, 0, 6.5, 9.5, 3, 11.5));
  const places: [string, Vec3][] = [['5 m away', at(0, 0, 5)], ['22 m away', at(0, 0, 22)], ['on a box 3 m high', at(7, 3, 9)]];
  const make = (standing: boolean, he: Vec3) => build([guard(), spawn(S, post, 0, { groupId: G })], standing ? { standBy: [{ id: S, fallen: 1 }] } : {}, he, [box()]);
  // GUARDS ninja.ts step(), case 'alert': `ctx.level.battles && standsBy(ctx.physics, this)` → standReady. (Not the same words in case 'searching':
  // the player is in plain sight throughout.)
  it('the player 5 m off, 22 m off, on a 3 m box: he holds his post, faces him, begins nothing; struck, he joins and leaves it', () => {
    const f = make(true, places[0][1]), s = f.w.ninjas[1];
    wake(f);
    for (const [name, p] of places) {
      let t = 0;
      stand(f, p, 6, () => {
        t += FIXED_DT;
        expect(state(f)).toBe('fighting');
        expect(distXZ(s.pos, post), `${name}, ${t.toFixed(2)} s: from his post`).toBeLessThanOrEqual(0.6);
        expect(s.pos.y, name).toBeLessThan(0.1);
        if (t > 1) expect(Math.abs(angleDiff(s.yaw, yawOf({ x: p.x - s.pos.x, y: 0, z: p.z - s.pos.z }))), `${name}, ${t.toFixed(2)} s: he faces him`).toBeLessThan((25 * PI) / 180);
      });
      expect(standsBy(f.w.sim.physics, s), name).toBe(true);
    }
    expect(tells(f, S)).toBe(0);
    expect(f.w.events('throw', (e) => e.ownerId === S).length).toBe(0);
    stand(f, places[0][1], 1);
    expect(swipe(f, s, 10)).toMatchObject({ applied: false, deflected: true });
    let far = 0;
    stand(f, places[0][1], 8, () => { far = Math.max(far, distXZ(s.pos, post)); });
    expect(standsBy(f.w.sim.physics, s)).toBe(false);
    expect(far, 'he leaves his post').toBeGreaterThan(0.6);
    expect(tells(f, S), 'and fights').toBeGreaterThan(0);
  });
  it('the control: the same red, not told to stand by, leaves his post for each of the three places, and gets onto the box', () => {
    for (const [name, p] of places) {
      const f = make(false, p), s = f.w.ninjas[1];
      wake(f);
      let far = 0, high = 0;
      stand(f, p, 8, () => { far = Math.max(far, distXZ(s.pos, post)); high = Math.max(high, s.pos.y); });
      expect(far, name).toBeGreaterThan(0.6);
      if (p.y > 0) expect(high, name).toBeGreaterThan(2.5);
    }
  });
});

describe('2: restart', () => {
  const ground = [box3(-10, 0, 0, 10, 0, 20)];
  const make = (z: number) => build([red(7801, 0, 6), red(7802, 3, 8)], { ground }, at(0, 0, z));
  // GUARDS battle.ts restart(): `setBattleAsleep(this.physics, groupId, false)`
  it('restarted while it sleeps, the boss gone before the next step: the members notice him again and can be hurt', () => {
    const f = make(3), boss = { id: 9001, faction: 'enemy', notice: () => {}, hp: () => 50, bossInfo: () => ({ engaged: true }) };
    stand(f, at(0, 0, 3), 0.5, () => {}, () => f.b.step({ ...f.w.ctx(), actors: [...f.w.ctx().actors, boss] } as unknown as SimContext));
    expect(state(f)).toBe('asleep');
    expect(swipe(f, f.w.ninjas[0], 1).applied, 'a sleeper').toBe(false);
    f.b.restart(G);
    stand(f, at(0, 0, -3), 3.2, () => {}, noRunner); // (his time runs out, and the runner is not stepped)
    stand(f, at(0, 0, 3), 3);
    expect(f.w.ninjas.some((n) => n.awareness() === 'alert'), 'they notice him').toBe(true);
    expect(state(f)).toBe('fighting');
    expect(swipe(f, f.w.ninjas[0], 1).applied, 'and can be hurt').toBe(true);
  });
  // GUARDS battle.ts restart(): `r.report.state !== 'won'`
  it('a won battle stays won: not reported a second time, its ground open', () => {
    const f = make(3), won: number[] = [], outsider = { groupId: 79 }, shut = () => wrongSide(f.w.sim.physics, outsider, 0, 5);
    wake(f);
    stand(f, at(0, 0, 3), 0.5, (r) => won.push(...r.won));
    expect(shut(), 'while it is fought').toBe(true);
    for (const n of f.w.ninjas) swipe(f, n, 999);
    stand(f, at(0, 0, 3), 0.5, (r) => won.push(...r.won));
    expect(won).toEqual([G]);
    f.b.restart(G);
    expect(state(f)).toBe('won');
    stand(f, at(0, 0, 3), 1, (r) => won.push(...r.won));
    expect(won).toEqual([G]);
    expect(state(f)).toBe('won');
    expect(shut()).toBe(false);
  });
});

describe('3: not all of them in the sim', () => {
  const A = 7801, B = 7802, S = 7803, ground = [box3(-12, 0, 0, 12, 0, 24)], here = at(0, 0, 3);
  const spawns = [red(A, 0, 9), red(B, 4, 10), red(S, 0, 16)];
  const make = () => build(spawns, { ground, standBy: [{ id: S, fallen: 1 }] }, here);
  const of = (f: Fight, id: number) => f.w.ninjas.find((n) => n.id === id)!;
  /** B is missing for 2 s, with the others awake; then he is there. */
  const late = (f: Fight, comes: () => void) => {
    for (const n of f.w.ninjas) if (f.w.sim.actors.includes(n)) n.notice(f.w.ctx(), { ...here }, 'group');
    stand(f, here, 2, (r) => {
      expect(state(f), 'one is missing').toBe('waiting');
      expect(r).toEqual({ reset: [], won: [] });
    });
    expect(of(f, A).awareness(), 'somebody is awake').toBe('alert');
    comes();
    stand(f, here, 0.1);
    expect(state(f), 'all are there').toBe('fighting');
    const before = tells(f, S);
    // (B counts as living: nobody has fallen, so the one who stands by still does)
    stand(f, here, 3, () => expect(standsBy(f.w.sim.physics, of(f, S)), 'he does not join').toBe(true));
    expect(tells(f, S)).toBe(before);
  };
  // GUARDS battle.ts step(): `if (report.state === 'waiting') continue;`, for one who is gone without having fallen
  it('one missing for 2 s: it does not begin, he does not count as fallen, nobody joins for him; when he is there it begins', () => {
    const f = make(), b = of(f, B);
    f.w.sim.actors.splice(f.w.sim.actors.indexOf(b), 1);
    late(f, () => f.w.sim.add(b));
  });
  // GUARDS battle.ts restart(): `r.fallen.clear()` (else the old ones' falls count for the fresh)
  it('the same after a reset, the members replaced by fresh ones of whom one comes late', () => {
    const f = make(), resets: number[] = [];
    wake(f);
    stand(f, here, 0.5);
    expect(state(f)).toBe('fighting');
    stand(f, at(0, 0, -3), 10.2, (r) => {
      if (r.reset.length) replace(f, [spawns[0], spawns[2]]);
      resets.push(...r.reset);
    });
    expect(resets).toEqual([G]);
    late(f, () => join(f, spawns[1]));
  });
});

describe('6: the turn outlasts his shuriken', () => {
  // GUARDS ninja.ts startThrow(): `latest` = … + COMBAT.shurikenLife + 0.1 (with 24 m / 22 m/s + 0.2 s the turn was free after 1.29 s).
  // `pressing.max` 0: nobody may come near, so both throw. The second stands beside his way and is ready long before the turn is free.
  it('he sprints straight away, released from 12 to 15 m, 10 runs: no turn overruns, no other warning before the gap', () => {
    let long = 0;
    for (let k = 0; k < 10; k++) {
      const d = 8.4 + k * 0.28, one = 7601 + k * 10, two = one + 1, why = `run ${k}`, side = at(10, 0, -13), start = at(0, 0, -35);
      const f = build([spawn(one, at(0, 0, -35 - d), 0, { groupId: G }), spawn(two, side, Math.atan2(-10, -22), { groupId: G })], { pressing: { max: 0, within: 6 } }, start), { w } = f;
      let told = NaN, shot = -1, released = NaN, from = NaN, gone = NaN, next = NaN;
      w.sim.events.on('enemyTelegraph', (e) => {
        if (e.enemyId === one && Number.isNaN(told)) told = w.sim.time;
        else if (Number.isNaN(next)) next = w.sim.time;
      });
      w.sim.events.on('throw', (e) => {
        if (e.ownerId === one && shot < 0) [shot, released, from] = [e.projectileId, w.sim.time, distXZ(e.pos, w.player.pos)];
      });
      wake(f);
      for (let i = 0; i < 5 * 60 && Number.isNaN(told); i++) {
        Object.assign(w.player.pos, start);
        Object.assign(w.ninjas[1].pos, side); // (24 m off: out of his range until the player comes by)
        w.step(going(w, 0));
      }
      expect(told, `${why}: the first one's warning`).toBeGreaterThan(0);
      expect(next, `${why}: nobody else's yet`).toBeNaN();
      for (let i = 0; i < 3.4 * 60; i++) {
        w.player.health.hp = w.player.health.max;
        w.step(going(w, 0, ['forward', 'sprint']));
        if (shot < 0 || !Number.isNaN(gone)) continue;
        const q = w.sim.projectiles.find((p) => p.id === shot), v = q?.view();
        if (!q || !v || !q.alive() || v.stuck || (w.player.pos.z - v.pos.z) * v.vel.z <= 0) gone = w.sim.time - FIXED_DT;
      }
      expect(from, `${why}: released from`).toBeGreaterThan(11.5);
      expect(from, `${why}: released from`).toBeLessThan(15.5);
      expect(gone, `${why}: it hits or is gone`).toBeGreaterThan(released);
      if (gone - released > 1.3) long++;
      expect(next, `${why}: the other's warning comes`).toBeGreaterThan(released);
      expect(next - gone, `${why}: flight ${(gone - released).toFixed(2)} s, then the pause`).toBeGreaterThanOrEqual(GAP - 1e-6);
      expect(squadFor(w.sim.physics, G).turn!.stats, why).toMatchObject({ overran: 0, clashes: 0 });
    }
    expect(long, 'flights longer than the old limit').toBeGreaterThanOrEqual(3);
  }, 60_000);
});

describe('7: battleProblems', () => {
  const two = [red(7801, 0, 8), red(7802, 3, 9)];
  // GUARDS shared/battle.ts battleProblems(): the line of each sentence
  it('the first one stands by', () => {
    expect(battleProblems(levelOf(two, { opening: { quiet: 1, first: 7802, alone: 5 }, standBy: [{ id: 7802, fallen: 1 }] })))
      .toEqual(['Battle 78: 7802 is to attack first, but he stands by.']);
  });
  it('all of them stand by', () => {
    expect(battleProblems(levelOf(two, { standBy: [{ id: 7801, fallen: 1 }, { id: 7802, fallen: 1 }] })))
      .toEqual(['Battle 78: all its members stand by, so nobody fights.']);
  });
  it('two grounds that overlap, in either order: one sentence; two that only touch: none', () => {
    const beside = (z: number, turned: boolean) => {
      const l = levelOf([...two, spawn(7901, at(0, 0, 30), PI, { groupId: 79 })], { ground: [box3(-20, 0, -20, 20, 0, 20)] });
      l.battles!.push({ groupId: 79, gap: GAP, ground: [box3(-20, 0, z, 20, 0, 50)] });
      if (turned) l.battles!.reverse();
      return battleProblems(l);
    };
    for (const turned of [false, true]) {
      expect(beside(19, turned)).toEqual(['Battle 78: its ground overlaps that of battle 79.']);
      expect(beside(20, turned)).toEqual([]);
    }
  });
});

describe('8: the first wisp has no place to rise', () => {
  // GUARDS wisp.ts WispCoven.update(): `this.shown && ctx.time >= this.placeAskAt` before shownSpot
  it('the ground is searched at most every 0.25 s', () => {
    const f = build([red(7801, 0, 6.5)], { ground: [box3(-1, 0, 5, 1, 0, 7)], wisps: { from: at(0, 0, 6) }, opening: { quiet: 1, alone: 4 } }, at(0, 0, 5.5));
    interface Asks { ground(ctx: SimContext, x: number, z: number, y: number): Vec3 | null }
    const coven = (f.b as unknown as { runs: { coven: Asks }[] }).runs[0].coven, real = coven.ground.bind(coven);
    let calls = 0, step = 0;
    coven.ground = (ctx, x, z, y) => {
      calls++;
      return real(ctx, x, z, y);
    };
    const searches: number[] = [];
    wake(f);
    stand(f, at(0, 0, 5.5), 3, () => {
      if (calls) searches.push(step);
      calls = 0;
      step++;
    });
    expect(state(f)).toBe('fighting');
    expect(f.w.sim.actors.some(isWisp), 'there is no place').toBe(false);
    expect(searches.length, 'it does search').toBeGreaterThanOrEqual(5);
    for (let i = 1; i < searches.length; i++) expect(searches[i] - searches[i - 1], `steps between two searches: ${searches.join(' ')}`).toBeGreaterThanOrEqual(15);
  });
});

describe('9: a wisp and a player outside', () => {
  // GUARDS wisp.ts tryWindup(): `if (edgeBetween(ctx, this, p)) return false;`. (Its RISE is marked while he is outside too: no attack.)
  it('he runs along the edge and back toward it, 20 runs of 8 s: no warning of a wisp while he is off the ground; inside, they come', () => {
    const ground = [box3(-15, 0, 0, 15, 0, 30)];
    let inside = 0;
    for (let k = 0; k < 20; k++) {
      const rng = new Rng(9001 + k), f = build([red(7801, 12, 28, { guardBox: box3(11, 0, 27, 13, 0, 29) })], { ground, wisps: { from: at(0, 0, 8) } }, at(rng.range(-5, 5), 0, -3)), { w } = f;
      const p = w.player.pos, outside: string[] = [];
      w.sim.events.on('groundTell', (e) => {
        if (e.kind !== 'wispStrike') return;
        if (onGround(ground, p.x, p.z)) inside++;
        else outside.push(`run ${k}, ${w.sim.time.toFixed(2)} s: he at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
      });
      wake(f);
      // along the edge 3 m off; then at a slant toward it, to 1 m; then away again
      let way: 'along' | 'toward' | 'away' = 'along', left = rng.range(0.2, 0.8), side = rng.chance(0.5) ? 1 : -1;
      for (let i = 0; i < 8 * 60; i++) {
        w.player.health.hp = w.player.health.max;
        if (p.x * side > 6) side = -side;
        left -= FIXED_DT;
        if (way === 'along' && left <= 0) way = 'toward';
        else if (way === 'toward' && p.z > -1.1) way = 'away';
        else if (way === 'away' && p.z < -3) {
          way = 'along';
          left = rng.range(0.2, 0.8);
        }
        w.step(going(w, Math.atan2(side, way === 'along' ? 0 : way === 'toward' ? 1.5 : -1.5), ['forward']));
        runner(f);
      }
      expect(state(f)).toBe('fighting');
      const q = w.sim.actors.find(isWisp);
      expect(q?.active(), `run ${k}: a wisp hovers`).toBe(true);
      expect(outside).toEqual([]);
      // (the control: he stands 8 m from it on the ground, and it charges)
      stand(f, at(q!.pos.x > 0 ? q!.pos.x - 8 : q!.pos.x + 8, 0, Math.max(q!.pos.z, 2)), 3);
      expect(outside).toEqual([]);
    }
    expect(inside, 'warnings while he is on it').toBeGreaterThanOrEqual(10);
  }, 60_000);
});

describe('one warning at a time, wisps and reds together', () => {
  interface Warning { who: number; kind: 'slash' | 'throw' | 'wisp'; at: number; lasts: number; key: string; ends: number }
  // GUARDS wisp.ts tryWindup(): `if (turn && !turn.ask(…)) return false;` and `turn?.begin(…)`; releaseCharge(): `turn?.end(…)`.
  // (Without the last, the turn runs to its `latest`: the pauses only grow longer, and `overran` tells it.)
  // Told from what is published alone: the telegraphs and ground tells, the swipes, the lit and cancelled tells, the shurikens in the air.
  const watch = (seed: number) => {
    const ids = [7101 + seed * 10, 7102 + seed * 10], rng = new Rng(4001 + seed * 7919);
    const f = build([red(ids[0], -3, 9), red(ids[1], 3 + seed, 9)], { ground: [box3(-20, 0, -20, 20, 0, 20)], wisps: { from: at(0, 0, 12) } }, at(0, 0, 0)), { w } = f, now = () => w.sim.time;
    const all: Warning[] = [];
    let overlaps = 0, shortest = Infinity;
    const begins = (who: number, kind: Warning['kind'], lasts: number, key = '') => {
      const t = now();
      if (all.some((q) => !(q.ends <= t))) overlaps++; // (NaN: its hit is still to come)
      else if (all.length) shortest = Math.min(shortest, t - Math.max(...all.map((q) => q.ends)));
      all.push({ who, kind, at: t, lasts, key, ends: NaN });
    };
    const open = (kind: Warning['kind'], is: (q: Warning) => boolean) => all.find((q) => q.kind === kind && Number.isNaN(q.ends) && is(q));
    w.sim.events.on('enemyTelegraph', (e) => {
      if (ids.includes(e.enemyId)) begins(e.enemyId, e.kind === 'throw' ? 'throw' : 'slash', e.duration);
    });
    w.sim.events.on('groundTell', (e) => {
      if (e.kind === 'wispStrike') begins(e.ownerId, 'wisp', e.duration, `${e.ownerId}/${e.tellId}`);
    });
    const over = (e: { ownerId: number; tellId: number }) => {
      const q = open('wisp', (c) => c.key === `${e.ownerId}/${e.tellId}`);
      if (q) q.ends = now();
    };
    w.sim.events.on('groundTellLit', over); // (its cut lands on this very step)
    w.sim.events.on('groundTellCancel', over);
    w.sim.events.on('swipe', (e) => {
      const q = open('slash', (c) => c.who === e.ownerId);
      if (q) q.ends = now() + Math.max(NINJA.slashLungeTime, NINJA.slashActive);
    });
    w.sim.events.on('throw', (e) => {
      const q = open('throw', (c) => c.who === e.ownerId && !c.key);
      if (q) q.key = `${e.projectileId}`;
    });
    /** After each step: shurikens that have hit or are past him, and warnings that came to nothing. */
    const settle = () => {
      const t = now() - FIXED_DT, him = w.player.pos;
      for (const q of all) {
        if (!Number.isNaN(q.ends) || q.kind === 'wisp') continue;
        if (q.kind === 'throw' && q.key) {
          const s = w.sim.projectiles.find((p) => `${p.id}` === q.key), v = s?.view();
          if (!s || !v || !s.alive() || v.stuck || (him.x - v.pos.x) * v.vel.x + (him.z - v.pos.z) * v.vel.z <= 0) q.ends = t;
        } else if (t > q.at + q.lasts + 2.5 * FIXED_DT) q.ends = q.at + q.lasts;
      }
    };
    wake(f);
    let dodge = 1.5;
    for (let i = 0; i < 40 * 60; i++) {
      w.player.health.hp = w.player.health.max;
      dodge -= FIXED_DT;
      const p = w.player.pos, home = Math.hypot(p.x, p.z) > 6;
      if (dodge <= 0) {
        dodge = rng.range(1.2, 3.5);
        w.step(going(w, home ? Math.atan2(-p.x, -p.z) : rng.range(-PI, PI), ['forward'], ['dodge']));
      } else w.step(going(w, 0));
      settle();
      runner(f);
      // (dead before he has warned of anything: a wisp for him 3 s later, beside the one that rises as it begins)
      if (i === 0) expect(swipe(f, w.ninjas[0], 999).killed).toBe(true);
    }
    const reds = all.filter((q) => q.kind !== 'wisp').length, wisps = all.length - reds;
    console.log(`REVIEW wisps+reds seed ${seed}: reds' warnings ${reds}, wisps' warnings ${wisps}, overlaps ${overlaps}, shortest pause ${shortest.toFixed(3)}`);
    return { reds, wisps, overlaps, shortest, report: f.b.reports()[0], stats: squadFor(w.sim.physics, G).turn!.stats };
  };
  it('5 seeds of 40 s: no two warnings overlap, and the gap lies between one hit and the next warning', () => {
    let wisps = 0;
    for (let seed = 0; seed < 5; seed++) {
      const r = watch(seed), why = `seed ${seed}`;
      expect(r.report, why).toMatchObject({ state: 'fighting', outside: 0, wisps: { risen: 2, of: 3 } });
      expect(r.reds, why).toBeGreaterThan(0);
      expect(r.overlaps, why).toBe(0);
      expect(r.stats, why).toMatchObject({ overran: 0, clashes: 0 });
      expect(r.shortest, why).toBeGreaterThanOrEqual(GAP - 1e-6);
      wisps += r.wisps;
    }
    expect(wisps, "wisps' warnings in all").toBeGreaterThanOrEqual(10);
  }, 90_000);
});

describe('sound across the edge', () => {
  // GUARDS ninja.ts perceive(): `this.heard = canHear(this.pos, p) && !edgeBetween(ctx, this, p)`
  it('he sprints along it 2 m off, behind their backs: they stay unaware; on ordinary ground they notice', () => {
    for (const edge of [true, false]) {
      const { w } = build([-2, 2].map((x, i) => spawn(7801 + i, at(x, 0, 4), 0, { groupId: G })), edge ? { ground: [box3(-10, 0, 0, 10, 0, 20)] } : {}, at(-13, 0, -2));
      let side = 1, loud = 0, noticed = false;
      for (let i = 0; i < 6 * 60; i++) {
        if (w.player.pos.x * side > 13) side = -side;
        w.step(going(w, (side * PI) / 2, ['forward', 'sprint']));
        noticed ||= w.ninjas.some((n) => n.awareness() !== 'unaware');
        if (!edge && noticed) break; // (the control is done: from here on they come for him, and shove him about)
        if (!edge) continue;
        expect(w.player.pos.z, 'he stays outside').toBeLessThan(-1);
        if (stealthOf(w.player).noiseRadius >= STEALTH.noiseSprint && Math.abs(w.player.pos.x) < 5) loud++;
      }
      if (edge) expect(loud, 'steps of a sprint within their hearing').toBeGreaterThan(60);
      expect(noticed, edge ? 'across the edge' : 'on ordinary ground').toBe(!edge);
    }
  });
  // GUARDS ninja.ts step(), DISTRACTION: `&& !edgeBetween(ctx, this, ctx.player)`. The code asks where he STANDS as the impact is heard, not
  // where he threw from (a hit goes by `thrownFrom`): here he throws and stays, so the two are one. The shuriken is the kit's own, let go by
  // throwShuriken in his name: his aim would bend toward the red beside the solid.
  it('a shuriken strikes a solid 1 m from an unaware member: thrown from outside he does not go and look, from inside he does', () => {
    for (const [z, looks] of [[-2, false], [2, true]] as const) {
      const f = build([spawn(7801, at(0, 0, 7.2), 0, { groupId: G })], { ground: [box3(-10, 0, 0, 10, 0, 20)] }, at(1.4, 0, z), [solid(box3(1, 0, 8, 1.8, 3, 8.8))]), { w } = f, n = w.ninjas[0], he = at(1.4, 0, z);
      stand(f, he, 0.2);
      throwShuriken(w.ctx(), createCombatKit().shuriken, { ownerId: w.player.id, faction: 'player', pos: at(1.4, 1.1, z), vel: at(0, 0, 30), damage: 1, hitKind: 'shuriken', gravity: 0 });
      let far = 0;
      stand(f, he, 3, () => { far = Math.max(far, distXZ(n.pos, at(0, 0, 7.2))); });
      expect(w.events('projectileImpact', (e) => e.onEntity === false).length, 'it struck the solid').toBe(1);
      expect(w.awarenessOf(n.id).length > 0, `thrown from z ${z}: he notices`).toBe(looks);
      if (looks) {
        expect(w.events('awareness', (e) => e.enemyId === n.id)[0].p).toMatchObject({ level: 'suspicious', reason: 'noise' });
        expect(far, 'and goes there').toBeGreaterThan(0.25);
      } else expect(far).toBeLessThan(0.1);
    }
  });
});

describe('the way over the edge', () => {
  const MOVES = ['hop', 'climbJump', 'climb', 'hang', 'mantle', 'kick', 'dropOut'], ground = [box3(-20, 0, 0, 20, 0, 30)];
  /** The manoeuvres of the red whose link ends off the ground (z < 0), while `play` runs; and how near the edge he came. */
  const links = (f: Fight, play: (each: () => void) => void) => {
    const n = f.w.ninjas[0], over = new Set<string>();
    let near = Infinity;
    play(() => {
      const d = n.debug(), end = d.pursuit?.[0]?.end;
      if (MOVES.includes(d.action) && end && end.z < 0) over.add(d.action);
      near = Math.min(near, n.pos.z);
    });
    return { over: [...over], near };
  };
  // GUARDS ninja.ts pursue(), at the take-off: `if (this.steer.closed?.(this.pos, link.end.x, link.end.z))` → rejectLink
  // A solid from z −4 to 0.3: whoever goes up its near face from the ground ends 0.35 m outside. The player stands on it, 0.15 m inside, in
  // plain sight; then he walks on, out of the ground.
  it.each([{ name: 'a hop', high: 1.5, move: 'hop' }, { name: 'a climb', high: 3, move: 'climbJump' }])('$name: he follows to the edge and does not take it; without a ground he does', ({ high, move }) => {
    const go = (rules: Rules) => {
      const f = build([red(7801, 0, 8)], rules, at(0, high, 0.15), [solid(box3(-3, 0, -4, 3, high, 0.3))]);
      wake(f);
      return links(f, (each) => {
        stand(f, at(0, high, 0.15), 2, each);
        stand(f, at(0, high, -2), 6, each);
      });
    };
    const shut = go({ ground }), free = go({});
    expect(free.over, 'the control: the link is there, and taken').toContain(move);
    expect(shut.over).toEqual([]);
    expect(shut.near, 'he came to the edge').toBeLessThan(1.5);
  });
  it('a drop: he stands on a solid whose near face is 0.3 m inside, told of the player below, outside; without a ground he drops', () => {
    const go = (rules: Rules) => {
      const he = at(0, 0, -3), f = build([spawn(7801, at(0, 3, 2.5), PI, { groupId: G })], rules, he, [solid(box3(-3, 0, 0.3, 3, 3, 6))]);
      wake(f);
      return links(f, (each) => stand(f, he, 6, each));
    };
    const shut = go({ ground }), free = go({});
    expect(free.over, 'the control').toContain('dropOut');
    expect(shut.over).toEqual([]);
    expect(shut.near, 'he came to the edge').toBeLessThan(1.5);
  });
  // GUARDS steer.ts Steering.probe(): `if (this.closed?.(pos, x, z)) return probeResult(false, jump);`. keepOnSide holds the body by itself,
  // and stops his velocity there; what he WANTS is read from the steerer's wish. (He is told where the player is, outside: his own last
  // sight of him is always on the ground.)
  it('after a player outside he never presses against the edge for more than 1 s', () => {
    for (const x of [-6, 0, 6]) {
      const he = at(0, 0, -3), f = build([spawn(7801, at(x, 0, 8), PI, { groupId: G })], { ground }, he), n = f.w.ninjas[0];
      const steer = (n as unknown as { steer: { wish: Vec3 } }).steer;
      let near = Infinity, press = 0, longest = 0;
      wake(f);
      stand(f, he, 8, () => {
        near = Math.min(near, n.pos.z);
        press = n.pos.z < 0.1 && steer.wish.z < -0.5 ? press + FIXED_DT : 0;
        longest = Math.max(longest, press);
      });
      expect(near, `from x ${x}: he came after him`).toBeLessThan(3);
      expect(longest, `from x ${x}: s against the edge`).toBeLessThanOrEqual(1);
    }
  });
});

describe('the opening and the loss', () => {
  // GUARDS battle.ts begin(): `if (opening.first !== undefined && !whole(opening.first)) turn?.passFirst();`
  // (the first one: a guard with a box of his own, who neither leaves it nor throws from it: while the turn is his, nobody begins before `alone`)
  it('the first one is hurt, not dead, as it begins: the first turn is not kept for him', () => {
    const f = build([red(7801, 0, 14, { guardBox: box3(-2, 0, 12, 2, 0, 16) }), red(7802, -3, 9), red(7803, 3, 9)], { opening: { quiet: 1, first: 7801, alone: 6 } }, at(0, 0, 0));
    f.w.ninjas[0].health.hp -= 1; // (not by a blow: struck from outside his box he would throw back)
    wake(f);
    runner(f);
    expect(state(f)).toBe('fighting');
    const t0 = f.w.sim.time;
    stand(f, at(0, 0, 0), 5.5);
    const first = f.w.events('enemyTelegraph')[0];
    expect(f.w.ninjas[0].alive()).toBe(true);
    expect(first, 'somebody begins before `alone`').toBeDefined();
    expect(first.p.enemyId).not.toBe(7801);
    expect(first.time - t0).toBeGreaterThan(1 - 1e-6);
  });
  // GUARDS battle.ts step(): `if (!ctx.player?.alive()) run.lost = true;` kept in the run (not asked anew each step); restart(): `r.lost = false`
  it('he dies with one left and is brought back without a restart: that one falls, and it is not won; restarted and fought afresh, it is', () => {
    const spawns = [red(7801, 0, 8), red(7802, 3, 9)], here = at(0, 0, 3), won: number[] = [];
    const f = build(spawns, { ground: [box3(-12, 0, 0, 12, 0, 24)] }, here, [], { autoRespawn: false }), { w } = f, note = (r: Said) => won.push(...r.won);
    wake(f);
    stand(f, here, 0.5, note);
    expect(state(f)).toBe('fighting');
    expect(swipe(f, w.ninjas[0], 999).killed).toBe(true);
    stand(f, here, 0.1, note);
    w.player.health.invuln = 0;
    deliverHit(w.ctx(), w.player, makeHit(w.ninjas[1], w.player, { kind: 'enemySlash', damage: 999, knockback: 0 }));
    expect(w.player.alive()).toBe(false);
    for (let i = 0; i < 30; i++) {
      w.step(emptyInput());
      note(runner(f));
    }
    (w.player as unknown as Player).respawn(here, w.ctx());
    expect(w.player.alive()).toBe(true);
    stand(f, here, 0.5, note);
    expect(swipe(f, w.ninjas[1], 999).killed).toBe(true);
    stand(f, here, 1, note);
    expect(won, 'lost is lost').toEqual([]);
    f.b.restart(G);
    expect(state(f)).toBe('waiting');
    replace(f, spawns);
    wake(f);
    stand(f, here, 0.5, note);
    expect(state(f)).toBe('fighting');
    for (const n of w.ninjas) expect(swipe(f, n, 999).killed).toBe(true);
    stand(f, here, 0.5, note);
    expect(won).toEqual([G]);
  });
});

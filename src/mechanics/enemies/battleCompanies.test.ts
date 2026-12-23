// BATTLES THAT KEEP THEIR WOUNDS (`keeps`) AND COMPANIES IN ONE BATTLE (`companies`): shared/battle.ts, enemies/battle.ts. Real reds, the real player.
// Each row names the line it GUARDS: without that line it fails.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type InputState, type Level, type Zone } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { heldBattles, persistableKilled } from '../../game/runSave';
import { createCombatKit } from '../combat';
import { battleProblems, battleWarnings, closedGround, edgeBetween, heldGround, onGround, standsBy, wrongSide } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { Battles } from './battle';
import { createNinja, type NinjaActor } from './index';
import { forgetSquad, squadFor } from './squad';
import { at, flatLevel, setupReal, spawn, type World } from './testkit';

const PI = Math.PI;
const G = 78;
type Rules = Partial<Omit<Battle, 'groupId'>>;
interface Fight { w: World; b: Battles; resets: number[]; won: number[]; boss: { on: boolean } }

/** One of the battle's reds, looking toward -z, where the player stands. */
const red = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => spawn(id, at(x, 0, z), PI, { groupId: G, ...extra });
const levelOf = (enemies: EnemySpawn[], rules: Rules, more: Partial<Level> = {}): Level => {
  const battle = { groupId: G, gap: 0.4, ...rules } as Battle;
  const l: Level = { ...flatLevel([]), battles: [battle], ...more };
  l.spawns = { ...l.spawns, enemies };
  return l;
};
const look = (w: World): InputState => ({ ...emptyInput(), cameraPos: at(w.player.pos.x, w.player.pos.y + 2.2, w.player.pos.z - 4), cameraYaw: 0 });
const begun: Battles[] = [];
afterEach(() => {
  for (const b of begun.splice(0)) for (const m of b.missing()) expect(m, 'gone alive').toEqual({ groupId: m.groupId, now: 0, ever: 0 });
});
const build = (enemies: EnemySpawn[], rules: Rules, he: Vec3): Fight => {
  const l = levelOf(enemies, rules), w = setupReal(enemies, he, l, 0) as unknown as World;
  w.step(look(w)); // (everybody is placed, and he has a camera)
  const b = new Battles(l);
  begun.push(b);
  return { w, b, resets: [], won: [], boss: { on: false } };
};
/** A boss as the runner sees one: only that he lives, and says whether he is in his fight. */
const kingOf = (f: Fight) => ({ id: 9001, kind: 'shogun', faction: 'enemy', groupId: 99, notice: () => {}, pos: at(0, 0, 60), alive: () => true, hp: () => 50, maxHp: () => 50, update: () => {}, bounds: () => box3(-1, 0, 59, 1, 2, 61), view: () => f.w.ninjas[0].view(), receiveHit: () => ({ applied: false, damage: 0, killed: false }), bossInfo: () => ({ name: 'K', fortId: 1, engaged: f.boss.on, phase: 1 }) });
/** One step: he is whole and stands at `p`; then the battles' runner. */
const step = (f: Fight, p: Vec3): void => {
  f.w.player.health.hp = f.w.player.health.max;
  Object.assign(f.w.player.pos, p);
  f.w.step(look(f.w));
  const ctx = f.w.ctx(), said = f.b.step({ ...ctx, actors: [...ctx.actors, kingOf(f)] } as never);
  f.resets.push(...said.reset);
  f.won.push(...said.won);
};
const stand = (f: Fight, p: Vec3, secs: number, each: () => void = () => {}): void => {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    step(f, p);
    each();
  }
};
/** He stands at `p` until `done`, `max` s at the most: did it come? */
const until = (f: Fight, p: Vec3, max: number, done: () => boolean): boolean => {
  for (let i = 0; i < max * 60; i++) {
    step(f, p);
    if (done()) return true;
  }
  return false;
};
const who = (f: Fight, id: number): NinjaActor => f.w.ninjas.find((n) => n.id === id)!;
const wake = (f: Fight) => { for (const n of f.w.ninjas) if (n.alive()) n.notice(f.w.ctx(), { ...f.w.player.pos }, 'group'); };
const strike = (f: Fight, id: number, damage: number, kind: 'swipe' | 'shuriken' = 'swipe'): HitResultEx => deliverHit(f.w.ctx(), who(f, id), makeHit(f.w.player, who(f, id), { kind, damage, knockback: 0 }));
const tells = (f: Fight, ids?: readonly number[]) => f.w.events('enemyTelegraph', (p) => !ids || ids.includes(p.enemyId as number));
const report = (f: Fight) => f.b.reports()[0];
const turnOf = (f: Fight) => squadFor(f.w.sim.physics, G).turn!;
const warns = (n: NinjaActor): boolean => ['windup', 'throwWindup'].includes(n.debug().action);
const atPost = (n: NinjaActor): number => distXZ(n.pos, n.debug().post);
/** The members leave the sim as the game takes a group out, and stand there fresh (game/battles.ts, after his death). */
const replace = (f: Fight, fresh: readonly EnemySpawn[]): void => {
  const { w } = f;
  for (const n of w.ninjas) {
    n.retire(w.ctx());
    const i = w.sim.actors.indexOf(n);
    if (i >= 0) w.sim.actors.splice(i, 1);
  }
  forgetSquad(w.sim.physics, G);
  w.ninjas.length = 0;
  for (const s of fresh) {
    const n = createNinja(s, w.sim.level, { shuriken: createCombatKit().shuriken }) as NinjaActor;
    w.ninjas.push(n);
    w.sim.add(n);
  }
};

// ------------------------------------------------------------------------------------------------ keeps
describe('keeps: a battle that keeps its wounds', () => {
  const GROUND = [box3(-10, 0, 0, 10, 0, 20)], IN = at(0, 0, 3), OUT = at(0, 0, -8);
  const three = () => [red(7801, -3, 8), red(7802, 3, 8), red(7803, 0, 12)];
  /** It is being fought; 7801 has fallen, 7802 is wounded. */
  const hurt = () => {
    const f = build(three(), { ground: GROUND, keeps: true }, IN);
    wake(f);
    stand(f, IN, 0.5);
    expect(strike(f, 7801, 999).killed).toBe(true);
    expect(strike(f, 7802, 5).applied).toBe(true);
    step(f, IN);
    expect(report(f).state).toBe('fighting');
    return { f, hp: who(f, 7802).hp() };
  };
  const same = (f: Fight, hp: number) => {
    expect(who(f, 7801).alive(), 'the fallen is down').toBe(false);
    expect(who(f, 7802).hp(), 'the wounded is wounded').toBe(hp);
    expect(who(f, 7803).hp(), 'nobody else was touched').toBe(who(f, 7803).maxHp());
    expect(f.resets, 'nobody is put back').toEqual([]);
  };

  it('out for less than ten seconds and back: as it was, and nothing new began across the edge', () => {
    // GUARDS shared/battle.ts wrongSide(): the line of a battle without companies (`b.ground && onGround(…) !== …`)
    const { f, hp } = hurt();
    stand(f, OUT, 1.5); // (what was begun may land)
    const n = tells(f).length;
    stand(f, OUT, 7);
    expect(tells(f).length).toBe(n);
    same(f, hp);
    expect(report(f)).toMatchObject({ state: 'fighting' });
    expect(report(f).outside).toBeCloseTo(8.5, 1);
    stand(f, IN, 1);
    same(f, hp);
    expect(report(f).outside, 'the clock stands, and none of it is given back').toBeCloseTo(8.5, 1);
  });
  it('a cut he was warned of inside lands though he has stepped out', () => {
    // GUARDS ninja.ts: a cut's wedge asks nothing of the edge (an `edgeBetween` in strikeHits would fail it), and step(): nobody is called off as he steps out
    const f = build([red(7801, 0, 4)], { ground: GROUND, keeps: true }, at(0, 0, 0.1));
    wake(f);
    let warned = -1;
    expect(until(f, at(0, 0, 0.1), 20, () => {
      const last = tells(f).at(-1);
      if (last?.p.kind === 'slash' && warns(who(f, 7801))) warned = f.w.sim.time;
      return warned >= 0;
    }), 'he is warned').toBe(true);
    stand(f, at(0, 0, -0.1), 0.8);
    expect(f.w.log.some((e) => e.type === 'hit' && e.p.attackerId === 7801 && e.p.targetId === f.w.player.id && e.time > warned)).toBe(true);
  });
  it('a shuriken in the air as he steps out lands', () => {
    // GUARDS step(): what flies is left alone when he leaves (nothing there takes a projectile out)
    const f = build([red(7801, 0, 14)], { ground: GROUND, keeps: true }, at(0, 0, 1));
    wake(f);
    const thrown = () => f.w.events('throw', (e) => e.ownerId === 7801).length;
    expect(until(f, at(0, 0, 1), 30, () => {
      if (!thrown()) Object.assign(who(f, 7801).pos, at(0, 0, 14)); // (held where only a star reaches him)
      return thrown() > 0;
    }), 'he throws').toBe(true);
    const flew = f.w.sim.time;
    stand(f, at(0, 0, -0.1), 1.5);
    expect(f.w.log.some((e) => e.type === 'hit' && e.p.attackerId === 7801 && e.p.targetId === f.w.player.id && e.time >= flew)).toBe(true);
  });
  it('ten seconds over two exits: the open warning is called off, they go to their posts, nobody is made whole; back in, it goes on, and is won with the others', () => {
    // GUARDS step(): `if (run.keeps) { this.rest(…); continue; }` (without it: a reset), rest(): `m.callOff?.(ctx)` (the warning), `run.had.set` (an old
    // wound begins nothing), `run.report … outside: 0`, and `run.rested` in step()'s `fell` (an old fall begins nothing)
    const { f, hp } = hurt();
    stand(f, OUT, 6);
    stand(f, IN, 1);
    stand(f, OUT, 3.9);
    expect(report(f)).toMatchObject({ state: 'fighting' });
    expect(until(f, IN, 30, () => f.w.ninjas.some(warns)), 'one warns').toBe(true);
    const warner = f.w.ninjas.find(warns)!;
    expect(turnOf(f).current()).toBe(warner.id);
    expect(until(f, OUT, 0.3, () => report(f).state === 'waiting'), 'ten seconds are over').toBe(true);
    expect(warns(warner), 'called off').toBe(false);
    expect(turnOf(f).current(), 'the turn is free').toBeNull();
    expect(report(f).outside).toBe(0);
    same(f, hp);
    const n = tells(f).length;
    stand(f, OUT, 22, () => expect(report(f).state, 'neither an old wound nor an old fall begins it').toBe('waiting'));
    expect(tells(f).length).toBe(n);
    for (const id of [7802, 7803]) expect(atPost(who(f, id)), `${id} at his post`).toBeLessThan(1);
    same(f, hp);
    expect(until(f, IN, 5, () => report(f).state === 'fighting'), 'he is back').toBe(true);
    same(f, hp);
    expect(until(f, IN, 20, () => tells(f).length > n), 'they fight').toBe(true);
    for (const id of [7802, 7803]) expect(strike(f, id, 999).killed).toBe(true);
    step(f, IN);
    expect(f.won, 'the first one is still counted').toEqual([G]);
  });
  it("in a boss's fight it sleeps, its warning called off, and wakes with its wounds and its dead", () => {
    // GUARDS step(), the sleeping branch: `spec.ground && !run.keeps` before the reset, and `if (run.keeps) this.rest(…)`
    const { f, hp } = hurt();
    expect(until(f, IN, 30, () => f.w.ninjas.some(warns)), 'one warns').toBe(true);
    const warner = f.w.ninjas.find(warns)!;
    f.boss.on = true;
    f.b.step({ ...f.w.ctx(), actors: [...f.w.ctx().actors, kingOf(f)] } as never);
    expect(report(f).state).toBe('asleep');
    expect(warns(warner)).toBe(false);
    expect(turnOf(f).current()).toBeNull();
    const n = tells(f).length;
    stand(f, IN, 12);
    expect(tells(f).length, 'asleep nothing begins').toBe(n);
    expect(strike(f, 7802, 5).applied, 'nobody hurts a sleeper').toBe(false);
    same(f, hp);
    f.boss.on = false;
    stand(f, OUT, 3.2);
    expect(report(f).state).toBe('waiting');
    same(f, hp);
    expect(until(f, IN, 5, () => report(f).state === 'fighting')).toBe(true);
    same(f, hp);
    for (const id of [7802, 7803]) strike(f, id, 999);
    step(f, IN);
    expect(f.won).toEqual([G]);
  });
  it('his death makes it whole again: nothing of the old attempt counts', () => {
    // GUARDS restart(): `r.fallen.clear()`, `r.had.clear()` and `rested … on: false`
    const { f } = hurt();
    stand(f, OUT, 10.1);
    expect(report(f).state).toBe('waiting');
    replace(f, three());
    f.b.restart(G); // (what the game calls after his death)
    step(f, OUT);
    expect(f.w.ninjas.map((n) => [n.alive(), n.hp() === n.maxHp()])).toEqual([[true, true], [true, true], [true, true]]);
    expect(report(f)).toMatchObject({ state: 'waiting', outside: 0 });
    // (the wound of the old attempt was 5: one of 1 is a blow now, and begins it in this very step)
    Object.assign(f.w.player.pos, IN);
    who(f, 7802).health.hp -= 1;
    f.b.step(f.w.ctx());
    expect(report(f).state).toBe('fighting');
    for (const id of [7802, 7803]) strike(f, id, 999);
    step(f, IN);
    expect(f.won, 'the first one stands again').toEqual([]);
    strike(f, 7801, 999);
    step(f, IN);
    expect(f.won).toEqual([G]);
  });
  it('one killed in it is not saved as dead until it is won', () => {
    // GUARDS game/runSave.ts persistableKilled() / heldBattles(): `keeps` changes nothing there
    const l = levelOf(three(), { ground: GROUND, keeps: true });
    expect(persistableKilled([7801, 101], [], new Set(), heldBattles(l, new Set()))).toEqual([101]);
    expect(persistableKilled([7801, 101], [], new Set(), heldBattles(l, new Set([G])))).toEqual([101, 7801]);
  });
});

// ------------------------------------------------------------------------------------------------ companies
const LAND_A = [box3(-30, 0, 0, -2, 0, 20)], LAND_B = [box3(2, 0, 0, 30, 0, 20)];
const A = [7801, 7802], B = [7803, 7804];
const four = () => [red(7801, -14, 9), red(7802, -18, 11), red(7803, 14, 9), red(7804, 18, 11)];
const two = () => [{ ids: [...A], ground: LAND_A }, { ids: [...B], ground: LAND_B }];
/** On A's ground, on B's, on the strip between them, which is nobody's. */
const ON_A = at(-14, 0, 4), ON_B = at(14, 0, 4), BETWEEN = at(0, 0, 10);

describe('companies: several grounds, one battle, one turn', () => {
  const fight = (rules: Rules = {}, he = ON_A, enemies = four()) => {
    const f = build(enemies, { companies: two(), ...rules }, he);
    wake(f);
    step(f, he);
    expect(report(f).state).toBe('fighting');
    return f;
  };

  it("on A's ground only A attacks; B stands at its posts, turns every blow for nothing, and is not woken by it", () => {
    // GUARDS enemies/battle.ts stations(): `setCompanyWaits(…)` and its `hold`; shared/battle.ts standsBy() and turnsStandingBy(): WAITING, unmarked
    const f = fight();
    stand(f, ON_A, 4);
    for (const kind of ['swipe', 'shuriken'] as const) for (const id of B) {
      const hp = who(f, id).hp();
      expect(strike(f, id, 10, kind), `${id}, ${kind}`).toEqual({ applied: false, damage: 0, killed: false, deflected: true });
      expect(who(f, id).hp()).toBe(hp);
      step(f, ON_A);
      expect(standsBy(f.w.sim.physics, who(f, id)), 'he goes on standing by').toBe(true);
    }
    stand(f, ON_A, 12, () => { for (const id of B) expect(atPost(who(f, id)), `${id} at his post`).toBeLessThan(0.6); });
    expect(tells(f, A).length, 'A fights').toBeGreaterThan(1);
    expect(tells(f, B)).toEqual([]);
    expect(strike(f, 7801, 1).applied, 'A is hurt as in any fight').toBe(true);
  });
  it('from A to B: the open warning of A lands, nothing new of A begins, B begins only after it and the gap, and A walks back to its posts', () => {
    // GUARDS stations(): `waits && turn?.current() === id` (the one who warns finishes), `run.active = companies.find(here)`, and the hold of those who wait
    const f = fight();
    const open = () => f.w.ninjas.find((n) => A.includes(n.id) && n.debug().action === 'windup');
    expect(until(f, ON_A, 30, () => !!open()), 'one of A warns of a cut').toBe(true);
    const his = open()!, crossed = f.w.sim.time, told = tells(f, A).length;
    let cut = false, ended = NaN;
    stand(f, ON_B, 14, () => {
      cut ||= his.debug().action === 'strike';
      if (Number.isNaN(ended) && turnOf(f).current() !== his.id) ended = f.w.sim.time;
    });
    expect(cut, 'the cut he warned of is made').toBe(true);
    expect(tells(f, A).length, 'nothing new of A').toBe(told);
    const first = tells(f, B)[0];
    expect(first, 'B fights').toBeDefined();
    expect(ended).toBeGreaterThan(crossed);
    expect(first.time).toBeGreaterThan(ended + 0.4 - 2 * FIXED_DT);
    for (const id of A) {
      expect(standsBy(f.w.sim.physics, who(f, id))).toBe(true);
      expect(atPost(who(f, id)), `${id} is back at his post`).toBeLessThan(0.6);
    }
    expect([turnOf(f).stats.clashes, turnOf(f).stats.overran]).toEqual([0, 0]);
  });
  it('B begins nothing before the gap is over also when nothing was open as he came', () => {
    // GUARDS stations(): `ctx.time + gap` for those whose turn it becomes (with nobody's attack before it the turn itself knows no pause)
    const f = fight({ gap: 2 });
    expect(tells(f)).toEqual([]);
    const crossed = f.w.sim.time;
    // (one of B is held right beside him, so that he would begin at once)
    expect(until(f, ON_B, 20, () => {
      if (!tells(f, B).length) Object.assign(who(f, 7803).pos, { x: 14, z: 5.6 });
      return tells(f, B).length > 0;
    })).toBe(true);
    expect(tells(f, B)[0].time).toBeGreaterThan(crossed + 2 - 2 * FIXED_DT);
    expect(tells(f, A)).toEqual([]);
  });
  it('to and fro every three seconds: never two warnings at once, and nobody begins but the company whose ground he is on', () => {
    // GUARDS stations(): the `turn.hold(id, Infinity)` of the company he has left, and SharedTurn as the one turn of the whole battle
    const f = fight();
    let most = 0, seen = 0;
    for (let k = 0; k < 8; k++) {
      const here = k % 2 ? ON_B : ON_A, own = k % 2 ? B : A;
      step(f, here); // (this step he crosses: it is judged from the next one on)
      seen = tells(f).length;
      stand(f, here, 3, () => {
        most = Math.max(most, f.w.ninjas.filter(warns).length);
        for (const t of tells(f).slice(seen)) expect(own, `${String(t.p.enemyId)} in leg ${k}`).toContain(t.p.enemyId);
      });
    }
    expect(most).toBe(1);
    expect(turnOf(f).stats.clashes).toBe(0);
  });
  it("on no company's ground he is outside for all of them: unseen, not to be hurt from there, nothing begins, and the ten seconds run", () => {
    // GUARDS shared/battle.ts wrongSide(): `own ? !onGround(own.ground, …)`; looksOn(): `onCompanies(…)`; enemies/battle.ts on(): the companies' grounds
    const f = fight();
    stand(f, ON_A, 1);
    for (const id of B) expect(edgeBetween(f.w.ctx(), who(f, id), f.w.player), `${id} looks on while A fights`).toBe(false);
    stand(f, BETWEEN, 1.5); // (what was begun may land)
    const n = tells(f).length;
    for (const { id } of f.w.ninjas) {
      expect(edgeBetween(f.w.ctx(), who(f, id), f.w.player), `${id}`).toBe(true);
      expect(strike(f, id, 10), 'a spark, no more').toEqual({ applied: false, damage: 0, killed: false });
    }
    stand(f, BETWEEN, 7);
    expect(tells(f).length).toBe(n);
    expect(report(f).outside).toBeCloseTo(8.5, 1);
    expect(f.resets).toEqual([]);
    stand(f, BETWEEN, 1.6);
    expect(f.resets, 'ten seconds: it starts over, all of it').toEqual([G]);
  });
  it("each member keeps to his own company's ground", () => {
    // GUARDS ownGround() in heldGround(), and companyOf() in wrongSide() (closedGround)
    const f = fight(), ph = f.w.sim.physics;
    for (const [id, own, other] of [[7801, LAND_A, ON_B], [7803, LAND_B, ON_A]] as const) {
      const n = who(f, id), home = n.debug().post;
      expect(heldGround(ph, n), `${id}`).toEqual(own);
      expect(closedGround(ph, n)!(home, other.x, other.z), "the other's ground is closed to him").toBe(true);
      expect(closedGround(ph, n)!(home, home.x, home.z)).toBe(false);
    }
  });
  it('A fallen: its ground is ordinary ground, and the battle is won only when B has fallen too', () => {
    // GUARDS stations(): `c.down = true` / `setCompanyFallen(…)`; onCompanies(): `!down?.has(i)`; on(): `!c.down`
    const f = fight(), stranger = { id: 1, groupId: 5 }, ph = f.w.sim.physics;
    expect([ON_A, ON_B, BETWEEN].map((p) => wrongSide(ph, stranger, p.x, p.z))).toEqual([true, true, false]);
    for (const id of A) expect(strike(f, id, 999).killed).toBe(true);
    step(f, ON_A);
    expect(f.won).toEqual([]);
    expect(report(f).state).toBe('fighting');
    expect([ON_A, ON_B].map((p) => wrongSide(ph, stranger, p.x, p.z)), "A's is open to everybody, B's is not").toEqual([false, true]);
    const before = report(f).outside;
    stand(f, ON_A, 1);
    expect(report(f).outside, 'who stays there is still inside the battle (the Lead c274c8a6)').toBe(before);
    expect(tells(f, B)).toEqual([]);
    expect(until(f, ON_B, 20, () => tells(f, B).length > 0), 'B fights').toBe(true);
    expect(strike(f, 7803, 999).killed).toBe(true);
    step(f, ON_B);
    expect(f.won).toEqual([]);
    expect(strike(f, 7804, 999).killed).toBe(true);
    step(f, ON_B);
    expect(f.won).toEqual([G]);
    expect(wrongSide(ph, stranger, ON_B.x, ON_B.z)).toBe(false);
  });
  it("without keeps, standing 20 s on a fallen company's ground leaves the battle as he left it; 10 s on no company's ground resets it", () => {
    // GUARDS battle.ts step(): `onGround(spec.ground, p.pos.x, p.pos.z)` (the Lead c274c8a6)
    const f = fight();
    for (const id of A) expect(strike(f, id, 999).killed).toBe(true);
    stand(f, ON_A, 20);
    expect(f.resets, "on a fallen company's ground: still inside the battle").toEqual([]);
    expect(report(f).outside).toBe(0);
    stand(f, BETWEEN, 10.2);
    expect(f.resets, 'on ground of no company: resets after 10 s').toEqual([G]);
  });
  it('on a shared boundary between two companies, a waiting company still turns blows and takes no damage (Sol on c02421d3)', () => {
    // GUARDS shared/battle.ts turnsStandingBy(): `if (WAITING.get(ctx.physics)?.has(target.id)) return true`
    const companies = [{ ids: [7801], ground: [box3(-30, 0, 0, 0, 0, 20)] }, { ids: [7803], ground: [box3(0, 0, 0, 30, 0, 20)] }];
    const enemies = [red(7801, -26, 13), { ...red(7803, 5, 10), yaw: -PI / 2 }];
    expect(battleProblems(levelOf(enemies, { companies }))).toEqual([]);
    for (const x of [-0.01, 0]) {
      const f = build(enemies, { companies }, ON_A);
      wake(f);
      stand(f, ON_A, 0.2);
      const p = at(x, 0, 10);
      stand(f, p, 0.1);
      const n = who(f, 7803), box = n.bounds(), hp = n.hp();
      expect(standsBy(f.w.sim.physics, n), `x=${x}: B waits`).toBe(true);
      const y = (box.min.y + box.max.y) / 2, ctx = f.w.ctx();
      ctx.spawnProjectile(createCombatKit().shuriken(ctx, { ownerId: f.w.player.id, faction: 'player', pos: at(x, y, 10), vel: at(30, 0, 0), gravity: 0, hitKind: 'shuriken', damage: 10 }));
      stand(f, p, 0.5);
      expect(n.hp(), `x=${x}: takes no damage`).toBe(hp);
      expect(f.w.events('deflect', (v) => v.targetId === n.id).length, `x=${x}: turns the blow`).toBe(1);
    }
  });
  it('started over, the fallen company stands again and its ground is closed again', () => {
    // GUARDS restart(): `c.down = false` and its setCompanyFallen(…, false)
    const f = fight(), ph = f.w.sim.physics;
    for (const id of A) strike(f, id, 999);
    step(f, ON_A);
    expect(wrongSide(ph, { groupId: 5 }, ON_A.x, ON_A.z)).toBe(false);
    replace(f, four());
    f.b.restart(G);
    step(f, BETWEEN);
    expect(wrongSide(ph, { groupId: 5 }, ON_A.x, ON_A.z)).toBe(true);
    expect(f.w.ninjas.some((n) => standsBy(ph, n)), 'nobody waits before it begins').toBe(false);
  });
  it('with `keeps`: a wound and a fall in A are still there after B, and after ten seconds outside', () => {
    // GUARDS step(): `run.keeps` in the ten seconds' branch, for a battle whose ground is its companies'; Run.keeps read from wholeOf()'s ground
    const f = fight({ keeps: true });
    expect(strike(f, 7801, 999).killed).toBe(true);
    expect(strike(f, 7802, 5).applied).toBe(true);
    const hp = who(f, 7802).hp();
    const same = () => {
      expect(who(f, 7801).alive()).toBe(false);
      expect(who(f, 7802).hp()).toBe(hp);
      expect(f.resets).toEqual([]);
    };
    stand(f, ON_B, 5);
    same();
    stand(f, BETWEEN, 10.1);
    expect(report(f).state).toBe('waiting');
    same();
    expect(until(f, ON_A, 20, () => report(f).state === 'fighting')).toBe(true);
    same();
    expect(strike(f, 7802, 999).killed).toBe(true);
    stand(f, ON_B, 1);
    for (const id of B) expect(strike(f, id, 999).killed).toBe(true);
    step(f, ON_B);
    expect(f.won, 'the falls of both visits count').toEqual([G]);
  });
});

// ------------------------------------------------------------------------------------------------ the level check
describe('the level check', () => {
  const check = (rules: Rules, enemies = four(), more: Partial<Level> = {}) => battleProblems(levelOf(enemies, rules, more));
  const company = (ids: number[], ...ground: ReturnType<typeof box3>[]) => ({ ids, ground });
  it('two sound companies, with `keeps` or without: nothing', () => {
    // GUARDS partsOf(): every question is asked of the company's own members and ground (asked of the whole, "not one piece")
    expect(check({ companies: two() })).toEqual([]);
    expect(check({ companies: two(), keeps: true })).toEqual([]);
    expect(check({ ground: [box3(-30, 0, 0, 30, 0, 20)], keeps: true })).toEqual([]);
  });
  // GUARDS battleProblems() / groundProblems(): the line of each sentence
  const wrong: { name: string; rules: Rules; says: RegExp }[] = [
    { name: 'a member of no company', rules: { companies: [company([7801], ...LAND_A), company(B, ...LAND_B)] }, says: /7802 is in no company/ },
    { name: 'a member of two', rules: { companies: [company(A, ...LAND_A), company([7802, ...B], ...LAND_B)] }, says: /7802 is in 2 companies/ },
    { name: 'one who is no member', rules: { companies: [company([...A, 7999], ...LAND_A), company(B, ...LAND_B)] }, says: /company 1: 7999 is not one of/ },
    { name: 'a company of nobody', rules: { companies: [...two(), company([], box3(-30, 0, 30, -20, 0, 40))] }, says: /company 3 has no members/ },
    { name: 'a company without a ground', rules: { companies: [company(A, ...LAND_A), company(B)] }, says: /company 2 has no ground/ },
    { name: 'a ground in two pieces', rules: { companies: [company(A, ...LAND_A, box3(-30, 0, 30, -20, 0, 40)), company(B, ...LAND_B)] }, says: /company 1: its ground is not one piece/ },
    { name: 'a seam in one', rules: { companies: [company(A, ...LAND_A), company(B, box3(2, 0, 0, 16, 0, 20), box3(16.005, 0, 0, 30, 0, 20))] }, says: /company 2: .* 5 mm apart/ },
    { name: 'two that overlap', rules: { companies: [company(A, box3(-30, 0, 0, 3, 0, 20)), company(B, ...LAND_B)] }, says: /company 1: its ground overlaps that of company 2/ },
    { name: "a post on the other company's ground", rules: { companies: [company([7801, 7803], ...LAND_A), company([7802, 7804], ...LAND_B)] }, says: /company 1: the post of 7803 is outside its ground/ },
    { name: 'a ground of its own beside them', rules: { ground: [box3(-30, 0, 0, 30, 0, 20)], companies: two() }, says: /companies and a ground of its own/ },
    { name: 'an empty list', rules: { ground: [box3(-30, 0, 0, 30, 0, 20)], companies: [] }, says: /empty list of companies/ },
    { name: 'wounds kept without a ground', rules: { keeps: true }, says: /keeps its wounds but has no ground/ },
  ];
  it.each(wrong)('refused: $name', ({ rules, says }) => {
    expect(check(rules)).toContainEqual(expect.stringMatching(says));
  });
  it("refused: a company's ground over another battle's", () => {
    // GUARDS battleProblems(): `overlap(all, wholeOf(o).ground)`
    const other = { groupId: 79, gap: 0.4, ground: [box3(-34, 0, 5, -29, 0, 9)] };
    const l = levelOf([...four(), spawn(7901, at(-32, 0, 7), 0, { groupId: 79 })], { companies: two() });
    l.battles!.push(other);
    expect(battleProblems(l)).toEqual([expect.stringMatching(/its ground overlaps that of battle 79/)]);
  });
  it('refused by the company it concerns: deep water beside it, one from outside who sees into it, a sorcerer whose way leaves it', () => {
    // GUARDS groundProblems(): deepWater, outsiders and leavesGround, asked of `part.ground`
    const pool: Zone = { id: 9100, kind: 'deepWater', box: box3(31, -3, 5, 35, 3, 11) };
    expect(check({ companies: two() }, four(), { zones: [pool] })).toEqual([expect.stringMatching(/company 2: water deeper/)]);
    const archer = spawn(7901, at(-14, 0, -20), 0, { groupId: 79, class: 'archer', watch: [at(-14, 0, 0)] });
    expect(check({ companies: two() }, [...four(), archer])).toContainEqual(expect.stringMatching(/company 1: 7901 \(archer\)/));
    // (the two grounds meet at x = 0: he would never leave the two together, but he leaves his own)
    const meet = [company(A, box3(-30, 0, 0, 0, 0, 20)), company(B, box3(0, 0, 0, 30, 0, 20))];
    const flies = (to: Vec3) => check({ companies: meet }, [red(7801, -14, 9, { class: 'sorcerer', fightAt: to }), ...four().slice(1)]);
    expect(flies(at(6, 0, 9))).toEqual([expect.stringMatching(/company 1: 7801 would leave its ground/)]);
    expect(flies(at(-6, 0, 9))).toEqual([]);
  });
  it('the warnings name the company too', () => {
    // GUARDS battleWarnings(): partsOf()
    const boss: EnemySpawn = { id: 7950, kind: 'shogun', boss: 'shogun', pos: at(-14, 0, -15), yaw: 0, groupId: 90 };
    expect(battleWarnings(levelOf([...four(), boss], { companies: two() }))).toContainEqual(expect.stringMatching(/company 1: 7950 \(shogun\)/));
  });
  it('saves: dead members of an unwon company battle are not saved as dead, and a won one is', () => {
    // GUARDS runSave.ts heldBattles(): `b.ground || b.companies?.length` (the captain e6cd49aa)
    const l = levelOf(four(), { companies: two() });
    expect(persistableKilled([7801, 7802], [], new Set(), heldBattles(l, new Set()))).toEqual([]);
    expect(persistableKilled([7801, 7802, 7803, 7804], [], new Set(), heldBattles(l, new Set([G])))).toEqual([7801, 7802, 7803, 7804]);
  });
});

// ------------------------------------------------------------------------------------------------ neither
describe('without them nothing is different', () => {
  it('an ordinary battle, the fields absent or off: the same events, places, health and warnings, step for step, through a start over', () => {
    // GUARDS companiesOf(): `b.companies?.length`, Run.keeps: `!!spec.keeps`, wholeOf(): `if (!cs) return b`.
    // (It compares the two ways of saying "neither". Old code against new needs the base commit: COMPANIES.md)
    const ground = [box3(-10, 0, 0, 10, 0, 20)];
    const trace = (rules: Rules) => {
      const f = build([red(7801, -3, 8), red(7802, 3, 8), red(7803, 0, 12)], { ground, standBy: [{ id: 7803, fallen: 1 }], opening: { quiet: 1, first: 7801, alone: 3 }, ...rules }, at(0, 0, 3));
      wake(f);
      const rows: string[] = [];
      const note = () => void rows.push(JSON.stringify([f.w.ninjas.map((n) => [n.pos, n.hp(), n.debug().action]), report(f)]));
      stand(f, at(0, 0, 3), 8, note);
      strike(f, 7801, 999);
      strike(f, 7802, 5);
      stand(f, at(0, 0, 3), 6, note);
      stand(f, at(0, 0, -8), 10.2, note);
      return { rows, log: JSON.stringify(f.w.log), resets: f.resets, told: tells(f).map((e) => e.time) };
    };
    const a = trace({}), b = trace({ keeps: false, companies: [] });
    expect(a.told.length).toBeGreaterThan(2);
    expect(a.resets, 'without `keeps` it still starts over').toEqual([G]);
    expect(b).toEqual(a);
  });
  it('a battle is read as the very object the level has, and holds its members to its one ground', () => {
    // GUARDS wholeOf(): `if (!cs) return b`; ownGround(): `?? b.ground`
    const ground = [box3(-10, 0, 0, 10, 0, 20)], f = build([red(7801, 0, 8)], { ground }, at(0, 0, 3));
    expect(heldGround(f.w.sim.physics, who(f, 7801))).toBe(ground);
    expect(onGround(ground, 0, 3)).toBe(true);
    expect(standsBy(f.w.sim.physics, who(f, 7801))).toBe(false);
  });
});

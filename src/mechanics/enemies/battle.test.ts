// A heart battle is one fight on one ground: real reds, the real player. The ground is x −10 … 10, z 0 … 20; he comes from z < 0.
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import type { EnemySpawn, Level } from '../../core/contract';
import { applySaveToLevel } from '../../game/runSave';
import { battleProblems, setBattleAsleep, setBattleWon, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { LAUNCH } from '../shared/tuning';
import { aimedAt } from '../ronin/bots';
import { createBerserker } from '../berserker';
import { createCombatKit } from '../combat';
import { createSorcerer } from '../sorcerer';
import { isWisp, WispCoven } from '../wisp';
import { Battles, BATTLE } from './battle';
import { forgetSquad, squadFor } from './squad';
import { at, flatLevel, setupReal, solid, spawn, type World } from './testkit';

const PI = Math.PI;
const level = (ground = true): Level => ({ ...flatLevel([]), battles: [{ groupId: 78, gap: 0.4, ...(ground ? { ground: [box3(-10, 0, 0, 10, 0, 12), box3(-4, 0, 12, 4, 0, 20)] } : {}) }] });
/** A world of real reds whose level names them (the runner reads a battle's members from there). */
const world = (sp: EnemySpawn[], he: Vec3, l: Level): World => {
  l.spawns = { ...l.spawns, enemies: sp };
  return setupReal(sp, he, l, 0) as unknown as World;
};
const build = (z: number, l = level()) => world([spawn(7801, at(0, 0, 6), PI, { groupId: 78 }), spawn(7802, at(3, 0, 8), PI, { groupId: 78 })], at(0, 0, z), l);
const blow = (w: World, kind: 'shuriken' | 'swipe' | 'fire') => deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind, damage: 1, knockback: 0 }));
const stand = (w: World, z: number, secs: number, each: () => void = () => {}) => {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, { x: 0, y: 0, z });
    w.step(emptyInput());
    each();
  }
};

/** A boss as the runner sees one: only that he is, lives, and says whether he is in his fight. */
const kingOf = (w: World, boss: { on: boolean }) => ({ id: 9001, kind: 'shogun', faction: 'enemy', groupId: 99, notice: () => {}, pos: at(0, 0, 60), alive: () => true, hp: () => 50, maxHp: () => 50, update: () => {}, bounds: () => box3(-1, 0, 59, 1, 2, 61), view: () => w.ninjas[0].view(), receiveHit: () => ({ applied: false, damage: 0, killed: false }), bossInfo: () => ({ name: 'K', fortId: 1, engaged: boss.on, phase: 1 }) });

describe('one fight on one ground', () => {
  it('from outside nothing of his hurts or wakes them, and it shows as a turned blow; a step inside, it lands', () => {
    for (const kind of ['shuriken', 'swipe', 'fire'] as const) {
      const w = build(-1);
      w.run(0.1);
      const hp = w.ninjas[0].hp();
      const r = blow(w, kind);
      expect(r.applied).toBe(false);
      expect((r as { deflected?: boolean }).deflected, 'a spark, but no recoil for him').toBeUndefined();
      stand(w, -1, 3);
      expect(w.ninjas[0].hp(), kind).toBe(hp);
      expect(w.ninjas.map((n) => n.awareness()), kind).toEqual(['unaware', 'unaware']);
      expect(w.events('deflect').length).toBe(1);
      expect(w.events('hit').length).toBe(0);
      Object.assign(w.player.pos, { z: 0.5 });
      expect(blow(w, kind).applied, `${kind} from inside`).toBe(true);
    }
  });
  it('a throw belongs to the place he let it go from: a real shuriken let go inside lands though he has stepped out, one from outside is turned though he has stepped in', () => {
    for (const [from, to, counts] of [[0.6, -1.5, true], [-1, 1.5, false]] as const) for (let k = 0; k < 5; k++) {
      const w = build(from), n = w.ninjas[0], mine = () => w.events('throw', (e) => e.ownerId === w.player.id).length;
      w.run(0.1);
      let hp = n.hp(), left = -1;
      for (let i = 0; i < 120 && left < 0; i++) {
        Object.assign(n.pos, { x: k - 2, y: 0, z: 9 }); // (held in the line)
        Object.assign(w.player.pos, { x: 0, y: 0, z: from });
        hp = n.hp();
        w.step(aimedAt(w.player, n, [], i === 5 ? ['throw'] : []));
        if (mine()) left = i;
      }
      expect(left, 'he threw').toBeGreaterThan(0);
      expect(n.hp(), 'it is still in the air').toBe(hp);
      for (let i = 0; i < 60; i++) {
        Object.assign(n.pos, { x: k - 2, y: 0, z: 9 });
        Object.assign(w.player.pos, { x: 0, y: 0, z: to });
        w.step(emptyInput());
      }
      expect(n.hp() < hp, `let go at ${from}, he at ${to} as it lands`).toBe(counts);
      expect(w.events('deflect', (e) => e.targetId === n.id).length, 'turned: it sparks').toBe(counts ? 0 : 1);
      expect(deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'fire', damage: 1, knockback: 0 }), thrownFrom: at(0, 1, from) } as never).applied, 'the same for whatever else says where it was thrown from').toBe(counts);
    }
  });
  it('a real cast of Ink Fire, and its burst, belong to the place he cast it from, in both directions', () => {
    for (const [from, to, counts] of [[0.6, -1.5, true], [-1, 1.5, false]] as const) for (let k = 0; k < 3; k++) {
      const w = build(from), [n, m] = w.ninjas, bolts = () => w.events('throw', (e) => e.ownerId === w.player.id && e.kind === 'fireBolt').length;
      (w.player as unknown as { combat: { grantAbility(a: string): void } }).combat.grantAbility('fire');
      const hold = (z: number) => {
        Object.assign(n.pos, { x: k - 1, y: 0, z: 9 }); // (held in the line, the other beside him for the burst)
        Object.assign(m.pos, { x: k + 0.2, y: 0, z: 9.3 });
        Object.assign(w.player.pos, { x: 0, y: 0, z });
      };
      w.run(0.1);
      let hp = [0, 0];
      for (let i = 0; i < 180 && !bolts(); i++) {
        hold(from);
        hp = [n.hp(), m.hp()];
        w.step(aimedAt(w.player, n, [], i === 5 ? ['ability2'] : []));
      }
      expect(bolts(), 'he cast').toBe(1);
      expect([n.hp(), m.hp()], 'it is still in the air').toEqual(hp);
      for (let i = 0; i < 90; i++) {
        hold(to);
        w.step(emptyInput());
      }
      expect([n.hp() < hp[0], m.hp() < hp[1]], `cast at ${from}, he at ${to} as it bursts: direct and splash`).toEqual([counts, counts]);
    }
  });
  it('ground he left burning under a member: from outside it neither hurts nor sparks; he steps in, it burns', () => {
    const w = build(-1), fire = fireField(w.sim.physics);
    w.run(0.1);
    const n = w.ninjas[0], hp = n.hp();
    fire.ignite(w.ctx(), { ownerId: w.player.id, faction: 'player', pos: { ...n.pos }, radius: 12, duration: 20, hitKind: 'fire' });
    stand(w, -1, 3, () => fire.update(w.ctx()));
    expect(n.hp()).toBe(hp);
    expect(w.events('deflect').length).toBe(0);
    stand(w, 1, 3, () => fire.update(w.ctx()));
    expect(n.hp()).toBeLessThan(hp);
  });
  it('outside he is neither seen nor heard, 6 m before their eyes; without a ground they see him at once', () => {
    const w = build(-1), v = build(-1, level(false));
    stand(w, -1, 5);
    stand(v, -1, 5);
    expect(w.ninjas.every((n) => n.awareness() === 'unaware')).toBe(true);
    expect(v.ninjas.some((n) => n.awareness() === 'alert')).toBe(true);
  });
  it('during the fight, once he has stepped out, they begin nothing against him', () => {
    const w = build(3);
    stand(w, 3, 2);
    expect(w.ninjas.some((n) => n.awareness() === 'alert')).toBe(true);
    stand(w, -3, 1.5); // (what was begun may land)
    const n = w.events('enemyTelegraph').length;
    stand(w, -3, 6);
    expect(w.events('enemyTelegraph').length).toBe(n);
  });
  it('the seconds outside add up over the attempt; at ten it starts over, once, and a new attempt has all ten again', () => {
    const w = build(3), b = new Battles(w.sim.level), resets: number[] = [];
    const run = (z: number, s: number) => stand(w, z, s, () => resets.push(...b.step(w.ctx()).reset));
    run(-3, 12);
    expect(b.reports()[0], 'nothing has begun: no clock').toMatchObject({ state: 'waiting', outside: 0 });
    run(3, 2);
    for (let i = 0; i < 3; i++) { run(-3, 3); run(3, 1); }
    expect(resets).toEqual([]);
    expect(b.reports()[0].outside).toBeCloseTo(9, 1);
    run(-3, 1.2);
    expect(resets).toEqual([78]);
    expect(BATTLE.outside).toBe(10);
    expect(b.reports()[0].outside).toBeLessThan(0.3);
  });
  it('won when the last is down, said once; a squad forgotten is a new one', () => {
    const w = build(3), b = new Battles(w.sim.level), won: number[] = [];
    stand(w, 3, 1, () => won.push(...b.step(w.ctx()).won));
    for (const n of w.ninjas) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
    stand(w, 3, 1, () => won.push(...b.step(w.ctx()).won));
    expect(won).toEqual([78]);
    expect(b.reports()[0].state).toBe('won');
    const old = squadFor(w.sim.physics, 78);
    forgetSquad(w.sim.physics, 78);
    expect(squadFor(w.sim.physics, 78)).not.toBe(old);
    expect(squadFor(w.sim.physics, 78).turn).not.toBeNull();
  });
  it('its wisps: one as it begins, one from the named point 3 s after each fall, two at a time; won only when the last is gone', () => {
    const from = at(0, 0, 18), l = level();
    l.battles![0].wisps = { from };
    const w = build(6, l), b = new Battles(l), won: number[] = [];
    const wisps = () => w.sim.actors.filter(isWisp).filter((q) => q.active());
    let most = 0;
    const run = (s: number) => stand(w, 6, s, () => { won.push(...b.step(w.ctx()).won); most = Math.max(most, wisps().length); });
    run(0.2);
    expect(wisps().length, 'nothing before it begins').toBe(0);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    run(1);
    expect(wisps().length).toBe(1);
    expect(Math.hypot(wisps()[0].pos.x - from.x, wisps()[0].pos.z - from.z)).toBeLessThan(2);
    for (const n of w.ninjas) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
    run(6);
    expect(most).toBe(2);
    expect(won, 'the members are down, the wisps are not').toEqual([]);
    let killed = 0;
    for (let k = 0; k < 40 && !won.length; k++) {
      for (const q of wisps()) if (deliverHit(w.ctx(), q, makeHit(w.player, q, { kind: 'swipe', damage: 1, knockback: 0 })).applied) killed++;
      run(0.5);
    }
    expect(killed, 'one at the start and one for each of the two').toBe(3);
    expect(b.reports()[0].wisps).toEqual({ risen: 3, of: 3 });
    expect(won).toEqual([78]);
  });
  it('started over with its wisps taken out by the game: the next attempt has its first wisp again, and can be won', () => {
    const l = level();
    l.battles![0].wisps = { from: at(0, 0, 18) };
    const w = build(6, l), b = new Battles(l), won: number[] = [], resets: number[] = [];
    const run = (z: number, s: number) => stand(w, z, s, () => { const r = b.step(w.ctx()); won.push(...r.won); resets.push(...r.reset); });
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    run(6, 1);
    const first = w.sim.actors.filter(isWisp);
    expect(first.map((q) => q.groupId)).toEqual([78]);
    for (let i = 0; i < 700 && !resets.length; i++) run(-3, 1 / 60);
    expect(resets).toEqual([78]);
    expect(b.reports()[0].wisps).toEqual({ risen: 0, of: 3 });
    const list = w.sim.actors as unknown[];
    for (const q of first) if (list.includes(q)) list.splice(list.indexOf(q), 1); // (as the game takes a whole group out)
    w.ninjas[0].notice(w.ctx(), at(0, 0, 6), 'group');
    run(6, 1);
    expect(w.sim.actors.filter(isWisp).filter((q) => q.active()).length).toBe(1);
    for (const n of w.ninjas) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
    for (let k = 0; k < 40 && !won.length; k++) {
      for (const q of w.sim.actors.filter(isWisp)) if (q.alive()) deliverHit(w.ctx(), q, makeHit(w.player, q, { kind: 'swipe', damage: 1, knockback: 0 }));
      run(6, 0.5);
    }
    expect(won).toEqual([78]);
  });
  // ---- the same edge for everyone else
  const outsiders = (z: number) => {
    const w = world([spawn(7801, at(0, 0, 16), PI, { groupId: 78 }), spawn(7901, at(-3, 0, -9), 0, { groupId: 79 }), spawn(7902, at(3, 0, -9), 0, { groupId: 79 })], at(0, 0, z), level());
    return { w, out: w.ninjas.filter((n) => n.id > 7900) };
  };
  it('chased by two onto the ground: they lose him, never set foot on it, begin nothing, and nothing of his reaches them, 20 of 20', () => {
    for (let k = 0; k < 20; k++) {
      const { w, out } = outsiders(-5);
      stand(w, -5, 1 + k * 0.05);
      expect(out.every((n) => n.awareness() === 'alert'), `run ${k}: they are after him`).toBe(true);
      stand(w, 2 + (k % 5), 1.2);
      const tells = w.events('enemyTelegraph', (e) => Number(e.enemyId) > 7900).length;
      stand(w, 2 + (k % 5), 14, () => { for (const n of out) if (n.pos.z >= 0 && Math.abs(n.pos.x) <= 10) throw new Error(`run ${k}: ${n.id} on the ground at ${n.pos.x.toFixed(2)}, ${n.pos.z.toFixed(2)}`); });
      expect(w.events('enemyTelegraph', (e) => Number(e.enemyId) > 7900).length, `run ${k}`).toBe(tells);
      expect(out.some((n) => n.awareness() === 'alert'), `run ${k}`).toBe(false);
      const hp = out[0].hp();
      expect(deliverHit(w.ctx(), out[0], makeHit(w.player, out[0], { kind: 'shuriken', damage: 1, knockback: 0 }))).toEqual({ applied: false, damage: 0, killed: false });
      expect(out[0].hp()).toBe(hp);
    }
  });
  it('an ambush beside it is not sprung by a player on it; once the battle is won it is ordinary ground', () => {
    const w = world([spawn(7801, at(0, 0, 18), PI, { groupId: 78 }), spawn(7911, at(-14, 0, 3), PI, { groupId: 80, ambush: { at: at(-8, 0, 3), radius: 4 } })], at(-8, 0, 3), level());
    const here = (s: number) => { for (let i = 0; i < s * 60; i++) { w.player.health.hp = w.player.health.max; Object.assign(w.player.pos, { x: -8, y: 0, z: 3 }); w.step(emptyInput()); } };
    here(2);
    expect(w.events('ambush').length).toBe(0);
    new Battles(w.sim.level).setWon(w.sim.physics, 78);
    here(1);
    expect(w.events('ambush').length).toBe(1);
  });
  it('the other direction: on the ground nothing new of an outsider reaches him; only what was warned of before he stepped on it lands', () => {
    const { w } = outsiders(-5), theirShots = new Set<number>();
    w.sim.events.on('throw', (e) => { if (e.ownerId > 7900) theirShots.add(e.projectileId); });
    stand(w, -5, 6);
    expect(w.events('hit', (e) => Number(e.attackerId) > 7900 && e.targetId === w.player.id).length, 'they do hit him outside').toBeGreaterThan(0);
    stand(w, 5, 1.5); // (what was begun may land)
    const theirs = () => w.events('hit', (e) => Number(e.attackerId) > 7900 && e.targetId === w.player.id).length, before = theirs();
    stand(w, 5, 12);
    expect(theirs()).toBe(before);
    expect(w.sim.projectiles.filter((q) => theirShots.has(q.id) && q.alive() && !q.view().stuck)).toEqual([]);
  });
  it('a member who waits unseen counts as living: the battle is not won without it', () => {
    const w = build(3), b = new Battles(w.sim.level), won: number[] = [];
    stand(w, 3, 1, () => won.push(...b.step(w.ctx()).won));
    const waiting = w.ninjas[1];
    (waiting as unknown as { alive: () => boolean }).alive = () => false; // (as a white between, or before, its portals)
    deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'swipe', damage: 999, knockback: 0 }));
    stand(w, 3, 3, () => won.push(...b.step(w.ctx()).won));
    expect(waiting.hp()).toBeGreaterThan(0);
    expect(won).toEqual([]);
    expect(b.reports()[0].state).toBe('fighting');
  });
  it('up: two at once, the third waits, and comes when either of them falls', () => {
    for (const falls of [0, 1]) {
      const l = level();
      l.battles![0].up = { max: 2 };
      const w = world([0, 1, 2].map((k) => spawn(7801 + k, at(k * 3 - 3, 0, 8), PI, { groupId: 78 })), at(0, 0, -8), l);
      w.run(0.1);
      const sq = squadFor(w.sim.physics, 78), third = 7803;
      for (let i = 0; i < 30; i++) expect(sq.mayRise(w.ctx(), third)).toBe(false);
      const n = w.ninjas[falls];
      Object.assign(w.player.pos, { z: 3 });
      deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
      expect(sq.mayRise(w.ctx(), third)).toBe(true);
    }
  });
  it('a boss in his fight outranks it: it sleeps, starts over if it was begun, counts no time, and wakes 3 s after', () => {
    const w = build(3), b = new Battles(w.sim.level), resets: number[] = [];
    const boss = { on: true };
    const king = kingOf(w, boss);
    const run = (z: number, s: number) => stand(w, z, s, () => { resets.push(...b.step({ ...w.ctx(), actors: [...w.ctx().actors, king] } as never).reset); });
    boss.on = false;
    run(3, 2);
    expect(b.reports()[0].state).toBe('fighting');
    boss.on = true;
    run(3, 0.1);
    expect(resets, 'the game brings them back whole').toEqual([78]);
    expect(b.reports()[0]).toMatchObject({ state: 'asleep', outside: 0 });
    expect(blow(w, 'swipe'), 'nobody hurts a sleeper').toEqual({ applied: false, damage: 0, killed: false });
    const tells = w.events('enemyTelegraph').length;
    run(3, 12);
    expect(w.events('enemyTelegraph').length - tells, 'only what was begun').toBeLessThanOrEqual(2);
    expect(w.ninjas.every((n) => n.awareness() === 'unaware')).toBe(true);
    run(-3, 12);
    expect(b.reports()[0].outside).toBe(0);
    boss.on = false;
    run(-3, 2.9);
    expect(b.reports()[0].state).toBe('asleep');
    run(-3, 0.2);
    expect(b.reports()[0].state).toBe('waiting');
    run(3, 3);
    expect(b.reports()[0].state).toBe('fighting');
    expect(resets).toEqual([78]);
  });
  it('without a ground it sleeps in his fight too: nothing begins but what was warned of, nobody is hurt or brought back, and it wakes 3 s after with its quiet', () => {
    // GUARDS enemies/battle.ts step(): no `!spec.ground` before the sleep, and `touched && spec.ground` (the Lead ed9a51b7)
    const l = flatLevel([]);
    l.battles = [{ groupId: 78, gap: 0.4, opening: { quiet: 1.5, alone: 5 } }];
    const w = world([-3, 0, 3].map((x, k) => spawn(7801 + k, at(x, 0, 8), PI, { groupId: 78 })), at(0, 0, 3), l), b = new Battles(w.sim.level), resets: number[] = [], boss = { on: false }, king = kingOf(w, boss);
    const run = (s: number, z = 3) => stand(w, z, s, () => { resets.push(...b.step({ ...w.ctx(), actors: [...w.ctx().actors, king] } as never).reset); });
    const [down, hurt, whole] = w.ninjas, tells = () => w.events('enemyTelegraph').length;
    run(2);
    expect(b.reports()[0].state).toBe('fighting');
    deliverHit(w.ctx(), down, makeHit(w.player, down, { kind: 'swipe', damage: 999, knockback: 0 }));
    deliverHit(w.ctx(), hurt, makeHit(w.player, hurt, { kind: 'swipe', damage: 5, knockback: 0 }));
    const left = hurt.hp();
    run(0.1);

    boss.on = true;
    run(0.1);
    expect(b.reports()[0].state).toBe('asleep');
    for (const n of [hurt, whole]) for (const kind of ['swipe', 'shuriken'] as const) expect(deliverHit(w.ctx(), n, makeHit(w.player, n, { kind, damage: 5, knockback: 0 })).applied, `${n.id}, ${kind}`).toBe(false);
    const before = tells();
    run(12);
    expect(tells() - before, 'only what was begun').toBeLessThanOrEqual(1);
    expect([hurt, whole].every((n) => n.awareness() !== 'alert')).toBe(true);
    expect(down.alive(), 'the fallen stays down').toBe(false);
    expect(hurt.hp(), 'the wounded stays wounded').toBe(left);

    boss.on = false;
    run(2.8);
    expect(b.reports()[0].state).toBe('asleep');
    run(0.4);
    expect(b.reports()[0].state).not.toBe('asleep');
    for (let i = 0; i < 12 * 60 && b.reports()[0].state !== 'fighting'; i++) run(1 / 60);
    expect(b.reports()[0].state, 'he is seen again, and it begins').toBe('fighting');
    const quiet = tells();
    run(1.4);
    expect(tells() - quiet, 'its usual quiet start').toBe(0);
    for (const n of [hurt, whole]) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
    run(0.1);
    expect(b.reports()[0].state, 'the one who fell before counts').toBe('won');
    expect(resets, 'nobody is ever asked back').toEqual([]);
  });
  it.each([['who stands by', { standBy: [{ id: 7801, fallen: 1 }] }], ['who is to be first', { opening: { quiet: 0.5, first: 7801, alone: 5 } }]] as const)('an old wound from before the sleep: he %s still is', (_n, rules) => {
    // GUARDS enemies/battle.ts begin(): hurt(), not `hp < maxHp`
    const l = flatLevel([]);
    l.battles = [{ groupId: 78, gap: 0.4, ...rules } as never];
    const w = world([-3, 3].map((x, k) => spawn(7801 + k, at(x, 0, 8), PI, { groupId: 78 })), at(0, 0, 3), l), b = new Battles(w.sim.level), boss = { on: false }, king = kingOf(w, boss), he = w.ninjas[0];
    const run = (s: number, z = 3) => stand(w, z, s, () => void b.step({ ...w.ctx(), actors: [...w.ctx().actors, king] } as never));
    const swipe = (damage: number) => deliverHit(w.ctx(), he, makeHit(w.player, he, { kind: 'swipe', damage, knockback: 0 }));
    run(0.1, -40);
    swipe(5); // (as it begins: this one counts, and he takes part in that attempt)
    const left = he.hp();
    expect(left).toBeLessThan(he.maxHp());
    run(0.2, -40);
    boss.on = true;
    run(1, -40);
    expect(b.reports()[0].state).toBe('asleep');
    boss.on = false;
    run(3.3, -40);
    expect(b.reports()[0].state, 'awake, and an old wound begins nothing').toBe('waiting');
    for (let i = 0; i < 12 * 60 && b.reports()[0].state !== 'fighting'; i++) run(1 / 60);
    expect(b.reports()[0].state).toBe('fighting');
    expect(he.hp(), 'the wound is still there').toBe(left);
    if ('standBy' in rules) {
      expect(standsBy(w.sim.physics, he), 'he stands by').toBe(true);
      swipe(5);
      expect(he.hp(), 'and his first blow is turned').toBe(left);
    } else {
      for (let i = 0; i < 20 * 60 && !w.events('enemyTelegraph').length; i++) run(1 / 60);
      expect((w.events('enemyTelegraph')[0]?.p as { enemyId?: number })?.enemyId, 'the first warning is his').toBe(7801);
    }
  });
  it('asleep, its ground is ordinary ground: an outsider follows him onto it', () => {
    const { w, out } = outsiders(-5);
    stand(w, -5, 1);
    setBattleAsleep(w.sim.physics, 78, true);
    let near = Infinity;
    stand(w, 5, 6, () => { near = Math.min(near, ...out.map((n) => Math.abs(n.pos.z - 5) + Math.abs(n.pos.x))); });
    expect(near).toBeLessThan(3);
  });
  it('it does not wake under one from outside who fights on its ground: he sees, strikes and is hit there; when he is down or gone, it wakes', () => {
    // GUARDS battle.ts step(): `this.visited(...)` (the ronin coder, f7e88f27)
    for (const end of ['down', 'gone home'] as const) {
      const { w, out } = outsiders(-5), b = new Battles(w.sim.level), boss = { on: true }, king = kingOf(w, boss);
      const run = (z: number, s: number) => stand(w, z, s, () => void b.step({ ...w.ctx(), actors: [...w.ctx().actors, king] } as never));
      const here = () => out.filter((n) => n.alive() && n.awareness() === 'alert' && n.pos.z >= 0 && Math.abs(n.pos.x) <= 10);
      run(-5, 1);
      run(5, 5);
      expect(here().length, `${end}: they came after him`).toBeGreaterThan(0);
      boss.on = false;
      const tells = w.events('enemyTelegraph', (e) => Number(e.enemyId) > 7900).length;
      run(5, BATTLE.wakeAfter + 4);
      expect(here().length, end).toBeGreaterThan(0);
      expect(b.reports()[0].state, `${end}: under them it sleeps on`).toBe('asleep');
      expect(w.events('enemyTelegraph', (e) => Number(e.enemyId) > 7900).length, `${end}: they strike at him`).toBeGreaterThan(tells);
      expect(deliverHit(w.ctx(), here()[0], makeHit(w.player, here()[0], { kind: 'swipe', damage: 1, knockback: 0 })).applied, `${end}: and he hits them`).toBe(true);
      if (end === 'down') for (const n of out) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
      else for (const n of out) Object.assign(n.pos, at(n.id === 7901 ? -3 : 3, 0, -9));
      run(5, 1 / 60);
      expect(b.reports()[0].state, `${end}: awake`).not.toBe('asleep');
    }
  });
  it('a boss engaged and the player on the ground: the boss strikes him and his men see him, 20 of 20; his fight over, nothing of the battle acts for 3 s', () => {
    let under = 0;
    for (let k = 0; k < 20; k++) {
      const { w, out } = outsiders(-5), b = new Battles(w.sim.level), boss = { on: true }, king = kingOf(w, boss), z = 1 + (k % 8);
      const turn = () => { b.step({ ...w.ctx(), actors: [...w.ctx().actors, king] } as never); };
      stand(w, -5, 1 + k * 0.05, turn);
      let seen = 0;
      stand(w, z, 3, () => { turn(); if (out.some((n) => n.awareness() === 'alert')) seen++; });
      expect(seen, `run ${k}: his men are after him on it`).toBeGreaterThan(170);
      w.player.health.invuln = 0;
      expect(deliverHit(w.ctx(), w.player, makeHit(king as never, w.player, { kind: 'enemySlash', damage: 1, knockback: 0 })).applied, `run ${k}: the boss's hit lands`).toBe(true);
      boss.on = false;
      const n = w.ninjas.find((q) => q.id === 7801)!, before = w.events('enemyTelegraph', (e) => e.enemyId === 7801).length;
      stand(w, z, 2.9, () => { turn(); expect(n.awareness()).toBe('unaware'); });
      expect(w.events('enemyTelegraph', (e) => e.enemyId === 7801).length).toBe(before);
      // (1 m inside the edge they may all be a step outside for a moment: then it may wake)
      let always = true;
      stand(w, z, 4, () => { turn(); if (!out.some((m) => m.pos.z >= 0 && Math.abs(m.pos.x) <= 10)) always = false; });
      if (always) under++;
      if (always) expect(b.reports()[0].state, `run ${k}: under the boss's men, who fight on there, it sleeps on`).toBe('asleep');
      for (const m of out) deliverHit(w.ctx(), m, makeHit(w.player, m, { kind: 'swipe', damage: 999, knockback: 0 }));
      stand(w, z, 4, turn);
      expect(n.awareness(), `run ${k}: then it wakes by its ordinary rules`).toBe('alert');
    }
    expect(under, 'runs with one of them on it all the time').toBeGreaterThanOrEqual(12);
  });
  it('a loaded run: the list is right before the first step', () => {
    const l = level();
    l.battles![0].wisps = { from: at(0, 0, 18) };
    const w = build(-1, l), b = new Battles(l);
    expect(b.reports()).toEqual([{ groupId: 78, state: 'waiting', outside: 0, wisps: { risen: 0, of: 3 } }]);
    b.setWon(w.sim.physics, 78);
    expect(b.reports()).toEqual([{ groupId: 78, state: 'won', outside: 0, wisps: { risen: 3, of: 3 } }]);
  });
  it('built before the save is applied, it counts everyone: a won battle stays in the list, and a survivor alone does not win one that is not', () => {
    // (the rule at battle.ts constructor; that the game keeps to this order is guarded by the game shell's own row)
    const loaded = (killed: number[]) => {
      const l = level();
      l.spawns = { ...l.spawns, enemies: [spawn(7801, at(0, 0, 6), PI, { groupId: 78 }), spawn(7802, at(3, 0, 8), PI, { groupId: 78 }), spawn(7803, at(-3, 0, 8), PI, { groupId: 78 })] };
      const b = new Battles(l);
      l.spawns.enemies = l.spawns.enemies.filter((e) => !killed.includes(e.id)); // (as a loader that knew no battles would: the game's own keeps an unwon one whole)
      return { b, w: world(l.spawns.enemies, at(0, 0, 5), l) };
    };
    const won = loaded([7801, 7802, 7803]);
    won.b.setWon(won.w.sim.physics, 78);
    expect(won.b.reports()).toEqual([{ groupId: 78, state: 'won', outside: 0 }]);
    const { b, w } = loaded([7801, 7802]), out: number[] = [], reset: number[] = [];
    const turn = () => { const r = b.step(w.ctx()); out.push(...r.won); reset.push(...r.reset); };
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    stand(w, 5, 1, turn);
    deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'swipe', damage: 999, knockback: 0 }));
    stand(w, 5, BATTLE.missing + 0.5, turn);
    expect(out, 'not for a third of the fight').toEqual([]);
    expect(reset, 'the game is asked for the others').toContain(78);
  });
  it('without a ground: who is dead in the save has fallen, nobody is asked back, and after a death it begins anew although it was won', () => {
    // GUARDS battle.ts step(): `if (!spec.ground) for ...`, `fell`; restart(): `|| !r.spec.ground` (the game shell coder, 02602e2c)
    const all = () => [spawn(7801, at(0, 0, 6), PI, { groupId: 78 }), spawn(7802, at(3, 0, 8), PI, { groupId: 78 }), spawn(7803, at(-3, 0, 8), PI, { groupId: 78 })];
    const l = level(false);
    l.spawns = { ...l.spawns, enemies: all() };
    const b = new Battles(l);
    applySaveToLevel(l, { beaten: [], killed: [7801], spent: [] } as never);
    const w = world(l.spawns.enemies, at(0, 0, -30), l), won: number[] = [], reset: number[] = [];
    const turn = () => { const r = b.step(w.ctx()); won.push(...r.won); reset.push(...r.reset); };
    stand(w, -30, 5, turn);
    expect(b.reports()[0].state, 'a dead one of the save does not begin it').toBe('waiting');
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    stand(w, 3, 5, turn);
    expect(b.reports()[0].state).toBe('fighting');
    expect([reset, b.missing()]).toEqual([[], [{ groupId: 78, now: 0, ever: 0 }]]);
    for (const n of w.ninjas) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
    stand(w, 3, 5, turn);
    expect([won, reset, b.reports()[0].state]).toEqual([[78], [], 'won']);
    b.restart(78);
    expect(b.reports()[0].state).toBe('waiting');
    stand(w, 3, 5, turn); // (the old dead still lie there)
    const fresh = world(all(), at(0, 0, 3), level(false));
    fresh.run(0.1);
    for (const n of fresh.ninjas) n.notice(fresh.ctx(), fresh.player.pos, 'group');
    b.step(fresh.ctx());
    expect([won, reset, b.reports()[0].state], 'they share a turn again').toEqual([[78], [], 'fighting']);
  });
  it('everyone left stands by: one of them joins and fights, the other goes on waiting; with a ground and without', () => {
    // GUARDS battle.ts rules(): `left.every(...)`
    for (const ground of [true, false]) {
      const l = level(ground);
      l.battles![0].standBy = [{ id: 7802, fallen: 2 }, { id: 7803, fallen: 2 }];
      const w = world([spawn(7801, at(0, 0, 6), PI, { groupId: 78 }), spawn(7802, at(3, 0, 9), PI, { groupId: 78 }), spawn(7803, at(-3, 0, 9), PI, { groupId: 78 })], at(0, 0, 4), l);
      const b = new Battles(l), standing = () => w.ninjas.filter((n) => n.alive() && standsBy(w.sim.physics, n)).map((n) => n.id);
      for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
      stand(w, 4, 1, () => void b.step(w.ctx()));
      expect(standing(), 'as long as one of the others fights').toEqual([7802, 7803]);
      deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'swipe', damage: 999, knockback: 0 }));
      const t = w.sim.time;
      stand(w, 4, 10, () => void b.step(w.ctx()));
      expect(standing(), ground ? 'on a ground' : 'without one').toEqual([7803]);
      expect(w.events('enemyTelegraph', (e) => e.enemyId === 7802).filter((e) => e.time > t).length, 'he attacks').toBeGreaterThan(0);
    }
  });
  it('two fall at once and one of two standers is due for it: he joins, the other goes on waiting; with a ground and without', () => {
    // GUARDS battle.ts rules(): that `left.every(...)` is asked after all who are due have joined (Sol on 4860d949)
    for (const ground of [true, false]) for (const [first, second] of [[3, 2], [2, 3]]) {
      const l = level(ground);
      l.battles![0].standBy = [{ id: 7803, fallen: first }, { id: 7804, fallen: second }];
      const w = world([spawn(7801, at(0, 0, 6), PI, { groupId: 78 }), spawn(7802, at(2, 0, 7), PI, { groupId: 78 }), spawn(7803, at(3, 0, 10), PI, { groupId: 78 }), spawn(7804, at(-3, 0, 10), PI, { groupId: 78 })], at(0, 0, 4), l);
      const b = new Battles(l), standing = () => w.ninjas.filter((n) => n.alive() && standsBy(w.sim.physics, n)).map((n) => n.id);
      for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
      stand(w, 4, 1, () => void b.step(w.ctx()));
      expect(standing()).toEqual([7803, 7804]);
      for (const n of w.ninjas.slice(0, 2)) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
      stand(w, 4, 2, () => void b.step(w.ctx()));
      expect(standing(), `${ground ? 'on a ground' : 'without one'}, due at ${first} and ${second}`).toEqual([first === 3 ? 7803 : 7804]);
    }
  });
  it('its only member falls before it has begun, in the very step a boss begins: won all the same; with a wisp to come it sleeps', () => {
    // GUARDS battle.ts over(): the line about 'waiting' (Sol on 4860d949)
    for (const wisps of [false, true]) {
      const l = level();
      if (wisps) l.battles![0].wisps = { from: at(0, 0, 18) };
      const w = world([spawn(7801, at(0, 0, 11), 0, { groupId: 78 })], at(0, 0, 1), l), b = new Battles(l), boss = { on: false }, king = kingOf(w, boss), n = w.ninjas[0];
      const step = () => { w.step(emptyInput()); return b.step({ ...w.ctx(), actors: [...w.ctx().actors, king] } as never); };
      for (let i = 0; i < 5; i++) step();
      expect(b.reports()[0].state).toBe('waiting');
      deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 999, knockback: 0 }));
      boss.on = true;
      const r = step();
      expect([r.won, r.reset, b.reports()[0].state], wisps ? 'a wisp to come' : 'nobody left').toEqual(wisps ? [[], [78], 'asleep'] : [[78], [], 'won']);
    }
  });
  it('away(): null inside, counts cumulative left and per-trip visit outside, hits 0 on the reset step then null', () => {
    // GUARDS Battles.away() (Game shell 356c7e5a, Lead 903e1fbd)
    const l = level(true);
    const w = world([spawn(7801, at(0, 0, 10), PI, { groupId: 78 })], at(0, 0, 4), l), b = new Battles(l);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    stand(w, 4, 0.5, () => void b.step(w.ctx()));
    expect(b.away(), 'inside ground').toBeNull();
    // Trip 1: 7 s outside -> left ~3 s, of = 10, visit ~7 s
    stand(w, -5, 7, () => void b.step(w.ctx()));
    const a1 = b.away()!;
    expect(a1.groupId).toBe(78);
    expect(a1.of).toBe(BATTLE.outside);
    expect(a1.left).toBeCloseTo(3, 1);
    expect(a1.visit).toBeCloseTo(7, 1);
    // Back inside -> null immediately, visit resets
    stand(w, 4, 0.5, () => void b.step(w.ctx()));
    expect(b.away(), 'back inside').toBeNull();
    // Trip 2: 1 s outside -> left ~2 s (cumulative!), visit ~1 s (this trip only!)
    stand(w, -5, 1, () => void b.step(w.ctx()));
    const a2 = b.away()!;
    expect(a2.left).toBeCloseTo(2, 1);
    expect(a2.visit).toBeCloseTo(1, 1);
    // Remaining ~2 s outside -> hits left = 0 on the exact reset step, then null on the next step
    let onReset: ReturnType<Battles['away']> = null;
    for (let i = 0; i < 60 * 4; i++) {
      Object.assign(w.player.pos, { z: -5 });
      w.step(emptyInput());
      const res = b.step(w.ctx());
      if (res.reset.includes(78)) { onReset = b.away(); break; }
    }
    expect(onReset?.left, 'hits 0 on reset step').toBe(0);
    // (as HeartBattles.putBack does on reset: fresh unaware enemy replaces the alert one; even with player outside at z=-5, away() is null)
    const fresh = world([spawn(7801, at(0, 0, 10), PI, { groupId: 78 })], at(0, 0, -5), l);
    fresh.step(emptyInput());
    b.step(fresh.ctx());
    expect(b.away(), 'null on next step after reset').toBeNull();
  });
  it('his first blow begins it for all: three who look away from one another, one assassinated: the others are awake in that step, and he takes no second, 20 of 20', () => {
    // GUARDS battle.ts step(): `if (struck && spec.ground ...)` (the Lead, ccbc86c6)
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * 2 * PI, spots = [0, 1, 2].map((i) => ({ x: Math.sin(a + (i * 2 * PI) / 3) * 5, z: 6 + Math.cos(a + (i * 2 * PI) / 3) * 5, yaw: a + (i * 2 * PI) / 3 }));
      const w = world(spots.map((q, i) => spawn(7801 + i, at(q.x, 0, q.z), q.yaw, { groupId: 78 })), at(0, 0, 6), level()), b = new Battles(w.sim.level), victim = w.ninjas[k % 3], others = w.ninjas.filter((n) => n !== victim);
      const step = () => { w.player.health.hp = w.player.health.max; Object.assign(w.player.pos, at(0, 0, 6)); w.step(emptyInput()); b.step(w.ctx()); };
      step();
      expect(others.every((n) => n.awareness() !== 'alert'), `run ${k}: not yet`).toBe(true);
      expect(deliverHit(w.ctx(), victim, makeHit(w.player, victim, { kind: 'assassination', damage: 999, knockback: 0 })).killed).toBe(true);
      const t0 = w.sim.time;
      b.step(w.ctx());
      expect(b.reports()[0].state).toBe('fighting');
      expect(others.map((n) => n.awareness()), `run ${k}: awake at once`).toEqual(['alert', 'alert']);
      expect(others.some((n) => n.canBeAssassinatedBy(w.player)), `run ${k}`).toBe(false);
      // (he turns at his ordinary speed, and then may walk off to one side of him)
      const off = (n: (typeof others)[number]) => { const d = n.yaw - Math.atan2(-n.pos.x, 6 - n.pos.z); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); }, least = others.map(() => Infinity);
      for (let i = 0; i < 0.5 * 60 - 1; i++) {
        step();
        others.forEach((n, m) => { least[m] = Math.min(least[m], off(n)); });
      }
      expect(w.events('enemyTelegraph').length, `run ${k}: nobody warns for 0.5 s`).toBe(0);
      expect(Math.max(...least), `run ${k}: turned to him within that time`).toBeLessThan(0.2);
      for (let i = 0; i < 6 * 60 && !w.events('enemyTelegraph').length; i++) step();
      expect(w.events('enemyTelegraph').length, `run ${k}: then they fight`).toBeGreaterThan(0);
      expect(w.sim.time - t0).toBeGreaterThanOrEqual(0.5 - 1e-6);
    }
  });
  it('it wakes on time under one far above its ground, and after a minute under one who never leaves it', () => {
    // GUARDS battle.ts BATTLE.visitor: `dy` and `s` (Sol on 1f1c00bf: one 30 m up kept it asleep for good)
    for (const [y, longest] of [[30, 0], [0, BATTLE.visitor.s]] as const) {
      const w = build(-1), b = new Battles(w.sim.level), boss = { on: true }, king = kingOf(w, boss);
      const other = { ...kingOf(w, { on: false }), id: 9555, kind: 'ninja', groupId: 98, pos: at(0, y, 5), awareness: () => 'searching', bossInfo: undefined };
      const run = (s: number) => stand(w, -1, s, () => void b.step({ ...w.ctx(), actors: [...w.ctx().actors, king, other] } as never));
      run(0.1);
      expect(b.reports()[0].state).toBe('asleep');
      boss.on = false;
      run(BATTLE.wakeAfter + Math.max(0, longest - 1));
      if (longest) expect(b.reports()[0].state, `${y} m up: still under him`).toBe('asleep');
      run(1.5);
      expect(b.reports()[0].state, `${y} m up: awake`).not.toBe('asleep');
    }
  });
  it('it wakes after a minute under two who still fight him there: its own opening holds, and 2 s later nothing comes from them any more', () => {
    // GUARDS battle.ts BATTLE.visitor.s, and that the opening's quiet runs from the step it begins (the Lead, 72552c7c)
    const { w, out } = outsiders(-5), quiet = 1.5;
    w.sim.level.battles![0].opening = { quiet, first: 7801, alone: 6 };
    const b = new Battles(w.sim.level), boss = { on: true }, king = kingOf(w, boss);
    let woke = NaN, began = NaN;
    const run = (z: number, s: number) => stand(w, z, s, () => {
      b.step({ ...w.ctx(), actors: [...w.ctx().actors, king] } as never);
      const now = b.reports()[0].state;
      if (!boss.on && Number.isNaN(woke) && now !== 'asleep') woke = w.sim.time;
      if (Number.isNaN(began) && now === 'fighting') began = w.sim.time;
      for (const n of out) n.health.heal(99);
    });
    run(-5, 1);
    run(5, 5);
    boss.on = false;
    const from = w.sim.time;
    run(5, BATTLE.wakeAfter + BATTLE.visitor.s + 1);
    expect(woke - from, 'it wakes').toBeGreaterThan(0);
    run(5, 12);
    const tells = w.events('enemyTelegraph', () => true), his = tells.filter((e) => Number(e.p.enemyId) === 7801), theirs = tells.filter((e) => Number(e.p.enemyId) > 7900);
    expect(theirs.filter((e) => e.time > from && e.time < woke).length, 'they fought him until then').toBeGreaterThan(5);
    expect(theirs.filter((e) => e.time > woke + 2).map((e) => e.time - woke), 'nothing of theirs 2 s later').toEqual([]);
    expect(began, 'and it begins').toBeGreaterThanOrEqual(woke);
    expect(his.length, 'with a warning of its own').toBeGreaterThan(0);
    expect(his[0].time - began, 'after its quiet').toBeGreaterThanOrEqual(quiet - 1e-6);
  });
  it('his first blow also wakes one who lies in ambush, found or not: alert in that step, no second assassination, and he fights', () => {
    // GUARDS ninja.ts rouse(), battle.ts tell() (Sol on 1f1c00bf: a lying red is deaf to a mate's shout)
    for (const beside of [false, true]) {
      const lying = spawn(7802, at(4, 0, 10), PI, { groupId: 78, ambush: { at: at(-8, 0, 2), radius: 1 } }), he = beside ? at(4, 0, 11.2) : at(0, 0, 7.2);
      const w = world([spawn(7801, at(0, 0, 6), PI, { groupId: 78 }), lying], he, level()), b = new Battles(w.sim.level), [first, n] = w.ninjas;
      const step = () => { w.player.health.hp = w.player.health.max; Object.assign(w.player.pos, he); w.step(emptyInput()); b.step(w.ctx()); };
      for (let i = 0; i < 20; i++) step();
      expect([n.awareness(), n.inAmbush()], 'he lies in wait').toEqual(['unaware', true]);
      deliverHit(w.ctx(), first, makeHit(w.player, first, { kind: 'assassination', damage: 999, knockback: 0 }));
      b.step(w.ctx());
      expect(n.awareness(), beside ? 'found' : 'not found').toBe('alert');
      expect(n.canBeAssassinatedBy(w.player)).toBe(false);
      for (let i = 0; i < 0.5 * 60 - 1; i++) step();
      expect(w.events('enemyTelegraph').length, 'nobody warns for 0.5 s').toBe(0);
      expect(n.awareness(), 'through his rise').toBe('alert');
      for (let i = 0; i < 8 * 60 && !w.events('enemyTelegraph').length; i++) step();
      expect(w.events('enemyTelegraph').length, 'then he fights').toBeGreaterThan(0);
    }
  });
  it('somebody falls or is hurt in the very step a boss begins: it starts over once, and nobody is missed; while it sleeps nobody can be hurt', () => {
    // GUARDS battle.ts step(): `touched` (the game shell's reader, bb528631: he was forgotten, and after 3 s called one who left alive)
    for (const [name, when, damage] of [['felled as the boss begins', 0, 999], ['hurt as the boss begins', 0, 5], ['struck while it sleeps', 1, 999], ['untouched', -1, 0]] as const) {
      const sp = [spawn(7801, at(0, 0, 11), 0, { groupId: 78 }), spawn(7802, at(3, 0, 11), 0, { groupId: 78 })];
      const w = world(sp, at(0, 0, 1), level()), b = new Battles(w.sim.level), boss = { on: false }, king = kingOf(w, boss), resets: number[] = [];
      let men = w.ninjas;
      const run = (s: number) => stand(w, 1, s, () => {
        const r = b.step({ ...w.ctx(), actors: [w.player, ...men, king] } as never);
        resets.push(...r.reset);
        if (r.reset.length) men = world(sp, at(0, 0, 1), level()).ninjas; // (as the game does: all of them fresh)
      });
      const hit = () => void deliverHit(w.ctx(), men[0], makeHit(w.player, men[0], { kind: 'shuriken', damage, knockback: 0 }));
      run(0.1);
      expect(b.reports()[0].state, name).toBe('waiting');
      if (when === 0) hit();
      boss.on = true;
      run(1);
      expect([b.reports()[0].state, resets], name).toEqual(['asleep', when === 0 ? [78] : []]);
      if (when === 1) hit();
      expect(men[0].hp(), `${name}: whole`).toBe(men[0].maxHp());
      boss.on = false;
      run(BATTLE.wakeAfter + 0.5);
      expect(b.reports()[0].state, `${name}: awake`).not.toBe('asleep');
      run(BATTLE.missing + 1);
      expect(resets, name).toEqual(when === 0 ? [78] : []);
      expect(b.missing(), name).toEqual([{ groupId: 78, now: 0, ever: 0 }]);
    }
  });
  it('a boss begins in the very step the last one falls: won; with one still alive, or a wisp still to come, it sleeps and starts over', () => {
    // GUARDS battle.ts step(): `this.over(...)`
    for (const [name, kills, wisps] of [['all down', 2, false], ['one alive', 1, false], ['a wisp to come', 2, true]] as const) {
      const l = level();
      if (wisps) l.battles![0].wisps = { from: at(0, 0, 18) };
      const w = build(3, l), b = new Battles(w.sim.level), boss = { on: false }, king = kingOf(w, boss), won: number[] = [], resets: number[] = [];
      const run = (s: number) => stand(w, 3, s, () => {
        const r = b.step({ ...w.ctx(), actors: [...w.ctx().actors, king] } as never);
        won.push(...r.won);
        resets.push(...r.reset);
      });
      w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
      run(1);
      expect(b.reports()[0].state).toBe('fighting');
      for (const n of w.ninjas.slice(0, kills)) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
      boss.on = true;
      run(0.1);
      expect([won, resets], name).toEqual(name === 'all down' ? [[78], []] : [[], [78]]);
      expect(b.reports()[0].state, name).toBe(name === 'all down' ? 'won' : 'asleep');
    }
  });
  it('on a top nobody may stand on, right at the edge of the ground: he is shed from it all the same, onto his own side', () => {
    // GUARDS ninja.ts keepOnSide() against the shove off such a top (Movement, 96f4d105: isFree knows nothing of them)
    for (const [z0, z1] of [[-0.3, 0.5], [-0.1, 0.7], [0, 0.6], [-1, 0.2]]) for (const x of [0, 1.4]) {
      const l = level();
      l.solids = [{ ...solid(box3(-1.5, 0, z0, 1.5, 1.5, z1)), slideTop: true }];
      const w = world([spawn(7801, at(0, 0, 6), PI, { groupId: 78 })], at(0, 0, 40), l), n = w.ninjas[0];
      w.run(0.1);
      Object.assign(n.pos, at(x, 1.51, Math.max(0.05, (z0 + z1) / 2)));
      let up = 0;
      for (let i = 0; i < 3 * 60; i++) {
        w.step(emptyInput());
        if (n.pos.y > 1.4) up++;
      }
      const why = `a wall z ${z0} to ${z1}, x ${x}`;
      expect(n.pos.y, `${why}: down from it`).toBeLessThan(0.1);
      expect(n.pos.z, `${why}: on his ground`).toBeGreaterThanOrEqual(-1e-6);
      expect(up / 60, `${why}: s up there`).toBeLessThan(1.5);
    }
  });
  it('many tops, long and narrow ones too, at every edge of a small court: he always comes down on his own ground', () => {
    // GUARDS shared/kinematics.ts exitBadness(): `!off` (Sol on bf08b5d8: a wall 20 m long was looked along for 20 m, across the court's far edge)
    const court = { x0: -12, x1: 12, z0: 0, z1: 3.5 }, bad: string[] = [];
    let asked = 0;
    // (`along`: the top's side along the edge, `deep`: across it, `out`: how much of that lies beyond the edge)
    const sizes: [number, number][] = [[0.6, 0.6], [1.2, 1.2], [3, 0.4], [3, 1.2], [20, 0.4], [20, 1.2], [1.2, 3], [2, 2]];
    for (const edge of ['z0', 'z1', 'x0', 'x1'] as const) for (const [long, deep] of sizes) for (const out of [0, 0.3, deep / 2]) for (const kind of ['cap', 'trunk'] as const) {
      const onZ = edge[0] === 'z', along = onZ ? long : Math.min(long, 3), mid = onZ ? 0 : 1.75, low = edge[1] === '0', e = court[edge];
      const a = low ? e - out : e + out - deep, b = a + deep;
      const box = onZ ? box3(mid - along / 2, 0, a, mid + along / 2, 1.8, b) : box3(a, 0, mid - along / 2, b, 1.8, mid + along / 2);
      const post = onZ ? at(11, 0, 1.75) : at(0, 0, 1.75);
      for (const f of [0, 0.45, -0.45]) for (const g of [0.05, 0.5, 0.95]) {
        const u = mid + along * f, lo = Math.max(a, onZ ? court.z0 : court.x0) + 0.02, hi = Math.min(b, onZ ? court.z1 : court.x1) - 0.02, v = lo + (hi - lo) * g;
        const from = onZ ? at(u, 1.81, v) : at(v, 1.81, u);
        const l: Level = { ...flatLevel([]), battles: [{ groupId: 78, gap: 0.4, ground: [box3(court.x0, 0, court.z0, court.x1, 0, court.z1)] }] };
        l.solids = [kind === 'cap' ? { ...solid(box), slideTop: true } : { ...solid(box, 'wood'), tag: 'trunk' }];
        const w = world([spawn(7801, post, PI, { groupId: 78 })], at(0, 0, 40), l), n = w.ninjas[0];
        w.run(0.1);
        Object.assign(n.pos, from);
        let down = -1;
        for (let i = 0; i < 3 * 60 && down < 0; i++) {
          w.step(emptyInput());
          if (n.pos.y < 0.1) down = i / 60;
        }
        asked++;
        const inside = n.pos.x >= court.x0 - 1e-6 && n.pos.x <= court.x1 + 1e-6 && n.pos.z >= court.z0 - 1e-6 && n.pos.z <= court.z1 + 1e-6;
        if (down < 0 || !inside) bad.push(`${kind} ${along} x ${deep} at ${edge}, ${out} beyond it, from ${from.x.toFixed(2)} ${from.z.toFixed(2)}: ${down < 0 ? 'STAYS UP' : 'outside'} at ${n.pos.x.toFixed(2)} ${n.pos.y.toFixed(2)} ${n.pos.z.toFixed(2)}`);
      }
    }
    console.log(`TOPS at an edge: ${asked} asked, ${bad.length} bad`);
    for (const b of bad.slice(0, 25)) console.log(`TOPS ${b}`);
    expect(bad.length).toBe(0);
  }, 120_000);
  it('a wall 20 m long at the edge of a narrow court, as Sol staged it: he lands within it', () => {
    const l: Level = { ...flatLevel([]), battles: [{ groupId: 78, gap: 0.4, ground: [box3(-12, 0, 0, 12, 0, 3.5)] }] };
    l.solids = [{ ...solid(box3(-10, 0, -0.5, 10, 1.8, 0.7)), slideTop: true }];
    const w = world([spawn(7801, at(8, 0, 2.5), PI, { groupId: 78 })], at(0, 0, 40), l), n = w.ninjas[0];
    w.run(0.1);
    Object.assign(n.pos, at(0, 1.81, 0.05));
    w.run(1);
    expect(n.pos.y).toBeLessThan(0.1);
    expect(n.pos.z).toBeGreaterThan(0.7);
    expect(n.pos.z).toBeLessThan(3.5);
  });
  it('a top as wide as his piece of ground, every way off across the edge: he is at his post within 1 s', () => {
    // GUARDS shared/kinematics.ts offTrunkTop(): no shove when the edge blocks every way (`best >= EXIT_WALLED && EXIT_WAY.shut`)
    for (const kind of ['cap', 'trunk'] as const) for (const x of [-1.5, 0, 0.7]) for (const z of [0.05, 0.4, 0.75]) for (const v of [0, 4]) {
      const l: Level = { ...flatLevel([]), battles: [{ groupId: 78, gap: 0.4, ground: [box3(-2, 0, 0, 2, 0, 0.8), box3(6, 0, -3, 12, 0, 3)] }] }, box = box3(-2.5, 0, -0.5, 2.5, 1.8, 1.3);
      l.solids = [kind === 'cap' ? { ...solid(box), slideTop: true } : { ...solid(box, 'wood'), tag: 'trunk' }];
      const w = world([spawn(7801, at(9, 0, 0), PI, { groupId: 78 })], at(0, 0, 40), l), n = w.ninjas[0];
      w.run(0.1);
      Object.assign(n.pos, at(x, 1.81, z));
      Object.assign(n.vel, { x: 0, y: 0, z: -v });
      w.run(1);
      expect(Math.hypot(n.pos.x - 9, n.pos.z), `${kind}, from ${x} ${z}, ${v} m/s: m from his post`).toBeLessThan(1);
      expect(n.pos.y).toBeLessThan(0.1);
    }
  });
  it('blocked for 14 steps, free for one, blocked again: the 0.25 s begin anew', () => {
    // GUARDS shared/kinematics.ts offTrunkTop(): the count ends with a usable way off, whether or not the edge has refused one (Sol on f68f36d1: he was at
    // his post, 9 m away, on the first blocked step)
    for (const tag of ['trunk', 'ward'] as const) for (const pause of [false, true]) {
      const l: Level = { ...flatLevel([]), battles: [{ groupId: 78, gap: 0.4, ground: [box3(-2, 0, 0, 2, 0, 0.8), box3(6, 0, -3, 12, 0, 3)] }] };
      l.solids = [{ ...solid(box3(-2.5, 0, -0.5, 2.5, 1.8, 1.3), 'wood'), tag } as Level['solids'][0]];
      const w = world([spawn(7801, at(9, 0, 0), PI, { groupId: 78 })], at(0, 0, 40), l), n = w.ninjas[0], home = () => Math.hypot(n.pos.x - 9, n.pos.z) < 1;
      w.run(0.1);
      Object.assign(n.pos, at(0, 1.81, 0.4));
      Object.assign(n.vel, { x: 0, y: 0, z: 0 });
      const steps = (max: number): number => {
        for (let i = 1; i <= max; i++) {
          w.step(emptyInput());
          if (home()) return i;
        }
        return Infinity;
      };
      expect(steps(14), `${tag}: blocked`).toBe(Infinity);
      if (pause) {
        setBattleAsleep(w.sim.physics, 78, true);
        Object.assign(n.vel, { x: 3, y: 0, z: 0 });
        expect(steps(1), `${tag}: free`).toBe(Infinity);
        setBattleAsleep(w.sim.physics, 78, false);
      }
      const then = steps(40);
      console.log(`TOPS ${tag}: at his post ${then} steps ${pause ? 'after the free one' : 'later, without a free one'}`);
      if (pause) expect(then, `${tag}: a fresh 0.25 s`).toBeGreaterThanOrEqual(14);
      else expect(then, `${tag}: the control`).toBeLessThanOrEqual(3);
      expect(then).toBeLessThanOrEqual(18);
    }
  });
  it('home once from such a top, he lands on one again: it holds there too', () => {
    // GUARDS shared/kinematics.ts offTrunkTop(): that an episode ends off every top (Sol on dfba454a: a free step first, and he stayed up there)
    for (const tag of ['trunk', 'ward'] as const) {
      const l: Level = { ...flatLevel([]), battles: [{ groupId: 78, gap: 0.4, ground: [box3(-2, 0, 0, 2, 0, 0.8), box3(6, 0, -3, 12, 0, 3)] }] };
      l.solids = [{ ...solid(box3(-2.5, 0, -0.5, 2.5, 1.8, 1.3), 'wood'), tag } as Level['solids'][0]];
      const w = world([spawn(7801, at(9, 0, 0), PI, { groupId: 78 })], at(0, 0, 40), l), n = w.ninjas[0];
      const land = (vx: number) => (Object.assign(n.pos, at(0, 1.81, 0.4)), Object.assign(n.vel, { x: vx, y: 0, z: 0 }));
      const steps = (max: number): number => {
        for (let i = 1; i <= max; i++) {
          w.step(emptyInput());
          if (Math.hypot(n.pos.x - 9, n.pos.z) < 1) return i;
        }
        return Infinity;
      };
      w.run(0.1);
      land(0);
      expect(steps(30), `${tag}: the first time`).toBe(15);
      w.run(0.5);
      setBattleAsleep(w.sim.physics, 78, true);
      land(3);
      w.step(emptyInput());
      expect(n.pos.y, `${tag}: up there again`).toBeGreaterThan(1.7);
      setBattleAsleep(w.sim.physics, 78, false);
      expect(steps(45), `${tag}: the second time`).toBe(15);
    }
  });
  it('blocked for 14 steps, for two by walls alone, then by the edge again: those two neither end the count nor add to it', () => {
    // GUARDS shared/kinematics.ts offTrunkTop(): the clock of the count runs on every step, `refused` only lets it grow (Sol on dfba454a: he went home 14 steps late)
    for (const tag of ['trunk', 'ward'] as const) for (const n0 of [1, 2, 20]) {
      const l: Level = { ...flatLevel([]), battles: [{ groupId: 78, gap: 0.4, ground: [box3(-2, 0, 0, 2, 0, 0.8), box3(6, 0, -3, 12, 0, 3)] }] };
      l.solids = [{ ...solid(box3(-2.5, 0, -0.5, 2.5, 1.8, 1.3), 'wood'), tag } as Level['solids'][0]];
      const w = world([spawn(7801, at(9, 0, 0), PI, { groupId: 78 })], at(0, 0, 40), l), n = w.ninjas[0], home = () => Math.hypot(n.pos.x - 9, n.pos.z) < 1;
      const steps = (max: number): number => {
        for (let i = 1; i <= max; i++) {
          w.step(emptyInput());
          if (home()) return i;
        }
        return Infinity;
      };
      w.run(0.1);
      Object.assign(n.pos, at(0, 1.81, 0.4));
      Object.assign(n.vel, { x: 0, y: 0, z: 0 });
      expect(steps(14), `${tag}: blocked by the edge`).toBe(Infinity);
      // (the battle sleeps, so the edge refuses nothing; four walls stand close round him)
      const near = [box3(-1.5, 1.8, 0.95, 1.5, 6, 1.2), box3(-1.5, 1.8, -0.4, 1.5, 6, -0.15), box3(0.55, 1.8, -0.4, 0.8, 6, 1.2), box3(-0.8, 1.8, -0.4, -0.55, 6, 1.2)].map((b) => solid(b));
      setBattleAsleep(w.sim.physics, 78, true);
      w.sim.physics.setDynamicSolids(near);
      expect(steps(n0), `${tag}: ${n0} steps of walls alone send nobody home`).toBe(Infinity);
      expect(n.pos.y, `${tag}: still up there`).toBeGreaterThan(1.7);
      setBattleAsleep(w.sim.physics, 78, false);
      w.sim.physics.setDynamicSolids([]);
      expect(steps(30), `${tag}: ${n0} steps of walls, then the edge`).toBe(1);
    }
  });
  it('on a tree trunk at the edge with walls on the three other sides: no way off at all, and he is at his post within 3 s', () => {
    // GUARDS shared/kinematics.ts offTrunkTop(): `|| EXIT_WAY.shut` (a trunk is no flagged top; the Lead, d6f6f086)
    const l = level(), wall = (b: ReturnType<typeof box3>) => solid(b);
    l.solids = [{ ...solid(box3(-0.3, 0, 0, 0.3, 2, 0.6), 'wood'), tag: 'trunk' }, wall(box3(-1, 0, -0.5, -0.4, 4, 1.6)), wall(box3(0.4, 0, -0.5, 1, 4, 1.6)), wall(box3(-1, 0, 1, 1, 4, 1.6))];
    const post = at(0, 0, 6), w = world([spawn(7801, post, PI, { groupId: 78 })], at(0, 0, 40), l), n = w.ninjas[0];
    w.run(0.1);
    Object.assign(n.pos, at(0, 2.01, 0.5));
    w.run(3);
    expect(n.pos.y).toBeLessThan(0.1);
    expect(Math.hypot(n.pos.x - post.x, n.pos.z - post.z), 'm from his post').toBeLessThan(1);
  });
  it('on an ordinary trunk or ward top walled in all round, in a level whose battle refuses him nothing: step for step as without a battle', () => {
    // GUARDS shared/kinematics.ts offTrunkTop(): `EXIT_WAY.shut`, not `opts?.shut` (the Lead, 9ee0602c: every level with a battle hands a `shut` in, and he was put
    // back at his post after 0.25 s, where without a battle he is not)
    const near = [box3(-6, 0, 36, 6, 0, 40.3)], far = [box3(-60, 0, -60, -50, 0, -50)];
    const levels: Record<string, { battles?: Level['battles']; set?: (w: World) => void }> = {
      'no battle': {},
      'a far one': { battles: [{ groupId: 78, gap: 0.4, ground: far }] },
      'a won one, its edge across the top': { battles: [{ groupId: 78, gap: 0.4, ground: near }], set: (w) => setBattleWon(w.sim.physics, 78, true) },
      'one asleep, its edge across the top': { battles: [{ groupId: 78, gap: 0.4, ground: near }], set: (w) => setBattleAsleep(w.sim.physics, 78, true) },
      'an empty list': { battles: [] },
    };
    for (const tag of ['trunk', 'ward'] as const) for (const v of [0, 3]) {
      const ways = Object.entries(levels).map(([name, { battles, set }]) => {
        const l: Level = { ...flatLevel([]), ...(battles ? { battles } : {}) };
        const top = { ...solid(box3(-0.3, 0, 40, 0.3, 2, 40.6), 'wood'), tag } as Level['solids'][0];
        l.solids = [top, solid(box3(-1, 0, 39, -0.4, 5, 41.6)), solid(box3(0.4, 0, 39, 1, 5, 41.6)), solid(box3(-1, 0, 41, 1, 5, 41.6)), solid(box3(-1, 0, 39, 1, 5, 39.6))];
        const w = world([spawn(7901, at(5, 0, 50), PI, { groupId: 79 })], at(0, 0, -40), l), n = w.ninjas[0], out: string[] = [];
        set?.(w);
        w.run(0.1);
        Object.assign(n.pos, at(0, 2.01, 40.3));
        Object.assign(n.vel, { x: v, y: 0, z: 0 });
        let home = false;
        for (let i = 0; i < 180; i++) {
          w.step(emptyInput());
          out.push(JSON.stringify([n.pos, n.vel]));
          home ||= Math.hypot(n.pos.x - 5, n.pos.z - 50) < 1;
        }
        return { name, out, home };
      });
      for (const { name, out, home } of ways) {
        expect(home, `${tag}, ${v} m/s, ${name}: put back at his post`).toBe(false);
        expect(out.findIndex((q, i) => q !== ways[0].out[i]), `${tag}, ${v} m/s, ${name}: the first step that differs`).toBe(-1);
      }
    }
  });
  it('far from any battle, on an ordinary trunk with a free way off: he comes down step for step as in a level without one', () => {
    // GUARDS shared/kinematics.ts offTrunkTop(): that `shut` bites only at an edge or with every way blocked (the Lead, 850ff296: closedGround is
    // given to every enemy as soon as a level has a battle)
    const way = (battles: boolean, x: number) => {
      const l = level();
      if (!battles) delete l.battles;
      l.solids = [{ ...solid(box3(-0.3, 0, 40, 0.3, 2, 40.6), 'wood'), tag: 'trunk' }];
      const w = world([spawn(7901, at(5, 0, 45), PI, { groupId: 79 })], at(0, 0, -40), l), n = w.ninjas[0], out: number[][] = [];
      w.run(0.1);
      Object.assign(n.pos, at(x, 2.01, 40.3));
      for (let i = 0; i < 180; i++) {
        w.step(emptyInput());
        out.push([n.pos.x, n.pos.y, n.pos.z]);
      }
      return out;
    };
    for (const x of [0, 0.2, -0.25]) {
      const on = way(true, x);
      expect(on, `x ${x}`).toEqual(way(false, x));
      expect(on.at(-1)![1], 'and he is down').toBeLessThan(0.1);
    }
  });
  it('he dies with only wisps left, or together with the last member: not won', () => {
    for (const wisps of [true, false]) {
      const l = level();
      if (wisps) l.battles![0].wisps = { from: at(0, 0, 18) };
      const w = build(6, l), b = new Battles(l), won: number[] = [];
      w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
      stand(w, 6, 1, () => won.push(...b.step(w.ctx()).won));
      for (const n of w.ninjas) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
      if (wisps) stand(w, 6, 4, () => won.push(...b.step(w.ctx()).won));
      w.player.health.invuln = 0;
      deliverHit(w.ctx(), w.player, makeHit(w.ninjas[0], w.player, { kind: 'enemySlash', damage: 999, knockback: 0 }));
      expect(w.player.alive()).toBe(false);
      for (let i = 0; i < 240; i++) { w.step(emptyInput()); won.push(...b.step(w.ctx()).won); }
      expect(won, wisps ? 'wisps left' : 'with the last member').toEqual([]);
      b.restart(78);
      expect(b.reports()[0].state, 'the rewind').toBe('waiting');
    }
  });
  it('a member who disappears without having fallen: never won for it, the attempt starts over after 3 s, and with him back it can be won', () => {
    for (const alone of [true, false]) {
      const l = level(), all = alone ? [spawn(7801, at(0, 0, 6), PI, { groupId: 78 })] : [spawn(7801, at(0, 0, 6), PI, { groupId: 78 }), spawn(7802, at(3, 0, 8), PI, { groupId: 78 })];
      const w = world(all, at(0, 0, 5), l), b = new Battles(l), won: number[] = [], reset: number[] = [];
      let hidden: number | null = null;
      const turn = () => {
        const c = w.ctx(), r = b.step({ ...c, actors: c.actors.filter((a) => a.id !== hidden) } as never);
        won.push(...r.won);
        reset.push(...r.reset);
      };
      stand(w, 5, 1.5, turn);
      expect(b.reports()[0].state).toBe('fighting');
      hidden = 7801; // (gone alive, as if somebody had taken him out)
      stand(w, 5, 2.9, turn);
      expect([won, reset], 'neither won nor over yet').toEqual([[], []]);
      stand(w, 5, 0.2, turn);
      expect([won, reset], 'it starts over').toEqual([[], [78]]);
      expect(b.missing(), 'counted, and said').toEqual([{ groupId: 78, now: 1, ever: 1 }]);
      stand(w, 5, 3.2, turn);
      expect(won).toEqual([]);
      expect(reset, 'still not back: the game is asked again').toEqual([78, 78]);
      stand(w, -8, 6, turn);
      expect(reset, 'he has walked off its ground: nothing holds him, nothing is asked').toEqual([78, 78]);
      expect(b.missing(), 'the same one is counted once').toEqual([{ groupId: 78, now: 1, ever: 1 }]);
      hidden = null;
      stand(w, 5, 0.1, turn); // (he is back on the ground: from outside no blow counts)
      for (const n of w.ninjas) if (n.hp() > 0) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
      stand(w, 5, 0.2, turn);
      expect(won, 'all have really fallen').toEqual([78]);
      expect(reset.length).toBe(2);
      expect(b.missing()).toEqual([{ groupId: 78, now: 0, ever: 1 }]);
    }
  });
  it('every real death counts as a fall: his blade, his fire, an assassination, and a kill zone', () => {
    for (const how of ['swipe', 'fire', 'assassination', 'a kill zone'] as const) {
      const l = level();
      if (how === 'a kill zone') l.zones = [...l.zones, { id: 9100, kind: 'killVolume', box: box3(6, -3, 5, 9, 3, 9) }];
      const w = world([spawn(7801, at(0, 0, 6), PI, { groupId: 78 })], at(0, 0, 4), l), b = new Battles(l), won: number[] = [], n = w.ninjas[0];
      const turn = () => void won.push(...b.step(w.ctx()).won);
      stand(w, 4, 1, turn);
      if (how === 'a kill zone') Object.assign(n.pos, { x: 7.5, z: 7 });
      else deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: how, damage: 999, knockback: 0 }));
      stand(w, 4, 0.3, turn);
      expect(n.hp(), how).toBe(0);
      expect(won, how).toEqual([78]);
      expect(b.missing()[0].ever, how).toBe(0);
    }
  });
  it('the old dead, still lying there as a new attempt begins, are not its fallen: it is won only by those who fall in it', () => {
    // GUARDS battle.ts step(): `run.stood.has(a.id)`, and `r.stood.clear()` in restart() (Sol on f356553b: won on the first step after a restart)
    const kill = (w: World, i: number) => deliverHit(w.ctx(), w.ninjas[i], makeHit(w.player, w.ninjas[i], { kind: 'swipe', damage: 999, knockback: 0 }));
    for (const how of ['the game restarts it', 'he stays outside'] as const) for (const one of [true, false]) {
      const l = level(), sp = [spawn(7801, at(0, 0, 6), PI, { groupId: 78 }), ...(one ? [] : [spawn(7802, at(3, 0, 8), PI, { groupId: 78 })])];
      const w = world(sp, at(0, 0, 5), l), b = new Battles(l), won: number[] = [], reset: number[] = [];
      const turn = () => { const r = b.step(w.ctx()); won.push(...r.won); reset.push(...r.reset); };
      stand(w, 5, 1.5, turn);
      expect(b.reports()[0].state).toBe('fighting');
      if (how === 'he stays outside') {
        if (one) continue; // (the last one fallen has won it)
        kill(w, 0);
        stand(w, -1, BATTLE.outside + 0.2, turn);
        expect(reset, how).toEqual([78]);
      } else {
        for (const n of w.ninjas) kill(w, w.ninjas.indexOf(n));
        b.restart(78);
      }
      stand(w, 5, 1, turn); // (the game is late: the dead still lie there)
      if (!one && how === 'he stays outside') kill(w, 1);
      stand(w, 5, 1, turn);
      expect(won, `${how}, ${one ? 'one' : 'two'}`).toEqual([]);
      const before = reset.length;
      stand(w, 5, 3, turn);
      expect(reset.length, 'and the game is asked for them').toBeGreaterThan(before);
      expect(won).toEqual([]);
    }
  });
  it('the old dead and the fresh one under the same id, there together for a step: he who lives has not fallen', () => {
    // GUARDS battle.ts step(): `run.stood` holds actors, not ids (Sol on f81fab23)
    const sp = [spawn(7801, at(0, 0, 6), PI, { groupId: 78 })];
    for (const order of [0, 1]) {
      const l = level(), w = world(sp, at(0, 0, 5), l), b = new Battles(l), won: number[] = [], old = w.ninjas[0];
      stand(w, 5, 1.5, () => void won.push(...b.step(w.ctx()).won));
      deliverHit(w.ctx(), old, makeHit(w.player, old, { kind: 'swipe', damage: 999, knockback: 0 }));
      b.restart(78);
      // (the fresh one is after him: only a battle that has begun can be won at all. Sol on 87f138a7: unaware, he let this row pass without its guard)
      const other = world(sp, at(0, 0, 5), level()), fresh = other.ninjas[0];
      other.run(0.1);
      fresh.notice(other.ctx(), other.player.pos, 'group');
      expect(fresh.awareness()).toBe('alert');
      for (let i = 0; i < 5; i++) {
        won.push(...b.step({ ...w.ctx(), actors: [w.player, ...(order ? [fresh, old] : [old, fresh])] } as never).won);
        expect(b.reports()[0].state, 'both are there').toBe('fighting');
      }
      for (let i = 0; i < 5; i++) won.push(...b.step({ ...w.ctx(), actors: [w.player, fresh] } as never).won);
      expect(won, order ? 'the fresh one first' : 'the old one first').toEqual([]);
      deliverHit(w.ctx(), fresh, makeHit(w.player, fresh, { kind: 'swipe', damage: 999, knockback: 0 }));
      expect(fresh.hp()).toBe(0);
      expect(b.step({ ...w.ctx(), actors: [w.player, fresh] } as never).won, 'and when he falls it is won').toEqual([78]);
    }
  });
  it('the level check refuses a battle on or beside deep water, a river or a zone; shallow or farther off is fine', () => {
    // GUARDS shared/battle.ts deepWater(). (A deck or a bridge over deep water is refused as well: it sees only the terrain under the water. That is the
    // safe side, and wanted: the Lead a6bb6c66. Whoever is refused for that alone asks him.)
    const wet = (change: Partial<Level>) => battleProblems({ ...level(), ...change, spawns: { ...level().spawns, enemies: [spawn(7801, at(0, 0, 6), PI, { groupId: 78 })] } }).filter((p) => p.includes('water'));
    const bed = (deep: number, z: number): Partial<Level> => ({ ...flatLevel([], [], (_x, q) => (Math.abs(q - z) < 3 ? -deep : 0)), rivers: [{ points: [{ x: -50, y: z }, { x: 50, y: z }], widths: [5, 5], surfaceY: [0, 0], flow: 0 }], battles: level().battles });
    expect(wet({})).toEqual([]);
    expect(wet({ zones: [{ id: 9100, kind: 'deepWater', box: box3(4, -3, 5, 9, 3, 11) }] }).length, 'a zone on it').toBe(1);
    expect(wet({ zones: [{ id: 9100, kind: 'deepWater', box: box3(11, -3, 5, 15, 3, 11) }] }).length, 'a zone 1 m from it').toBe(1);
    expect(wet({ zones: [{ id: 9100, kind: 'deepWater', box: box3(14, -3, 5, 18, 3, 11) }] })).toEqual([]);
    expect(wet({ battles: [{ groupId: 78, gap: 0.4, ground: [box3(-10, 0, 0, 10.2, 0, 12)] }], zones: [{ id: 9100, kind: 'deepWater', box: box3(12.1, -3, -5, 30, 3, 30) }] }).length, 'a zone 1.9 m from it, between two samples').toBe(1);
    expect(wet(bed(1.5, 8)).length, 'a river across it').toBe(1);
    expect(wet(bed(1.5, -4)).length, 'a river 1.5 m from it').toBe(1);
    expect(wet(bed(1.5, -8)), 'a river 5.5 m from it').toEqual([]);
    expect(wet(bed(0.7, 8)), 'shallow').toEqual([]);
  });
  it('members who are not in the sim yet: neither begun nor won', () => {
    const w = build(-1), b = new Battles(w.sim.level);
    expect(b.step({ ...w.ctx(), actors: [w.player] } as never)).toEqual({ reset: [], won: [] });
    expect(b.reports()[0].state).toBe('waiting');
  });
  it('struck toward the edge from inside, by his hardest blows and into the air: he never leaves the ground, is hit, and answers, 20 of 20', () => {
    for (let k = 0; k < 20; k++) {
      const w = build(4), n = w.ninjas[0], blows = [{ knockback: 9 }, { knockback: 22, heavy: true }, { knockback: 9, heavy: true, launch: LAUNCH.vy }, { knockback: 30, heavy: true }];
      Object.assign(n.pos, { x: (k % 5) * 0.4 - 0.8, y: 0, z: 0.3 + (k % 3) * 0.4 });
      stand(w, 4, 0.5);
      const told = w.events('enemyTelegraph', (e) => e.enemyId === n.id).length;
      for (let hits = 0; hits < 3; hits++) {
        n.health.hp = n.health.max;
        // (away from where he really stands: from the blow it reads where he is)
        const b = blows[(k + hits) % 4], d = Math.hypot(n.pos.x, n.pos.z - 4) || 1;
        expect(deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 0 }), ...b, knockback: { x: (n.pos.x / d) * b.knockback, y: 0, z: ((n.pos.z - 4) / d) * b.knockback } } as never).applied).toBe(true);
        stand(w, 4, 1, () => expect(n.pos.z, `run ${k}, blow ${hits}`).toBeGreaterThanOrEqual(-1e-9));
      }
      stand(w, 4, 8);
      expect(w.events('enemyTelegraph', (e) => e.enemyId === n.id).length, `run ${k}: he fights on`).toBeGreaterThan(told);
    }
  });
  it('an outsider struck toward an unwon ground does not come to rest on it either', () => {
    const l = level(), w = world([spawn(7801, at(0, 0, 10), 0, { groupId: 78 }), spawn(7901, at(0, 0, -0.5), PI, { groupId: 79 })], at(0, 0, -4), l), out = w.ninjas[1];
    stand(w, -4, 0.2);
    expect(deliverHit(w.ctx(), out, { ...makeHit(w.player, out, { kind: 'swipe', damage: 1, knockback: 0, heavy: true }), knockback: { x: 0, y: 0, z: 22 } } as never).applied).toBe(true);
    stand(w, -4, 2, () => expect(out.pos.z).toBeLessThan(1e-9));
  });
  it('a member who is outside all the same (set there by hand) is hit, sees him, and is back on the ground within 3 s or strikes from where he is', () => {
    for (const x of [-6, -2, 2, 6]) {
      const w = build(3), n = w.ninjas[0];
      stand(w, 3, 1.5);
      Object.assign(n.pos, { x, y: 0, z: -2 });
      const told = w.events('enemyTelegraph', (e) => e.enemyId === n.id).length;
      expect(blow(w, 'shuriken').applied).toBe(true);
      let back = false;
      stand(w, 3, 3, () => { back ||= n.pos.z >= 0; });
      expect(n.awareness()).toBe('alert');
      expect(back || w.events('enemyTelegraph', (e) => e.enemyId === n.id).length > told, `from x ${x}`).toBe(true);
    }
  });
  it('a ground too small for a wisp to rise 3 m from him: after 5 s it rises all the same, and the battle can be won', () => {
    const l = level();
    Object.assign(l.battles![0], { ground: [box3(-1, 0, 5, 1, 0, 7)], wisps: { from: at(0, 0, 6) } });
    const w = world([spawn(7801, at(0, 0, 6.5), PI, { groupId: 78 })], at(0, 0, 5.5), l), b = new Battles(l), won: number[] = [];
    const wisps = () => w.sim.actors.filter(isWisp).filter((q) => q.active());
    const run = (s: number) => stand(w, 5.5, s, () => won.push(...b.step(w.ctx()).won));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    run(0.1);
    deliverHit(w.ctx(), w.ninjas[0], makeHit(w.player, w.ninjas[0], { kind: 'swipe', damage: 999, knockback: 0 }));
    run(4);
    expect(wisps().length, 'no room yet').toBe(0);
    for (let i = 0; i < 40 && !won.length; i++) {
      run(1);
      for (const q of wisps()) deliverHit(w.ctx(), q, makeHit(w.player, q, { kind: 'swipe', damage: 1, knockback: 0 }));
    }
    expect(won).toEqual([78]);
  });
  it('no valid place anywhere: the wisp is struck off after 5 s, and nothing waits for it', () => {
    const w = build(3), host = { id: 1, battleGroup: 78, alive: () => true, wispQuiet: () => false, plannedCuts: () => [], wispInCourt: () => false, wispSquad: () => null };
    const coven = new WispCoven(host as never, at(0, 0, 6)), dead = [{ id: 7801, pos: at(0, 0, 6), isDead: () => true }];
    w.run(0.1);
    coven.arm(w.sim.time);
    const run = (s: number) => stand(w, 3, s, () => coven.update(w.ctx(), dead as never, true));
    run(4);
    expect(coven.pending(dead as never)).toBe(true);
    run(12);
    expect(coven.pending(dead as never)).toBe(false);
    expect(w.sim.actors.some(isWisp)).toBe(false);
  });
});

describe('keepTold: every running battle keeps its living members told while the player is on its ground (Lead 3ebb64ba)', () => {
  it('the den: 10 s behind the great maple and 10 s behind the well on its ground, berserker and sorcerer stay alert throughout', () => {
    // GUARDS battle.ts step(): `run.toldT >= BATTLE.tellSec` -> `tell(ctx, a, p.pos)` (red without it: berserker/sorcerer drop out of alert behind cover)
    const maple = solid(box3(-2, 0, 7, 2, 6, 11));
    const well = solid(box3(-2, 0, 14, 2, 4, 17));
    const l: Level = { ...flatLevel([maple, well]), battles: [{ groupId: 78, gap: 0.4, ground: [box3(-14, 0, 0, 14, 0, 24)] }] };
    const sp: EnemySpawn[] = [
      spawn(7801, at(0, 0, 19), PI, { groupId: 78, class: 'berserker' }),
      spawn(7802, at(6, 0, 19), PI, { groupId: 78, class: 'sorcerer' }),
    ];
    l.spawns = { ...l.spawns, enemies: sp };
    const w = setupReal([], at(0, 0, 3), l, 0);
    const deps = { shuriken: createCombatKit().shuriken };
    const ber = createBerserker(sp[0], l, deps), sor = createSorcerer(sp[1], l, deps);
    w.sim.add(ber);
    w.sim.add(sor);
    const b = new Battles(l);
    // Wake the battle once
    (ber as unknown as { notice(c: ReturnType<World['ctx']>, p: Vec3, r: 'group'): void }).notice(w.ctx(), w.player.pos, 'group');
    b.step(w.ctx());
    expect(b.reports()[0].state).toBe('fighting');
    // 10 s behind the great maple (z=5, maple blocks LOS to z=19)
    for (let i = 0; i < 60 * 10; i++) {
      Object.assign(w.player.pos, { x: 0, y: 0, z: 5 });
      w.player.health.hp = w.player.health.max;
      w.step(emptyInput());
      b.step(w.ctx());
      if (i % 60 === 59) {
        expect(ber.awareness(), `behind maple t=${(i + 1) / 60}s ber`).toBe('alert');
        expect(sor.awareness(), `behind maple t=${(i + 1) / 60}s sor`).toBe('alert');
      }
    }
    // 10 s behind the well (z=12.5, well blocks LOS to z=19)
    for (let i = 0; i < 60 * 10; i++) {
      Object.assign(w.player.pos, { x: 0, y: 0, z: 12.5 });
      w.player.health.hp = w.player.health.max;
      w.step(emptyInput());
      b.step(w.ctx());
      if (i % 60 === 59) {
        expect(ber.awareness(), `behind well t=${(i + 1) / 60}s ber`).toBe('alert');
        expect(sor.awareness(), `behind well t=${(i + 1) / 60}s sor`).toBe('alert');
      }
    }
  }, 30_000);

  it('standing-by member is told nothing; before fight begins nobody is told; Phase, off-ground, and outsiders are never told', () => {
    // GUARDS battle.ts step(): `!standsBy`, `report.state === 'fighting'`, `!isPhased(p)`, `inside`, `left` members only
    const wall = solid(box3(-10, 0, 7, 10, 5, 8));
    const l: Level = {
      ...flatLevel([wall]),
      battles: [{ groupId: 78, gap: 0.4, ground: [box3(-10, 0, 0, 10, 0, 20)], standBy: [{ id: 7802, fallen: 1 }] }],
    };
    const sp: EnemySpawn[] = [
      spawn(7801, at(-3, 0, 12), 0, { groupId: 78 }), // facing +Z away behind wall
      spawn(7802, at(3, 0, 12), 0, { groupId: 78 }), // standBy member
      spawn(7901, at(0, 0, 15), 0, { groupId: 79 }), // outsider (different group)
    ];
    const w = world(sp, at(0, 0, 3), l), b = new Battles(l);
    const [m1, m2, out] = w.ninjas;
    const keepAlive = () => { w.player.health.hp = w.player.health.max; b.step(w.ctx()); };
    // 1. Before fight begins: sneaking/standing on ground unseen stays unseen
    stand(w, 3, 3, keepAlive);
    expect(b.reports()[0].state).toBe('waiting');
    expect([m1.awareness(), m2.awareness(), out.awareness()]).toEqual(['unaware', 'unaware', 'unaware']);
    // 2. Wake battle -> m1 is told; standBy m2 stays at post (standsBy = true) and outsider out stays unaware
    m1.notice(w.ctx(), w.player.pos, 'group');
    const m2Post = { ...m2.pos };
    const spy = (n: typeof m1) => {
      let c = 0;
      const oN = n.notice.bind(n), oR = n.rouse.bind(n);
      n.notice = (...args) => { c++; return oN(...args); };
      n.rouse = (...args) => { c++; return oR(...args); };
      return { count: () => c, reset: () => { c = 0; } };
    };
    const m2Spy = spy(m2), outSpy = spy(out);
    stand(w, 3, 3, keepAlive);
    expect(b.reports()[0].state).toBe('fighting');
    expect(standsBy(w.sim.physics, m2)).toBe(true);
    expect(m2Spy.count(), 'standBy member told nothing').toBe(0);
    expect(Math.hypot(m2.pos.x - m2Post.x, m2.pos.z - m2Post.z), 'standBy stays at post').toBeLessThan(0.5);
    expect(outSpy.count(), 'outsider never told').toBe(0);
    expect(out.awareness()).toBe('unaware');
    // 3. Phase: nobody is told while player is phased
    const m1Spy = spy(m1);
    const origStealth = w.player.stealth.bind(w.player);
    w.player.stealth = () => ({ ...origStealth(), phased: true });
    stand(w, 3, 3, keepAlive);
    expect(m1Spy.count(), 'phased player: nobody told').toBe(0);
    w.player.stealth = origStealth;
    // 4. Off the ground: nobody is told
    stand(w, -5, 3, keepAlive);
    expect(m1Spy.count(), 'off ground: nobody told').toBe(0);
    // 5. Back on the ground (unphased): m1 IS told again
    stand(w, 3, 2, keepAlive);
    expect(m1Spy.count(), 'back on ground: member told again').toBeGreaterThan(0);
  });
});

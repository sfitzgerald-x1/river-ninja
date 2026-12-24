// Membership in a battle is read from `groupId` on the actor itself (shared/battle.ts): a class without it would be blind and
// untouchable on its own ground. One row per class a level may author, by its real factory and with the real player (archer/testkit.ts
// `arena` and ROSTER build all six); the Hollow Ronin's own factory; and the real Bandit King (bandit/kingkit.ts) beside a battle not won.
import { describe, expect, it } from 'vitest';
import type { Actor, Level, SimContext } from '../../core/contract';
import { box3, yawOf, type Vec3 } from '../../core/math';
import { arena, at, bladeSpawn, flatLevel, ROSTER } from '../archer/testkit';
import { flatLevel as kingLevel, setupReal as kingWorld, spawn as kingSpawn } from '../bandit/kingkit';
import { HEAVY_GUARD } from '../heavy/heavy';
import type { Player } from '../player';
import { createHollowRonin } from '../ronin';
import { graveyard, roninSpawns } from '../ronin/testkit';
import { battleProblems, onGround, setBattleAsleep } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { canSee } from '../shared/perception';
import { stubShuriken } from '../shared/testing/stubs';
import { Battles } from './battle';
import { squadFor } from './squad';

const PI = Math.PI;
const G = 78;
const CLASSES = Object.keys(ROSTER) as (keyof typeof ROSTER)[];
/** The classes that have their part (BATTLE_READY), asked of the level check, so that one which joins the list is asked here by itself; and the knight, who has his part and is not listed yet. */
const PARTS = [...new Set<keyof typeof ROSTER>([...CLASSES.filter((cls) => {
  const l: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4 }] };
  l.spawns.enemies = [bladeSpawn(7801, at(0, 0, 0), 0, { groupId: G, class: cls })];
  return !battleProblems(l).some((p) => p.includes('no part of its own'));
}), 'heavy'])];

/** He stands at `p`, whole, for up to `secs`; `each` may end it by returning true. */
const stand = (w: { step(): void }, player: Player, p: Vec3, secs: number, each: () => boolean | void = () => {}) => {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    player.health.hp = player.health.max;
    Object.assign(player.pos, p);
    w.step();
    if (each() === true) return;
  }
};
const blow = (ctx: SimContext, player: Actor, target: Actor, kind: 'swipe' | 'shuriken' = 'swipe') => deliverHit(ctx, target, makeHit(player, target, { kind, damage: 5, knockback: 0 }));

/** One member at z 8 looking at him; its ground is x −12 … 12, z −2 … 22. */
const build = (cls: keyof typeof ROSTER, z: number, battle = true) => {
  const level: Level = { ...flatLevel(), ...(battle ? { battles: [{ groupId: G, gap: 0.4, ground: [box3(-12, 0, -2, 12, 0, 22)] }] } : {}) };
  const spawns = [bladeSpawn(7801, at(0, 0, 8), PI, { groupId: G, class: cls })];
  level.spawns.enemies = spawns;
  const w = arena(spawns, at(0, 0, z), { level, player: 'real' });
  return { w, player: w.player as Player, member: w.enemies[0] };
};

describe.each(CLASSES)('a %s as a member of a battle', (cls) => {
  it('on the ground: it sees him, and his blow reaches it', () => {
    const { w, player, member } = build(cls, 2);
    let alert = false;
    stand(w, player, at(0, 0, 2), 4, () => (alert = member.awareness() === 'alert'));
    expect(alert, 'it sees him').toBe(true);
    // (tried each step: a phantom between two portals has no body; a heavy's guard answers `deflected`, which an edge never does)
    let reached = false;
    stand(w, player, at(0, 0, 2), cls === 'sorcerer' ? 10 : 4, () => {
      if (cls === 'sorcerer' && !member.view().telegraph) return false;
      const hp = member.hp(), r = blow(w.ctx(), player, member, cls === 'sorcerer' ? 'shuriken' : 'swipe');
      return (reached = r.applied || r.deflected === true || member.hp() < hp);
    });
    expect(reached, 'his blow reaches it').toBe(true);
  });
  it('off the ground: it does not see him, and his blow does nothing', () => {
    const { w, player, member } = build(cls, -4);
    stand(w, player, at(0, 0, -4), 4);
    expect(member.awareness()).toBe('unaware');
    const hp = member.hp(), r = blow(w.ctx(), player, member);
    expect(r.applied).toBe(false);
    expect(r.deflected).toBeUndefined();
    expect(member.hp()).toBe(hp);
  });
  it('the control: from the same place, in a level without battles, it sees him', () => {
    const { w, player, member } = build(cls, -4, false);
    let alert = false;
    stand(w, player, at(0, 0, -4), 4, () => (alert = member.awareness() === 'alert'));
    expect(alert).toBe(true);
  });
});

describe('a battle without a ground falls asleep under an open warning', () => {
  it('the list is read: the red and the ronin are on it', () => {
    expect(PARTS).toEqual(expect.arrayContaining(['blade', 'wanderer', 'heavy']));
  });
  it.each(PARTS)('%s: it is called off in that very step, the turn is free, and nothing of it lands', (cls) => {
    // GUARDS each class's callOff(), and enemies/battle.ts asking it (the Lead bd2fde96). With a ground the game takes all of them out in that step and puts them back: gone as well
    const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4 }] }, he = at(0, 0, 0);
    const spawns = [bladeSpawn(7801, at(0, 0, 8), PI, { groupId: G, class: cls })];
    level.spawns.enemies = spawns;
    const w = arena(spawns, he, { level, player: 'real' }), player = w.player as Player, e = w.enemies[0], turn = squadFor(w.sim.physics, G).turn!, b = new Battles(level);
    // (the runner passes over a class without one, silently: a class that joins the list brings its own)
    expect(typeof (e as unknown as { callOff?: unknown }).callOff, `${cls} has a callOff()`).toBe('function');
    let on = false;
    const king = { id: 9001, kind: 'shogun', faction: 'enemy', groupId: 99, pos: at(0, 0, 60), notice: () => {}, alive: () => true, hp: () => 50, maxHp: () => 50, bossInfo: () => ({ engaged: on, boss: 'shogun' }) } as unknown as Actor;
    const both = { step: () => { w.step(); const c = w.ctx(); b.step({ ...c, actors: [...c.actors, king] } as SimContext); } };
    let warns = false;
    w.alertAll();
    stand(both, player, he, 25, () => (warns = turn.current() === e.id && !!e.view().telegraph));
    expect(warns, 'he warns, and the turn is his').toBe(true);
    const hits = w.events('hit', (h) => h.targetId === player.id).length;
    on = true;
    // (the runner alone: what it does, it does in this step, not the member in his next one)
    const c = w.ctx();
    b.step({ ...c, actors: [...c.actors, king] } as SimContext);
    expect(b.reports()[0].state).toBe('asleep');
    expect(turn.current(), 'free in that very step').toBeNull();
    expect(!!e.view().telegraph, 'no warning any more').toBe(false);
    stand(both, player, he, 3);
    expect(w.events('hit', (h) => h.targetId === player.id).length, 'nothing of it lands').toBe(hits);
    expect(turn.stats).toMatchObject({ overran: 0, clashes: 0 });
  });
});

describe('a battle without a ground falls asleep, and something is still under way', () => {
  const stage = (cls: 'blade' | 'heavy', z: number) => {
    const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4 }] }, he = at(0, 0, 0), boss = { on: false };
    const spawns = [bladeSpawn(7801, at(0, 0, z), PI, { groupId: G, class: cls })];
    level.spawns.enemies = spawns;
    const w = arena(spawns, he, { level, player: 'real' }), b = new Battles(level);
    const king = { id: 9001, kind: 'shogun', faction: 'enemy', groupId: 99, pos: at(0, 0, 60), notice: () => {}, alive: () => true, hp: () => 50, maxHp: () => 50, bossInfo: () => ({ engaged: boss.on, boss: 'shogun' }) } as unknown as Actor;
    const judge = () => { const c = w.ctx(); b.step({ ...c, actors: [...c.actors, king] } as SimContext); };
    w.alertAll();
    return { w, he, boss, b, judge, both: { step: () => { w.step(); judge(); } }, player: w.player as Player, e: w.enemies[0], turn: squadFor(w.sim.physics, G).turn! };
  };
  it("a red's shuriken in the air lands on him once, and nothing follows it", () => {
    // (the Lead 4593d117: it was warned of and thrown before the sleep)
    const s = stage('blade', 16), post = at(0, 0, 16), thrown = () => s.w.events('throw', (p) => p.ownerId === s.e.id).length, hits = () => s.w.events('hit', (p) => p.targetId === s.player.id && p.attackerId === s.e.id).length;
    // (held at his distance, so that he throws)
    stand(s.both, s.player, s.he, 30, () => { Object.assign(s.e.pos, post); return thrown() > 0; });
    expect(thrown(), 'he has thrown').toBeGreaterThan(0);
    const before = hits(), tells = s.w.events('enemyTelegraph').length, shots = thrown();
    s.boss.on = true;
    s.judge();
    expect(s.b.reports()[0].state).toBe('asleep');
    stand(s.both, s.player, s.he, 6);
    expect(hits() - before, 'it lands once').toBe(1);
    expect(s.w.events('enemyTelegraph').length, 'no new warning').toBe(tells);
    expect(thrown(), 'no new throw').toBe(shots);
    expect(s.turn.current(), 'and the turn is free').toBeNull();
    expect(s.turn.stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  it('the knight has turned away two blows and owes a shove: none of it comes after the sleep', () => {
    // GUARDS heavy.ts callOff(): clearRiposte() (the boss coder 130ad320)
    const shoves = (sleeps: boolean) => {
      const s = stage('heavy', 2.2), post = at(0, 0, 2.2);
      let turned: number[] = [];
      stand(s.both, s.player, s.he, 20, () => {
        Object.assign(s.e.pos, post);
        if (s.e.view().telegraph) return void (turned = []);
        if (deliverHit(s.w.ctx(), s.e, makeHit(s.player, s.e, { kind: 'swipe', damage: 1, knockback: 0 })).deflected) turned.push(s.w.sim.time);
        return turned.length >= 2;
      });
      expect(turned.length, 'two blows turned away, no warning open').toBe(2);
      if (sleeps) {
        s.boss.on = true;
        s.judge();
        setBattleAsleep(s.w.sim.physics, G, false); // (awake again within the riposte's window)
      }
      const from = s.w.sim.time;
      stand(s.w, s.player, s.he, 0.5);
      return s.w.events('enemyTelegraph', (p) => p.enemyId === s.e.id && p.duration === HEAVY_GUARD.riposte.telegraph).filter((l) => l.time >= from - 1e-9).length;
    };
    expect(shoves(false), 'the control: he shoves').toBe(1);
    expect(shoves(true)).toBe(0);
  });
});

describe('bosses and battles', () => {
  it('no pause button: a battle without a ground through the real King\'s fight: the wounded as wounded as before, the fallen down, nobody hurt meanwhile', () => {
    // GUARDS enemies/battle.ts: the sleep without a ground, `touched && spec.ground` (the Lead bd2fde96)
    const level: Level = { ...kingLevel(), battles: [{ groupId: G, gap: 0.4 }] }, away = at(0, 0, -20), here = at(0, 0, 0);
    const blade = (id: number, x: number) => kingSpawn(id, at(x, 0, -14), PI, { groupId: G }, 'blade');
    const w = kingWorld([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 10), yaw: PI, groupId: 9 }, blade(7801, -4), blade(7802, 0), blade(7803, 4)], away, level, 0, { henchmen: false });
    const king = w.king(), b = new Battles(w.sim.level), resets: number[] = [], [down, hurt, whole] = w.enemies.filter((e) => e.id !== king.id);
    const both = { step: () => { w.step(); resets.push(...b.step(w.ctx()).reset); } };
    stand(both, w.player, away, 2);
    expect(king.bossInfo().engaged, 'not yet').toBe(false);
    deliverHit(w.ctx(), down, makeHit(w.player, down, { kind: 'swipe', damage: 999, knockback: 0 }));
    blow(w.ctx(), w.player, hurt);
    const left = hurt.hp(), full = whole.hp();
    expect(left).toBeLessThan(hurt.maxHp());
    stand(both, w.player, away, 0.1);
    expect(b.reports()[0].state).toBe('fighting');

    king.notice(w.ctx(), { ...w.player.pos }, 'boss');
    stand(both, w.player, here, 2 / 60);
    expect(b.reports()[0].state).toBe('asleep');
    let n = 0, landed = 0;
    stand(both, w.player, here, 10, () => {
      if (n++ % 30 === 0) for (const e of [hurt, whole]) for (const kind of ['swipe', 'shuriken'] as const) if (deliverHit(w.ctx(), e, makeHit(w.player, e, { kind, damage: 5, knockback: 0 })).applied) landed++;
    });
    expect(king.bossInfo().engaged, 'his fight is on').toBe(true);
    expect(landed, 'no hit of his counts').toBe(0);

    w.sim.actors.splice(w.sim.actors.indexOf(king as unknown as Actor), 1);
    stand(both, w.player, away, 3.2);
    expect(b.reports()[0].state).not.toBe('asleep');
    expect([hurt.hp(), whole.hp()], 'as wounded as before, not healed').toEqual([left, full]);
    expect(down.alive(), 'the fallen is not standing').toBe(false);
    expect(resets).toEqual([]);
  });
  it("the Hollow Ronin carries his spawn's groupId", () => {
    const spawn = { ...roninSpawns()[0], groupId: G };
    expect(createHollowRonin(spawn, graveyard(), { shuriken: stubShuriken }).groupId).toBe(G);
  });
  it('the Bandit King in his fight beside a battle not won: it sleeps, he strikes the player on its ground, its blades do nothing', () => {
    // no fort: his arena is the 30 × 30 m round his post (z −5 … 25), and the ground lies inside it
    const ground = [box3(-12, 0, -4.5, 12, 0, 4)], here = at(0, 0, 0);
    const level: Level = { ...kingLevel(), battles: [{ groupId: G, gap: 0.4, ground }] };
    const blade = (id: number, x: number) => kingSpawn(id, at(x, 0, -3), yawOf(at(-x, 0, 3)), { groupId: G }, 'blade');
    const w = kingWorld([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 10), yaw: PI, groupId: 9 }, blade(7801, -8), blade(7802, 8)], at(0, 0, -20), level, 0, { henchmen: false });
    const king = w.king(), blades = w.enemies.filter((e) => e.id !== king.id), b = new Battles(w.sim.level);
    const both = { step: () => { w.step(); b.step(w.ctx()); } };
    stand(both, w.player, at(0, 0, -20), 0.2);
    expect(king.bossInfo().engaged).toBe(false);
    expect(b.reports()[0].state).toBe('waiting');

    king.notice(w.ctx(), { ...w.player.pos }, 'boss');
    expect(king.bossInfo().engaged).toBe(true);
    stand(both, w.player, here, 2 / 60);
    expect(b.reports()[0].state).toBe('asleep');

    const tells = () => w.events('enemyTelegraph', (e) => e.enemyId === king.id).length;
    const hits = () => w.events('hit', (e) => e.attackerId === king.id && e.targetId === w.player.id).length;
    const tellsBefore = tells(), hitsBefore = hits();
    let steps = 0;
    stand(both, w.player, here, 20, () => {
      expect(onGround(ground, w.player.pos.x, w.player.pos.z)).toBe(true);
      expect(blades.some((n) => n.awareness() === 'alert'), 'a sleeper does not notice him').toBe(false);
      return ++steps >= 300 && hits() > hitsBefore; // (5 s at least: time enough for a waking blade to see him)
    });
    expect(tells(), 'he begins an attack').toBeGreaterThan(tellsBefore);
    expect(hits(), 'and lands one').toBeGreaterThan(hitsBefore);
    expect(b.reports()[0].state).toBe('asleep');

    // his eyes: he hands `canSee` a bare place and yaw, so nobody knows him there: he keeps to no edge, and sees him on the ground whether the battle sleeps or
    // not. (An ordinary enemy in both directions, the Lead 859f8e5e: the player's hits land on him across it too. It was `false` while only the hits asked that)
    const from = at(0, 0, 9), look = () => canSee(w.ctx(), { pos: from, yaw: PI }, w.player, { range: 30, halfAngleDeg: 60, upDeg: 60, downDeg: 60, eyeHeight: 1.6 }).seen;
    expect(look(), 'asleep: he sees him').toBe(true);
    setBattleAsleep(w.sim.physics, G, false);
    expect(look(), 'awake: he does too').toBe(true);
    setBattleAsleep(w.sim.physics, G, true);

    const hp = blades[0].hp();
    expect(blow(w.ctx(), w.player, blades[0]).applied).toBe(false);
    expect(blades[0].hp()).toBe(hp);
    expect(blades[0].awareness()).not.toBe('alert');
  });
});

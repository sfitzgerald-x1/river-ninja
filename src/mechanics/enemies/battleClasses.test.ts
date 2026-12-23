// Membership in a battle is read from `groupId` on the actor itself (shared/battle.ts): a class without it would be blind and
// untouchable on its own ground. One row per class a level may author, by its real factory and with the real player (archer/testkit.ts
// `arena` and ROSTER build all six); the Hollow Ronin's own factory; and the real Bandit King (bandit/kingkit.ts) beside a battle not won.
import { describe, expect, it } from 'vitest';
import type { Actor, Level, SimContext } from '../../core/contract';
import { box3, yawOf, type Vec3 } from '../../core/math';
import { arena, at, bladeSpawn, flatLevel, ROSTER } from '../archer/testkit';
import { flatLevel as kingLevel, setupReal as kingWorld, spawn as kingSpawn } from '../bandit/kingkit';
import type { Player } from '../player';
import { createHollowRonin } from '../ronin';
import { graveyard, roninSpawns } from '../ronin/testkit';
import { onGround, setBattleAsleep } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { canSee } from '../shared/perception';
import { stubShuriken } from '../shared/testing/stubs';
import { Battles } from './battle';

const PI = Math.PI;
const G = 78;
const CLASSES = Object.keys(ROSTER) as (keyof typeof ROSTER)[];

/** He stands at `p`, whole, for up to `secs`; `each` may end it by returning true. */
const stand = (w: { step(): void }, player: Player, p: Vec3, secs: number, each: () => boolean | void = () => {}) => {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    player.health.hp = player.health.max;
    Object.assign(player.pos, p);
    w.step();
    if (each() === true) return;
  }
};
const blow = (ctx: SimContext, player: Actor, target: Actor) => deliverHit(ctx, target, makeHit(player, target, { kind: 'swipe', damage: 5, knockback: 0 }));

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
    stand(w, player, at(0, 0, 2), 4, () => {
      const hp = member.hp(), r = blow(w.ctx(), player, member);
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

describe('bosses and battles', () => {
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

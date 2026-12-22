// One real fight per mini-boss, won by his own bench's skilled bot with the REAL player and combat kit: on the step he
// falls the player has the power and full hearts. The same fight without BossPowers runs to the same end.
import { expect, it } from 'vitest';
import type { AbilityId, GameEvents } from '../core/contract';
import type { EventBus } from '../core/events';
import type { Sim } from '../core/sim';
import { campLevel, kingSpawn } from '../mechanics/bandit/arena';
import { fight as kingFight } from '../mechanics/bandit/bots';
import { setupReal } from '../mechanics/bandit/kingkit';
import { fight as empressFight } from '../mechanics/empress/bots';
import type { Player } from '../mechanics/player/player';
import { roninFight } from '../mechanics/ronin/bots';
import { makeHit } from '../mechanics/shared/damage';
import { fireField } from '../mechanics/shared/fire';
import { BossPowers } from './bossPowers';

interface World {
  sim: Sim;
  player: Player;
  ctx: () => ReturnType<Sim['context']>;
}
interface End {
  won: boolean;
  t: number;
  pipsLost: number;
}

/** Runs the game's own order after each sim step. At the fall the player is first brought down to 1 heart. */
function watch() {
  let powers: BossPowers | null = null;
  const seen = { falls: 0, unlocked: [] as GameEvents['abilityUnlocked'][], hp: -1, max: -1, has: [] as AbilityId[], fell: null as { x: number; y: number; z: number } | null };
  const has = (p: Player) => (p.hud().abilities ?? []).filter((a) => a.unlocked).map((a) => a.id);
  const onStep = ({ sim, player, ctx }: World) => {
    if (!powers) {
      powers = new BossPowers(sim.events as EventBus<GameEvents>, () => sim.actors);
      sim.events.on('bossDefeated', (e) => {
        seen.falls++;
        seen.fell = { ...sim.actors.find((a) => a.id === e.enemyId)!.pos };
      });
      sim.events.on('abilityUnlocked', (e) => seen.unlocked.push(e));
      expect(has(player)).toEqual([]);
    }
    const falls = seen.falls > 0 && !seen.unlocked.length;
    if (falls) player.health.hp = 1;
    powers.step(player, ctx);
    if (falls) Object.assign(seen, { hp: player.hp(), max: player.maxHp(), has: has(player) });
  };
  return { seen, onStep };
}

const fights: [string, AbilityId, (seed: number, onStep?: (w: World) => void) => End][] = [
  ['the Bandit King', 'berserk', (seed, on) => kingFight('skilled', seed, { camp: 'ascent', onStep: on && ((w) => on(w as unknown as World)) })],
  ['the Dragon Empress', 'fire', (seed, on) => empressFight('skilled', seed, { onStep: on && ((w) => on({ sim: w.sim, player: w.real as Player, ctx: () => w.ctx() })) })],
  ['the Hollow Ronin', 'phase', (seed, on) => roninFight('skilled', seed, { onStep: on && ((w) => on(w as unknown as World)) })],
];

it.each(fights)('%s falls in a real fight: %s and full hearts on that step', (_name, ability, fight) => {
  let seed = 1;
  let plain = fight(seed);
  while (!plain.won && seed < 6) plain = fight(++seed);
  expect(plain.won).toBe(true);
  const { seen, onStep } = watch();
  const end = fight(seed, onStep);
  expect([end.won, end.t, end.pipsLost]).toEqual([true, plain.t, plain.pipsLost]);
  expect(seen.falls).toBe(1);
  expect(seen.has).toEqual([ability]);
  expect(seen.max).toBeGreaterThan(1);
  expect(seen.hp).toBe(seen.max);
  expect(seen.unlocked).toEqual([{ id: ability, pos: seen.fell }]);
}, 240_000);

/** The real King on his last hit point, and the real player on 1 heart, 6 m apart; the game's order after each step. */
function lastBlow() {
  const w = setupReal([{ ...kingSpawn(), debugHp: 1 }], { x: 0, y: 0, z: -9 }, campLevel(), 0, { henchmen: false, autoRespawn: false });
  const player = w.player as unknown as Player;
  const king = w.sim.actors.find((a) => a.view().boss === 'banditKing')!;
  const powers = new BossPowers(w.sim.events as EventBus<GameEvents>, () => w.sim.actors);
  const unlocked: AbilityId[] = [];
  w.sim.events.on('abilityUnlocked', (e) => unlocked.push(e.id));
  for (let i = 0; i < 90; i++) w.step(); // (past the spawn-in)
  player.health.hp = 1;
  const has = () => (player.hud().abilities ?? []).filter((a) => a.unlocked).map((a) => a.id);
  return { w, player, king, powers, unlocked, has };
}

it('the King and the player fall in the same step: the power is his when he comes back, and the dead are not healed', () => {
  const { w, player, king, powers, unlocked, has } = lastBlow();
  king.receiveHit(makeHit(player, king, { kind: 'swipe', damage: 50, knockback: 0 }), w.ctx());
  player.health.invuln = 0;
  player.receiveHit(makeHit({ id: 0, pos: player.pos }, player, { kind: 'hazard', damage: 99, knockback: 0 }), w.ctx());
  expect([king.alive(), player.alive()]).toEqual([false, false]);
  powers.step(player, w.ctx);
  expect([player.hp(), unlocked, powers.abilities()]).toEqual([0, ['berserk'], ['berserk']]);
  player.respawn({ x: 0, y: 0, z: -9 }, w.ctx());
  player.restore(w.ctx());
  powers.step(player, w.ctx);
  expect([player.alive(), has(), unlocked]).toEqual([true, ['berserk'], ['berserk']]);
});

it('the King dies to burning ground of the player’s, with no blow struck: the power and full hearts, once', () => {
  const { w, player, king, powers, unlocked, has } = lastBlow();
  const field = fireField(w.sim.physics); // (nothing in his fight steps it, so the test does: only the Empress and the Shogun light the ground today)
  field.ignite(w.ctx(), { ownerId: player.id, faction: 'player', pos: { ...king.pos }, radius: 6, duration: 20, hitKind: 'fire' });
  for (let i = 0; i < 600 && king.alive(); i++) {
    player.health.hp = 1;
    player.health.invuln = 1;
    field.update(w.ctx());
    w.step();
    powers.step(player, w.ctx);
  }
  expect(king.alive()).toBe(false);
  expect([player.hp(), has(), unlocked]).toEqual([player.maxHp(), ['berserk'], ['berserk']]);
});

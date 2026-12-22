// One real fight per mini-boss, won by his own bench's skilled bot with the REAL player and combat kit: on the step he
// falls the player has the power and full hearts. The same fight without BossPowers runs to the same end.
import { expect, it } from 'vitest';
import type { AbilityId, GameEvents } from '../core/contract';
import type { EventBus } from '../core/events';
import type { Sim } from '../core/sim';
import { fight as kingFight } from '../mechanics/bandit/bots';
import { fight as empressFight } from '../mechanics/empress/bots';
import type { Player } from '../mechanics/player/player';
import { roninFight } from '../mechanics/ronin/bots';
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

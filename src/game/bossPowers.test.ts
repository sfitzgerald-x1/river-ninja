import { describe, expect, it } from 'vitest';
import type { AbilityId, Actor, GameEvents, Level, SimContext } from '../core/contract';
import { EventBus } from '../core/events';
import { BossPowers, type PowerPlayer } from './bossPowers';

const ctx = () => ({}) as SimContext;

function setup() {
  const bus = new EventBus<GameEvents>();
  const unlocked: GameEvents['abilityUnlocked'][] = [];
  bus.on('abilityUnlocked', (e) => unlocked.push(e));
  const granted: AbilityId[] = [];
  const life = { alive: true, restores: 0 };
  const player = {
    id: 1,
    pos: { x: 5, y: 0, z: 5 },
    alive: () => life.alive,
    grantAbility: (id: AbilityId) => void granted.push(id),
    restore: () => void life.restores++,
  } as unknown as PowerPlayer;
  const boss = { id: 9, pos: { x: 10, y: 2, z: -3 } } as unknown as Actor;
  const actors: Actor[] = [player, boss];
  return { bus, unlocked, granted, life, player, boss, actors, powers: new BossPowers(bus, () => actors) };
}
const forts = (...bossSpawnIds: number[]) => ({ forts: bossSpawnIds.map((bossSpawnId, i) => ({ id: i + 1, bossSpawnId })) }) as unknown as Level;

describe('BossPowers (a mini-boss falls: his power is the player’s at once)', () => {
  it('grants the power, restores the player and says so once, where the boss fell, however far away the player is', () => {
    const w = setup();
    w.powers.step(w.player, ctx);
    expect(w.granted).toEqual([]);
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 1, boss: 'banditKing' });
    w.boss.pos.x = 99; // (his body moves on; the place he fell is what counts)
    w.powers.step(w.player, ctx);
    expect(w.granted).toEqual(['berserk']);
    expect(w.life.restores).toBe(1);
    expect(w.unlocked).toEqual([{ id: 'berserk', pos: { x: 10, y: 2, z: -3 } }]);
    expect(w.powers.abilities()).toEqual(['berserk']);
  });

  it('gives each mini-boss’s own power; the Shogun and a boss without a name give nothing', () => {
    const w = setup();
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 3, boss: 'hollowRonin' });
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 2, boss: 'dragonEmpress' });
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 4, boss: 'shogun' });
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 5 });
    w.powers.step(w.player, ctx);
    expect(w.granted).toEqual(['phase', 'fire']);
    expect(w.unlocked.map((e) => e.id)).toEqual(['phase', 'fire']);
  });

  it('a fall reported twice, in the same step or later, repeats nothing', () => {
    const w = setup();
    const fall = () => w.bus.emit('bossDefeated', { enemyId: 9, fortId: 1, boss: 'banditKing' });
    fall();
    fall();
    w.powers.step(w.player, ctx);
    fall();
    w.powers.step(w.player, ctx);
    expect([w.granted.length, w.life.restores, w.unlocked.length]).toEqual([1, 1, 1]);
  });

  it('a player who dies in the same step has the power, and is not healed', () => {
    const w = setup();
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 1, boss: 'banditKing' });
    w.life.alive = false;
    w.powers.step(w.player, ctx);
    expect(w.granted).toEqual(['berserk']);
    expect(w.life.restores).toBe(0);
    expect(w.powers.abilities()).toEqual(['berserk']); // saved with the death
    w.life.alive = true;
    w.powers.step(w.player, ctx);
    expect([w.granted.length, w.life.restores, w.unlocked.length]).toEqual([1, 0, 1]); // no late heal
  });

  it('the power is in the save made as the boss falls, before the step pays it out', () => {
    const w = setup();
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 1, boss: 'banditKing' });
    expect(w.powers.abilities()).toEqual(['berserk']);
  });

  it('a boss already gone from the sim: the message plays at the player', () => {
    const w = setup();
    w.actors.pop();
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 1, boss: 'banditKing' });
    w.powers.step(w.player, ctx);
    expect(w.unlocked).toEqual([{ id: 'berserk', pos: { x: 5, y: 0, z: 5 } }]);
  });

  it('an old save with a boss beaten and his bell not rung has the power on resume, quietly and once', () => {
    const w = setup();
    w.powers.resume({ abilities: ['berserk'], beaten: [{ boss: 'banditKing' }, { boss: 'dragonEmpress' }, { boss: 'shogun' }, {}] }, w.player);
    expect(w.granted).toEqual(['berserk', 'fire']);
    w.bus.emit('bossDefeated', { enemyId: 9, fortId: 2, boss: 'dragonEmpress' });
    w.powers.step(w.player, ctx);
    expect([w.granted.length, w.life.restores, w.unlocked.length]).toEqual([2, 0, 0]);
  });

  it('a practice start has the powers of the bosses it skipped, not of a closed fort, quietly', () => {
    const w = setup();
    w.powers.skip(forts(901, 902, 903, 904), 2, w.player);
    expect(w.granted).toEqual(['berserk', 'fire']);
    w.powers.skip(forts(901, 902, 903, 904), 99, w.player); // no fourth power, none twice
    expect(w.granted).toEqual(['berserk', 'fire', 'phase']);
    expect([w.life.restores, w.unlocked.length]).toEqual([0, 0]);
    const closed = setup();
    closed.powers.skip(forts(901, -1, -1), 3, closed.player);
    expect(closed.granted).toEqual(['berserk']);
  });
});

// The user: "This way you always save at full health." A saved run loads with every heart he has earned FULL. In the game's boot
// order (main.ts), with its own player (registry: built with the start's 4 hearts), its own save and its own run.
import { describe, expect, it } from 'vitest';
import type { GameEvents, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { PLAYER } from '../mechanics/shared/tuning';
import { BossPowers } from './bossPowers';
import { HeartTracker, enterWithHearts } from './hearts';
import { components } from './registry';
import { resumePlayer } from './resume';
import { RunTracker } from './run';
import { applySaveToLevel, parseSave, provenWins, serializeSave, type RunSave } from './runSave';

const KEY = { level: 'ascent', seed: 1 };
const saveWith = (kills: number): string => {
  const ids = Array.from({ length: kills }, (_, i) => 1000 + i);
  return serializeSave({ v: 1, ...KEY, shrine: null, shrines: [], pose: null, time: 90, kills, deaths: 2, bosses: 0, beaten: [], rung: [], abilities: [], killed: ids, counted: ids, spent: [], savedAt: 0 } as RunSave);
};
const BOSSES = ['banditKing', 'dragonEmpress', 'hollowRonin'] as const;
/** One page: from the stored save to his first steps. */
function boot(stored: string | null, give?: Parameters<typeof HeartTracker.of>[3]) {
  const level = { terrain: terrainFromFn(-30, -30, 1, 61, 61, () => 0), solids: [], zones: [], rivers: [], decor: [], forts: BOSSES.map((_, i) => ({ id: i + 1, bossSpawnId: 900 + i })), pickups: [], checkpoints: [],
    bounds: box3(-30, -10, -30, 30, 30, 30), spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: BOSSES.map((boss, i) => ({ id: 900 + i, kind: 'shogun', boss, pos: { x: 20, y: 0, z: 20 }, yaw: 0, groupId: 90 + i })) } } as unknown as Level;
  const sim = new Sim(level);
  const parsed = parseSave(stored, KEY), saved = parsed && provenWins(parsed, level);
  if (saved) applySaveToLevel(level, saved);
  const player = components.createPlayer(sim, level);
  const powers = new BossPowers(sim.events, () => sim.actors);
  if (saved) powers.resume(saved, player);
  const run = new RunTracker(sim.events, () => player.id, () => '', undefined, 2.2, { resumeOnDeath: true });
  const hearts = HeartTracker.of(PLAYER.hearts, saved, () => powers.count, give);
  const said: string[] = [];
  sim.events.on('heal', () => said.push('heal'));
  sim.events.on('maxHealthUp', (e) => said.push(e.gained ? 'gained' : 'set'));
  const spawn = (reason: GameEvents['playerSpawn']['reason']) => {
    if (reason === 'start') {
      run.start(0);
      if (saved) run.restore(saved);
    }
    sim.events.emit('playerSpawn', { pos: { ...player.pos }, yaw: 0, reason, duration: 0.85 });
    enterWithHearts(hearts, run.uniqueKills, reason, player, sim.events);
  };
  sim.events.on('playerRespawn', () => spawn('respawn'));
  spawn('start');
  const step = (seconds = FIXED_DT) => { for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) sim.step(emptyInput(), FIXED_DT); };
  step(1.5);
  const ctx = () => sim.context(emptyInput(), FIXED_DT), beaten = [...(saved?.beaten ?? [])];
  /** Mini-boss i falls: the rest of that step as main.ts has it. */
  const fell = (i: number) => {
    sim.events.emit('bossDefeated', { enemyId: 900 + i, fortId: i + 1, boss: BOSSES[i] });
    beaten.push({ fortId: i + 1, boss: BOSSES[i] });
    const heart = hearts.grown(run.uniqueKills, 'boss');
    if (heart) sim.events.emit('maxHealthUp', heart);
    powers.step(player, ctx);
  };
  const hurt = (damage: number) => player.receiveHit({ attackerId: 0, kind: 'hazard', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: false }, ctx());
  const disk = () => serializeSave({ ...(saved ?? parseSave(saveWith(0), KEY)!), ...hearts.saved(), beaten });
  return { sim, player, step, said, fell, hurt, disk, hp: () => [player.hp(), player.maxHp()] };
}

describe('a page starts with full hearts', () => {
  for (const [kills, max] of [[0, 4], [9, 4], [10, 5], [30, 6], [60, 7]] as const)
    it(`a run saved with ${kills} counted kills loads with ${max} of ${max}, and says nothing about it`, () => {
      const p = boot(saveWith(kills));
      expect(p.hp()).toEqual([max, max]);
      expect(p.said).toEqual(['set']);
    });

  it('a new run: 4 of 4', () => expect(boot(null).hp()).toEqual([4, 4]));

  it('and after a death too', () => {
    const p = boot(saveWith(30));
    p.step(2);
    p.player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 99, knockback: { x: 0, y: 0, z: 0 }, pos: { ...p.player.pos }, heavy: false }, p.sim.context(emptyInput(), FIXED_DT));
    expect(p.player.alive()).toBe(false);
    p.step(2.2);
    resumePlayer(p.player, { x: 0, y: 0, z: 0 }, p.sim.context(emptyInput(), FIXED_DT));
    p.step(1.5);
    expect(p.hp()).toEqual([6, 6]);
  });
});

describe('a heart from each mini-boss, once that switch is on', () => {
  const ON = { killsGive: false, bossesGive: true };
  it('he falls: one more, all of them full, said once; it holds after a death and after a reload', () => {
    const p = boot(null, ON);
    p.hurt(2);
    expect(p.hp()).toEqual([2, 4]);
    p.fell(0);
    expect([p.hp(), p.said]).toEqual([[5, 5], ['set', 'gained']]);
    p.step(2);
    p.hurt(99);
    expect(p.player.alive()).toBe(false);
    p.step(2.2);
    resumePlayer(p.player, { x: 0, y: 0, z: 0 }, p.sim.context(emptyInput(), FIXED_DT));
    p.step(1.5);
    expect(p.hp()).toEqual([5, 5]);
    p.fell(1);
    const q = boot(p.disk(), ON);
    expect([q.hp(), q.said]).toEqual([[6, 6], ['set']]);
  });

  it('he dies in the same step: the heart is his when he comes back', () => {
    const p = boot(null, ON);
    p.hurt(99);
    p.fell(0);
    expect([p.player.alive(), p.player.hp()]).toEqual([false, 0]);
    p.step(2.2);
    resumePlayer(p.player, { x: 0, y: 0, z: 0 }, p.sim.context(emptyInput(), FIXED_DT));
    p.step(1.5);
    expect(p.hp()).toEqual([5, 5]);
  });

  it('off, as the game has it now: a boss heals him and gives no heart, before and after a reload', () => {
    const p = boot(null);
    p.hurt(2);
    p.fell(0);
    expect([p.hp(), p.said, boot(p.disk()).hp()]).toEqual([[4, 4], ['set'], [4, 4]]);
  });
});

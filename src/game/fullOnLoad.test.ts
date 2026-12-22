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
/** One page: from the stored save to his first steps. */
function boot(stored: string | null) {
  const level = { terrain: terrainFromFn(-30, -30, 1, 61, 61, () => 0), solids: [], zones: [], rivers: [], decor: [], forts: [], pickups: [], checkpoints: [],
    bounds: box3(-30, -10, -30, 30, 30, 30), spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] } } as unknown as Level;
  const sim = new Sim(level);
  const parsed = parseSave(stored, KEY), saved = parsed && provenWins(parsed, level);
  if (saved) applySaveToLevel(level, saved);
  const player = components.createPlayer(sim, level);
  const powers = new BossPowers(sim.events, () => sim.actors);
  if (saved) powers.resume(saved, player);
  const run = new RunTracker(sim.events, () => player.id, () => '', undefined, 2.2, { resumeOnDeath: true });
  const hearts = new HeartTracker(PLAYER.hearts);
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
  return { sim, player, step, said, hp: () => [player.hp(), player.maxHp()] };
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

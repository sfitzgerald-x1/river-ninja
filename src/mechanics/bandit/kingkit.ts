// Test helpers for the Bandit King specs (imported by *.test.ts only): the bandit testkit with the King's factory.
import type { EnemySpawn, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { createShogun } from '../boss';
import { isKing, withBanditKing, type BanditKing } from './king';
import { flatLevel, setup as baseSetup, setupReal as baseSetupReal, type WorldOptions } from './testkit';

export * from './testkit';

export interface KingWorldOptions extends WorldOptions {
  /** The King spawns his henchmen (default true). */
  henchmen?: boolean;
}

const withKing = <W extends { sim: { actors: unknown[] } }>(w: W) => ({ ...w, king: () => (w.sim.actors as Parameters<typeof isKing>[0][]).find(isKing) as BanditKing });

export function setup(spawns: EnemySpawn[], playerAt: Vec3, level: Level = flatLevel(), playerYaw = 0, opts: KingWorldOptions = {}) {
  return withKing(baseSetup(spawns, playerAt, level, playerYaw, { ...opts, shogun: withBanditKing(createShogun, { henchmen: opts.henchmen ?? true }) }));
}
export function setupReal(spawns: EnemySpawn[], playerAt: Vec3, level: Level = flatLevel(), playerYaw = 0, opts: KingWorldOptions = {}) {
  return withKing(baseSetupReal(spawns, playerAt, level, playerYaw, { ...opts, shogun: withBanditKing(createShogun, { henchmen: opts.henchmen ?? true }) }));
}
export type World = ReturnType<typeof setup> | ReturnType<typeof setupReal>;

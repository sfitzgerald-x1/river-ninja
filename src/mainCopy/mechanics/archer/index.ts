// The ARCHER ninja class (plan §9.2). Public API: `createArcher` (an EnemyFactory) — wire it as
// `byClass({ blade: createNinja, archer: createArcher, … })`.
import type { EnemyFactory } from '../shared/enemy';
import { createArcher as create } from './archer';

export const createArcher: EnemyFactory = create;
export { ArcherActor, ARCHER_AI, isArcher, rememberAuthoredZones, type ArcherDebug, type ArcherRole } from './archer';
export { ARROW, flightClear, flightPath, heightAt, solveShot, type ArrowShot } from './ballistics';
export { ShotBook, shotBookFor } from './shots';

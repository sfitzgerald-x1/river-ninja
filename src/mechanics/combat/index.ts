// Combat & weapons (player swipes, charge spin, shurikens, assassinations, lock-on). Owned by combat.
//   const kit = createCombatKit();                                  // one per Sim
//   const player = createPlayer({ spawn, yaw, combat: kit.combat });
//   spawnEnemies(level, factories, { shuriken: kit.shuriken }, (a) => sim.add(a));
export { createCombatKit, type CombatKitEx } from './kit';
export { createPlayerCombat, PlayerCombat, chargeFor, spinFor, type PlayerCombatDeps } from './playerCombat';
export { createShuriken, Shuriken, isCuttable, type Cuttable } from './shuriken';
export { LockOn } from './lockOn';
export { AUTO, applyLookFirstParam } from './autoTarget';

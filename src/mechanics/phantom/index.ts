// Phantom ninja class (3D): an ink assassin that vanishes and leaps out of a portal from out of the player's view.
// Public API: `createPhantom` (an EnemyFactory; wire it with byClass) — see docs/mechanics/plan.md §9.2.
import type { EnemyFactory } from '../shared/enemy';
import { createPhantom as create } from './phantom';

export const createPhantom: EnemyFactory = create;
export { PhantomActor, PHANTOM_AI, isPhantom, purgePredecessor, releaseClaimsOf, rejectDuplicateId, claimTeleportLock, releaseTeleportLock, teleportLockFree, teleportLockHolder, teleportLockRecord, wantTeleportLock, reserveInterval, cancelInterval, intervalAllows, intervalOf, type PhantomDebug, type PhantomRole, type TeleportSequencer } from './phantom';
export { APPEAR, checkAppear, landingFor, leapClear, leapPoint, playerView, searchAppearPoint, standable, type AppearCandidate, type AppearReject, type AppearSearch } from './appear';

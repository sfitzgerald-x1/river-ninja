// Movement & parkour (3D): the real player. `createPlayer(opts)` → PlayerActor (motor + health + injected combat).
import { Player, type PlayerOptionsEx } from './player';

export { LOCAL, Motor, type Ledge, type MotorStepResult } from './motor';
export { Player, type PlayerOptionsEx } from './player';

/** `autoRespawn` (default true): false keeps a dead player dead until the game calls respawn() (the death beat). */
export function createPlayer(opts: PlayerOptionsEx): Player {
  return new Player(opts);
}

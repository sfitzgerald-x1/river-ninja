// Movement & parkour (3D): the real player. `createPlayer(opts)` → PlayerActor (motor + health + injected combat).
import type { PlayerOptions } from '../shared/player';
import { Player } from './player';

export { LOCAL, Motor, type Ledge, type MotorStepResult } from './motor';
export { Player } from './player';

export function createPlayer(opts: PlayerOptions): Player {
  return new Player(opts);
}

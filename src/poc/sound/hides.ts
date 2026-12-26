import { BODY_SIZE, CROUCH_HEIGHT, type SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { denseDepth } from '../../mechanics/shared/growth';
import { concealment } from '../../mechanics/shared/perception';

/** Would he be hidden if he crouched with his feet here? As the game answers it (player.ts), and as main.ts hands it to the sound. */
export const hides = (ctx: Pick<SimContext, 'level' | 'physics'>, pos: Vec3): boolean =>
  concealment(ctx.physics, bodyBox({ pos, radius: BODY_SIZE.player.radius, height: CROUCH_HEIGHT }), true, denseDepth(ctx, pos)) !== null;

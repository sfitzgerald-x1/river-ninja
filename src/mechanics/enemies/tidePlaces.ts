import type { Actor, Battle, SimContext } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import type { PlayerCamera } from '../shared/perception';

type Place = NonNullable<Battle['hides']>[number];

/** Third-person eye, or the same head fallback as inPlayerView for a scripted player. */
export function tideEye(player: Actor): Vec3 {
  const cam = (player as Actor & { camera?(): PlayerCamera | null }).camera?.();
  if (cam) return cam.pos;
  const { min, max } = player.bounds();
  return { x: (min.x + max.x) / 2, y: max.y - 0.15, z: (min.z + max.z) / 2 };
}

/** Two behind each trunk. Never cache these across the sign or an entrance cut. */
export function spots(physics: SimContext['physics'], place: Place, eye: Vec3): Vec3[] {
  const { trunks, behind } = place.cover!;
  return trunks.flatMap(t => {
    const dx = t.x - eye.x, dz = t.z - eye.z, d = Math.hypot(dx, dz) || 1;
    return behind.map(k => {
      const x = t.x + k * dx / d, z = t.z + k * dz / d;
      return { x, y: physics.groundHeight(x, z, place.exit.y + 3).y, z };
    });
  });
}

export function passes(ctx: SimContext, place: Place, clear: number): boolean {
  if (!ctx.player) return true;
  if (distXZ(ctx.player.pos, place.by ? place.at : place.exit) < clear) return false;
  if (!place.cover) return true;
  const eye = tideEye(ctx.player);
  for (const p of spots(ctx.physics, place, eye)) {
    const d = distXZ(p, eye);
    if (!d) return false;
    for (const height of [1.55, 0.8]) for (const side of [-0.18, 0.18]) {
      if (ctx.physics.lineOfSight(eye, { x: p.x - side * (p.z - eye.z) / d,
        y: p.y + height, z: p.z + side * (p.x - eye.x) / d })) return false;
    }
  }
  return true;
}

import type { Camera, Scene } from 'three';
import type { Vec3 } from '../../core/math';

/** Characters publishes its live world-space centreline after sync. World
 * reads it this frame, including while Phase hides the solid silhouette. */
export const forestScarf = new WeakMap<Scene, {
  readonly points: readonly Readonly<Vec3>[];
  readonly halfWidth: number;
}>();

/** VFX runs before World. Both sample the same current pose, not a weight
 * left by the previous frame (which could be on the other side of a jump). */
export const forestWeather = new WeakMap<Scene, {
  sample(player: Vec3 | undefined, camera: Camera): number;
  weight: number;
}>();

export function forestWeight(scene: Scene | undefined, player: Vec3 | undefined, camera: Camera) {
  return scene ? forestWeather.get(scene)?.sample(player, camera) ?? 0 : 0;
}

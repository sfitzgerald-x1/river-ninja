// Program re-key counter for a measurement window. three recomputes a material's program parameters + cache key
// (WebGLPrograms.getParameters → material.customProgramCacheKey) whenever an object drawn with it differs in
// program-relevant state from the previous one (receiveShadow, instancing, instance colour, fog, target colour space,
// lights, …); in steady state that is wasted CPU + garbage. The counter is installed on Material.prototype only between
// countRekeys() and the returned stop() — call stop() in `finally` — and holds material references only until the caller
// drops the returned map.
import * as THREE from 'three';

export function countRekeys(proto: { customProgramCacheKey(): string } = THREE.Material.prototype): () => Map<object, number> {
  const counts = new Map<object, number>();
  const orig = proto.customProgramCacheKey;
  let active = true;
  const counter = function (this: object) {
    if (active) counts.set(this, (counts.get(this) ?? 0) + 1);
    return orig.call(this);
  };
  proto.customProgramCacheKey = counter;
  return () => {
    if (active) {
      active = false;
      // put the original back unless someone patched over us since (then our wrapper stays as a silent pass-through)
      if (proto.customProgramCacheKey === counter) proto.customProgramCacheKey = orig;
    }
    return counts;
  };
}

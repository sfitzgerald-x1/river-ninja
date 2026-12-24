import type { Material, RenderTarget, Scene, ShaderMaterial } from 'three';
import type { Fall } from '../../core/contract';

// Limit the skyline correction to the same spill as the terrain wash.
export const gorgeBanks = new WeakMap<Scene, Fall>();

// Only the pigment attachment of InkPost repurposes opaque alpha as brush
// pressure. The canvas, reflections and other offscreen targets need opacity.
export const nibTargets = new WeakSet<RenderTarget>();

export function nibPass(material: Material) {
  const inkPass = { value: false };
  material.onBeforeRender = renderer => {
    const target = renderer.getRenderTarget();
    inkPass.value = target !== null && nibTargets.has(target);
  };
  return inkPass;
}

export function withNib(material: ShaderMaterial) {
  material.uniforms.inkPass = nibPass(material);
  return material;
}

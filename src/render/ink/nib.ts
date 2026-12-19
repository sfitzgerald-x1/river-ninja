import type { RenderTarget, ShaderMaterial } from 'three';

// Only the pigment attachment of InkPost repurposes opaque alpha as brush
// pressure. The canvas, reflections and other offscreen targets need opacity.
export const nibTargets = new WeakSet<RenderTarget>();

export function withNib(material: ShaderMaterial) {
  const inkPass = material.uniforms.inkPass = { value: false };
  material.onBeforeRender = renderer => {
    const target = renderer.getRenderTarget();
    inkPass.value = target !== null && nibTargets.has(target);
  };
  return material;
}

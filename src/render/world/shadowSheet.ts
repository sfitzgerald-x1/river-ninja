import * as T from 'three';

/**
 * The sun's shadow map, made by us before three makes its own. Only its depth is ever read, but three gives it a colour
 * layer of four channels as well, as big as the depth itself: 16 MB for 2048 x 2048. A picture must have some colour layer
 * to be drawn on, so this one has the smallest there is, one channel of 8 bits.
 *
 * Everything else is as WebGLShadowMap makes it for PCFShadowMap. Where the renderer's kind of shadow is another one, or is
 * changed, three throws this away and makes its own.
 */
export function shadowSheet(size: number): T.WebGLRenderTarget {
  const depth = new T.DepthTexture(size, size, T.UnsignedIntType);
  depth.name = 'sun.shadowMap';
  depth.format = T.DepthFormat;
  depth.compareFunction = T.LessEqualCompare;
  depth.minFilter = depth.magFilter = T.LinearFilter;
  return new T.WebGLRenderTarget(size, size, { format: T.RedFormat, depthTexture: depth });
}

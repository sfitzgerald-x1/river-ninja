import * as T from 'three';
import { expect, it } from 'vitest';
import { shadowSheet } from './shadowSheet';

it('is three’s own shadow map for soft shadows, but for the colour nobody reads', () => {
  const sheet = shadowSheet(2048), depth = sheet.depthTexture!;
  expect([sheet.width, sheet.height, sheet.texture.format, sheet.texture.type]).toEqual([2048, 2048, T.RedFormat, T.UnsignedByteType]);
  expect([depth.image.width, depth.image.height, depth.format, depth.type]).toEqual([2048, 2048, T.DepthFormat, T.UnsignedIntType]);
  expect([depth.compareFunction, depth.minFilter, depth.magFilter]).toEqual([T.LessEqualCompare, T.LinearFilter, T.LinearFilter]);
  expect([sheet.samples, sheet.texture.generateMipmaps]).toEqual([0, false]);
});

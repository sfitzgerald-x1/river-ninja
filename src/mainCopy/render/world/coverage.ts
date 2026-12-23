import type { TerrainData } from '../../core/contract';
import { Heightfield } from '../../core/terrain';

export interface CoverageInput {
  data: TerrainData;
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
  pool: Uint8ClampedArray;
  poolWidth: number;
  poolHeight: number;
}

function coverage(x: number, lo: number, hi: number) {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return 255 * t * t * (3 - 2 * t);
}

/** Decode the multiply layers before mipmapping. Keep the packed stain in raw
 * alpha: writing through a canvas would premultiply the other channels. */
export function packCoverage({ data, pixels, width, height, pool, poolWidth, poolHeight }: CoverageInput) {
  const terrain = new Heightfield(data), w = terrain.maxX - data.originX, h = terrain.maxZ - data.originZ;
  const sample = (t: number, size: number) => Math.floor((t - Math.floor(t)) * size);
  for (let row = 0; row < height; row++) {
    const z = data.originZ + (row + .5) * h / height;
    for (let col = 0; col < width; col++) {
      const x = data.originX + (col + .5) * w / width, y = terrain.height(x, z) * .014;
      const u = sample(x * .033 + y, poolWidth), v = sample(-z * .033 - y, poolHeight);
      const i = 4 * (col + row * width), light = pixels[i] / 255;
      pixels[i + 1] = coverage(light - pixels[i + 1] / 255, .04, .65);
      pixels[i + 2] = coverage(light - pixels[i + 2] / 255, .12, .75);
      pixels[i] = 255 * (.27 + .73 * light * light);
      pixels[i + 3] = pool[4 * (u + poolWidth * v)];
    }
  }
  return new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
}

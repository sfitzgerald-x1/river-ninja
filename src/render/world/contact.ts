import * as T from 'three';
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { Rng } from '../../core/math';
import { brush, dab, sheet } from '../ink/brush';

/** A baked wash of ambient ink under grounded objects. Map in XZ so it hugs the heightfield,
 * including sloping banks. No shadow passes, frame-to-frame jitter or hovering decals. */
export function contact(level: Level, field: T.CanvasTexture) {
  const data = level.terrain, terrain = new Heightfield(data), r = new Rng(level.backdrop.seed);
  const w = terrain.maxX - data.originX, h = terrain.maxZ - data.originZ;
  const c = sheet(Math.min(2048, w * 8), Math.min(2048, h * 8));
  c.fillStyle = '#fff'; c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  c.scale(c.canvas.width / w, c.canvas.height / h); c.translate(-data.originX, -data.originZ);
  const ink = '#000';
  for (const d of level.decor) {
    const { x, y, z } = d.pos;
    if (d.kind === 'mist' || Math.abs(y - terrain.height(x, z)) > 1.7) continue;
    if (d.kind === 'torii') {
      c.save(); c.translate(x, z); c.rotate(-d.yaw); c.scale(d.scale, d.scale);
      for (const side of [-1, 1]) for (let i = 1; i <= 11; i++) {
        dab(c, 2.1 * side + .16, .06, .24 + i * .11, .18 + i * .046, ink, .11);
      }
      c.restore(); continue;
    }
    const small = ['grass', 'reeds', 'lantern', 'stoneLantern', 'banner'].includes(d.kind);
    const size = d.scale * (small ? .41 : d.kind === 'rock' ? .91 : ['pagoda', 'house'].includes(d.kind) ? 4.8 : 1.64);
    const spread = small ? .5 : 1;
    for (let i = 0; i < 21; i++) {
      const t = i / 21, length = size * (1.38 - t), offset = length * .46;
      dab(c, x + offset + r.range(-.19, .19) * size, z + r.range(-.22, .22) * size,
        length * 1.21, length * .61, ink, (.021 + t * .056) * spread, r.range(-.26, .26));
    }
  }
  for (const { box: { min, max } } of level.solids) {
    if (min.y > terrain.height((min.x + max.x) / 2, (min.z + max.z) / 2) + .8) continue;
    c.fillStyle = ink;
    for (let j = 0; j < 14; j++) {
      const pad = .12 + j * j * .008;
      c.globalAlpha = .104 - .0066 * j;
      c.fillRect(min.x - pad, min.z - pad, max.x - min.x + pad * 2, max.z - min.z + pad * 2);
    }
  }
  // Earth-painted plazas interrupt the route paint. Sweep a worn track through
  // each torii (G), and settle petals under flowering trees (B). Multiplying
  // only one channel leaves the base contact wash (R) intact.
  c.globalAlpha = 1; c.globalCompositeOperation = 'multiply';
  for (const { pos, kind, yaw, scale } of level.decor) {
    if (kind === 'blossom') {
      dab(c, pos.x, pos.z, 5 * scale, 4 * scale, '#ff0', .72);
      dab(c, pos.x + 1, pos.z, 6 * scale, 5 * scale, '#ff0', .42);
    } else if (kind === 'torii') {
      c.save(); c.translate(pos.x, pos.z); c.rotate(-yaw);
      for (let i = 0; i < 25; i++) {
        const x = r.range(-1.4, 1.4) * scale;
        brush(c, r, '#f0f', x, -r.range(11, 24), x, r.range(34, 90), r.range(.45, 2.1), .5, r.range(-1.2, 1.2), .28);
      }
      c.restore();
    }
  }
  // Collapse the multiply layers to coverage before mipmapping. A stores
  // the broad height-dependent stain; the fine scuffs are too small to bake.
  // Use raw bytes: canvas premultiplication would damage the other channels.
  const { width, height } = c.canvas;
  const pixels = c.getImageData(0, 0, width, height).data;
  const source = field.image as HTMLCanvasElement;
  const pool = source.getContext('2d')!.getImageData(0, 0, source.width, source.height).data;
  const sample = (t: number, size: number) => Math.floor((t - Math.floor(t)) * size);
  for (let row = 0; row < height; row++) {
    const z = data.originZ + (row + .5) * h / height;
    for (let col = 0; col < width; col++) {
      const x = data.originX + (col + .5) * w / width, y = terrain.height(x, z) * .014;
      const u = sample(x * .033 + y, source.width), v = sample(-z * .033 - y, source.height);
      const i = 4 * (col + row * width), light = pixels[i] / 255;
      pixels[i + 1] = 255 * T.MathUtils.smoothstep(light - pixels[i + 1] / 255, .04, .65);
      pixels[i + 2] = 255 * T.MathUtils.smoothstep(light - pixels[i + 2] / 255, .12, .75);
      pixels[i] = 255 * (.27 + .73 * light * light);
      pixels[i + 3] = pool[4 * (u + source.width * v)];
    }
  }
  const map = new T.DataTexture(new Uint8Array(pixels.buffer), width, height);
  map.generateMipmaps = true;
  map.magFilter = T.LinearFilter; map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return { contactMap: { value: map }, bounds: { value: new T.Vector4(data.originX, data.originZ, w, h) } };
}

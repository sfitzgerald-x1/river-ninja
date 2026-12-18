import * as T from 'three';
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { Rng } from '../../core/math';
import { dab, sheet } from '../ink/brush';

/** A baked wash of ambient ink under grounded objects. Map in XZ so it hugs the heightfield,
 * including sloping banks. No shadow passes, frame-to-frame jitter or hovering decals. */
export function contact(level: Level) {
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
  const map = new T.CanvasTexture(c.canvas);
  map.flipY = false;
  return { contactMap: { value: map }, bounds: { value: new T.Vector4(data.originX, data.originZ, w, h) } };
}

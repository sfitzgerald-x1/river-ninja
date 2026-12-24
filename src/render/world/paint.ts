import type { DecorKind, Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { Rng, type Vec3 } from '../../core/math';
import { brush, dab } from '../ink/brush';
import { type CoverageInput, packCoverage } from './coverage';

// Only grounded props consume brush randomness. Adding a marker must not
// shift the seeded wash or the worn track under later torii.
const groundWash = new Set<DecorKind>([
  'pine', 'campfire', 'maple', 'bamboo', 'grass', 'reeds', 'rock', 'lantern',
  'torii', 'banner', 'blossom', 'boat', 'house', 'pagoda', 'bridge', 'stoneLantern', 'fence',
]);

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type PaintData = Pick<Level, 'terrain' | 'decor' | 'solids' | 'backdrop'> & { denWay?: readonly Vec3[] };
export type PaintJob = Omit<CoverageInput, 'data' | 'pixels'> & { level: PaintData };

/** A baked wash of ambient ink under grounded objects. Map in XZ so it hugs the heightfield,
 * including sloping banks. No shadow passes, frame-to-frame jitter or hovering decals. */
export function paint(c: Context, level: PaintData, preview = false) {
  const data = level.terrain, terrain = new Heightfield(data), r = new Rng(level.backdrop.seed);
  const w = terrain.maxX - data.originX, h = terrain.maxZ - data.originZ;
  c.fillStyle = '#fff'; c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  c.scale(c.canvas.width / w, c.canvas.height / h); c.translate(-data.originX, -data.originZ);
  const ink = '#000';
  for (const d of level.decor) {
    const { x, y, z } = d.pos;
    if (!groundWash.has(d.kind) || Math.abs(y - terrain.height(x, z)) > 1.7) continue;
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
      // Advance the same seed for the preview so paths land in the same place.
      const px = x + offset + r.range(-.19, .19) * size, pz = z + r.range(-.22, .22) * size, angle = r.range(-.26, .26);
      if (!preview || i === 10) dab(c, px, pz, length * 1.21, length * .61, ink, (preview ? .61 : .021 + t * .056) * spread, angle);
    }
  }
  for (const { box: { min, max } } of level.solids) {
    if (min.y > terrain.height((min.x + max.x) / 2, (min.z + max.z) / 2) + .8) continue;
    c.fillStyle = ink;
    for (let j = preview ? 6 : 0; j < 14; j += preview ? 14 : 1) {
      const pad = .12 + j * j * .008;
      c.globalAlpha = preview ? .47 : .104 - .0066 * j;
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
    } else if (kind === 'torii' && !level.denWay) {
      c.save(); c.translate(pos.x, pos.z); c.rotate(-yaw);
      for (let i = 0; i < 25; i++) {
        const x = r.range(-1.4, 1.4) * scale;
        brush(c, r, '#f0f', x, -r.range(11, 24), x, r.range(34, 90), r.range(.45, 2.1), .5, r.range(-1.2, 1.2), .28);
      }
      c.restore();
    }
  }
  // With authored roads the guessed torii wash is unused. Reuse G for
  // foot pressure, feathered in metres in both preview and worker atlases.
  if (level.denWay) {
    c.beginPath();
    for (const {x,z} of level.denWay) c.lineTo(x,z);
    c.lineJoin = c.lineCap = 'round';
    c.strokeStyle = '#f0f'; c.globalAlpha = .11;
    for (let i=0; i<8; i++) {
      c.lineWidth = 2.14 - .19*i;
      c.stroke();
    }
  }
}

export function paintAndPack(c: Context, { level, ...input }: PaintJob) {
  paint(c, level);
  const pixels = c.getImageData(0, 0, input.width, input.height).data;
  return packCoverage({ ...input, data: level.terrain, pixels });
}

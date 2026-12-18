import type { Decor } from '../../core/contract';
import { Rng } from '../../core/math';
import { PALETTE } from '../../core/palette';
import { brush, dab, polygon, wash, type Ctx } from '../ink';
import { bamboo, boulder, pine, tuft } from './trees';

const paper = '#faf4e9';

function eaves(c: Ctx, r: Rng, ink: string, w: number, y: number, h: number) {
  const points = [[-1, -0.34], [-0.94, -0.19], [-0.62, -0.34], [-0.35, -0.69], [-0.2, -1], [0.2, -1], [0.35, -0.69], [0.62, -0.34], [0.94, -0.19], [1, -0.34], [0.86, -0.01], [0.47, 0.1], [-0.47, 0.1], [-0.86, -0.01]];
  polygon(c, points.map(([a, b]) => [a * w, b * h + y]), ink);
  for (let j = -1; j <= 1; j += 0.05) {
    brush(c, r, ink, w * 0.18 * j, y - h, w * j, y - h * j * j * 0.16, 1.6, 0.4, j * h * 0.28);
    brush(c, r, paper, w * 0.21 * j, y - h, w * j, y - h * j * j * 0.23, 0.94, 0.25, j * h * 0.3, r.range(0.16, 0.6));
  }
  brush(c, r, ink, -w * 0.29, y - h - 3, w * 0.28, y - h - 3, 4, 4, 3);
  brush(c, r, ink, -w, y - h * 0.18, w, y - h * 0.18, 3, 3, h * 0.32);
}

function hall(c: Ctx, r: Rng, ink: string, tiers: number, width: number) {
  for (let i = 0; i < tiers; i++) {
    const w = width * (1 - 0.11 * i), h = i === 0 ? 54 : 38, y = i === 0 ? 0 : -54 - (i - 1) * 38;
    c.fillStyle = '#ded5c6'; c.fillRect(-w * 0.7, y - h, w * 1.4, h);
    for (let j = -4; j <= 4; j++) {
      const x = j * w * 0.17;
      brush(c, r, ink, x, y, x, y - h, j % 2 ? 2 : 4, 3);
      if (j < 4) {
        c.fillStyle = ink; c.fillRect(x, y - h + 9, w * 0.17, h * 0.43);
        for (let k = 1; k <= 3; k++) brush(c, r, paper, x + k * w * 0.04, y - h + 11, x + k * w * 0.04, y - h * 0.38, 1.7, 1, 0, 0.68);
      }
    }
    brush(c, r, ink, -w * 0.79, y - 1, w * 0.79, y - 1, 5, 4);
    eaves(c, r, ink, w, y - h, i === tiers - 1 ? 37 : 23);
  }
  if (tiers > 1) {
    const top = -91 - (tiers - 1) * 38;
    brush(c, r, ink, 0, top, 0, top - 37, 5);
    for (let i = 1; i <= 5; i++) dab(c, 0, top - i * 5, 6 - i, 1.5, ink);
  }
}

function lamp(c: Ctx, r: Rng, ink: string, x: number, y: number) {
  dab(c, x, y, 11, 16, ink);
  dab(c, x, y, 10, 14, '#c25d34');
  dab(c, x - 1, y - 2, 6, 11, '#ffbc73');
  for (let j = -2; j <= 2; j++) brush(c, r, ink, x - 10, y + j * 4, x + 10, y + j * 4, 1, 0.6, 1, 0.52);
  brush(c, r, ink, x, y + 15, x - 2, y + 28, 3, 0.5, 1);
}

export function decoration(c: Ctx, d: Decor, ink: string) {
  const r = new Rng(d.seed);
  switch (d.kind) {
    case 'pine': case 'blossom': pine(c, r, ink, d.kind === 'blossom'); break;
    case 'bamboo': bamboo(c, r, ink); break;
    case 'grass': case 'reeds': tuft(c, r, 0, 0, d.kind === 'grass' ? 27 : 42, ink, d.kind === 'reeds'); break;
    case 'rock': boulder(c, r, ink); break;
    case 'house': hall(c, r, ink, 1, 92); break;
    case 'pagoda': hall(c, r, ink, 4, 79); break;
    case 'fort': hall(c, r, ink, 4, 164); break;
    case 'gate': case 'torii':
      for (const sign of [-1, 1]) {
        brush(c, r, ink, sign * 50, 1, sign * 42, -122, 13, 9);
        brush(c, r, ink, sign * 50, 1, sign * 49, -21, 17, 16);
        brush(c, r, paper, sign * 50 - 3, -19, sign * 42 - 3, -119, 1.8, 0.5, 0, 0.52);
      }
      brush(c, r, ink, -72, -98, 72, -98, 7, 7);
      brush(c, r, ink, -83, -129, 83, -129, 10, 10, 7);
      brush(c, r, ink, -87, -137, 87, -137, 6, 6, 8);
      brush(c, r, ink, 0, -125, 0, -94, 16, 16);
      if (d.kind === 'gate') eaves(c, r, ink, 107, -121, 35);
      break;
    case 'lantern': case 'banner':
      brush(c, r, ink, -9, 0, -9, -98, 5, 3);
      brush(c, r, ink, -16, -89, 27, -92, 4, 3);
      if (d.kind === 'banner') {
        polygon(c, [[-4, -88], [22, -90], [24, -21], [12, -30], [-2, -22]], '#833c32');
        dab(c, 10, -67, 8, 8, paper); dab(c, 10, -67, 5, 5, ink);
      } else {
        brush(c, r, ink, 12, -91, 12, -81, 1, 1); lamp(c, r, ink, 12, -66);
      }
      break;
    case 'bridge':
      for (let j = -4; j <= 4; j++) brush(c, r, ink, j * 26, -38 + j * j, j * 26, 0, 4, 4);
      for (const y of [-28, -10, -5]) brush(c, r, ink, -111, y, 111, y, 5, 4, -14);
      break;
    case 'boat':
      polygon(c, [[-68, -19], [-32, -11], [49, -13], [67, -21], [49, -2], [-42, 0]], ink);
      wash(c, r, ink, [[-34, -10], [-23, -33], [12, -32], [27, -10]], 2);
      brush(c, r, ink, 24, -35, 63, 6, 2.5, 2);
      break;
    case 'mist': {
      const fog = c.createRadialGradient(0, -80, 0, 0, -80, 230);
      fog.addColorStop(0, '#fffaf4c4'); fog.addColorStop(1, '#fffaf400');
      c.scale(1, 0.22); dab(c, 0, -80, 230, 230, fog); break;
    }
    case 'cliff': case 'mountain':
      c.scale(5, 7); boulder(c, r, PALETTE.washDeep); break;
  }
}

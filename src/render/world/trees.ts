import { Rng } from '../../core/math';
import { brush, dab, wash, type Ctx } from '../ink';

/** Broken clusters of wet dots, also used as distant trees on ridges. */
export function foliage(c: Ctx, r: Rng, x: number, y: number, size: number, ink: string, n = 14) {
  for (let i = 0; i < n; i++) {
    const d = r.range(-1, 1), radius = r.range(0.07, 0.27) * size;
    dab(c, x + d * size, y + (d * d * 0.28 + r.range(-0.23, 0.23)) * size,
      radius, radius * r.range(0.55, 1), ink, r.range(0.42, 0.97), r.range(-1, 1));
  }
}

export function pine(c: Ctx, r: Rng, ink: string, blossom = false) {
  const lean = r.range(0.6, 1.3);
  const bark = (x: number, y: number, u: number, v: number, w: number, end: number) => {
    const bend = r.range(-0.14, 0.14) * Math.hypot(x - u, y - v);
    brush(c, r, ink, x, y, u, v, w, end, bend);
    brush(c, r, ink, x - w * 0.45, y, u, v, w * 0.28, 0, bend * 1.6, 0.63);
    dab(c, x, y, w * 0.54, w * 0.52, ink, 0.92);
    if (w > 6) brush(c, r, '#fcf4e9', x + w * 0.2, y, u, v, 1.8, 0, bend, 0.45);
  };
  function bough(x: number, y: number, length: number, rise: number, w: number, tier: number) {
    const u = x + length * 0.58, v = y - rise * r.range(0.45, 0.95);
    bark(x, y, u, v, w, w * 0.57);
    if (tier > 0) {
      bough(u, v, length * 0.58, rise * 0.34, w * 0.64, tier - 1);
      bough(u, v, length * r.range(-0.3, 0.26), rise * 0.5 + 8, w * 0.42, tier - 1);
    } else {
      const color = blossom ? r.pick(['#a95d51', '#d49683', '#eeae9b']) : ink;
      const size = r.range(12, 25);
      for (let j = -1; j <= 1; j++) {
        const tx = u + j * size * 0.71, ty = v - (j === 0 ? 10 : 4);
        brush(c, r, ink, u, v, tx, ty, 2);
        foliage(c, r, tx, ty, size * 0.76, color, 21);
      }
    }
  }
  const trunk = [[0, 0], [8, -38], [32, -68], [24, -92], [34, -113], [57, -138], [52, -156], [71, -179]];
  for (let i = 0; i < trunk.length - 1; i++) {
    const [x, y] = trunk[i], [u, v] = trunk[i + 1];
    bark(x * lean, y, u * lean, v, 19 - 2.3 * i, 16 - 2.3 * i);
    if (i === 1) bough(u * lean, v, -54, 16, 7, 1);
    if (i === 2) bough(u * lean, v, 113, r.range(9, 31), 10, 2);
    if (i === 3) bough(u * lean, v, -107, 33, 8, 2);
    if (i === 4) bough(u * lean, v, 70, 17, 6, 1);
    if (i === 5) bough(u * lean, v, -48, 14, 5, 1);
    if (i === 6) bough(u * lean, v, 26, 5, 4, 1);
  }
  for (let j = -2; j <= 2; j++) brush(c, r, ink, 3, -26, j * 15, 1, 7, 1, 6 * j);
}

export function tuft(c: Ctx, r: Rng, x: number, y: number, h: number, ink: string, reeds = false) {
  for (let i = 0; i < 13; i++) {
    const d = r.range(-0.96, 0.96), tip = x + d * h, top = y - r.range(0.48, 1.1) * h * (1 - d * d * 0.62);
    brush(c, r, ink, x + r.range(-0.15, 0.15) * h, y, tip, top, h * r.range(0.024, 0.097), 0, -d * h * 0.34, r.range(0.45, 1));
    if (reeds && i % 4 === 0) {
      brush(c, r, ink, x, y, tip, top - h * 0.28, 1.3, 0.5);
      dab(c, tip, top - h * 0.28, 1.7, h * 0.12, ink, 0.88, d * 0.56);
    }
  }
}

export function bamboo(c: Ctx, r: Rng, ink: string) {
  for (let i = -1; i <= 1; i++) {
    const dx = r.range(-5, 5), count = r.int(5, 8);
    for (let j = 0; j < count; j++) {
      const x = i * 14 + dx * j, y = -27 * j;
      brush(c, r, ink, x, y, x + dx, y - 27, 6, 5, 0, 0.8);
      brush(c, r, ink, x - 4, y, x + 5, y, 2, 2);
      if (j < 2 || r.chance(0.42)) continue;
      const u = x + r.range(-44, 44);
      brush(c, r, ink, x, y, u, y - 31, 2, 0, 3);
      for (let k = 0; k < 9; k++) {
        const t = r.next();
        brush(c, r, ink, x + t * (u - x), y - t * 31, u + r.range(-24, 24), y - t * 31 + r.range(-21, 23), 4, 0, 3, 0.8);
      }
    }
  }
}

export function boulder(c: Ctx, r: Rng, ink: string) {
  wash(c, r, ink, [[-40, 1], [-23, -21], [-4, -29], [26, -19], [38, 1]], 4, 0.87);
  for (let i = 0; i < 25; i++) {
    const x = r.range(-7, 18), h = r.range(7, 25);
    brush(c, r, x < 1 ? '#fff8ec' : ink, x, -25 + x * 0.35, x + (x < 1 ? -1 : 1) * h, -25 + x * 0.35 + h, r.range(0.6, 6), 0, -1, r.range(0.24, 0.9));
  }
  foliage(c, r, 16, -23, 10, ink);
}

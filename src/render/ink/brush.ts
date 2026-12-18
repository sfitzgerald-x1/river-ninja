import { lerp, Rng } from '../../core/math';

export type Ctx = CanvasRenderingContext2D;
export type Point = [number, number];
export type Paint = string | CanvasGradient | CanvasPattern;

export function sheet(w: number, h: number): Ctx {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return c.getContext('2d')!;
}

export function polygon(c: Ctx, points: Point[], color: Paint, opacity = 1) {
  const a = c.globalAlpha;
  c.globalAlpha *= opacity;
  c.fillStyle = color;
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  c.closePath();
  c.fill();
  c.globalAlpha = a;
}

export function dab(c: Ctx | OffscreenCanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: Paint, opacity = 1, angle = 0) {
  const a = c.globalAlpha;
  c.globalAlpha *= opacity;
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = a;
}

/** Two edges of the same curved, pressure-loaded stroke. Smaller end width = a lifted tip. */
export function brush(c: Ctx | OffscreenCanvasRenderingContext2D, r: Rng, color: Paint, x: number, y: number, u: number, v: number,
  width: number, end = 0, bend = 0, opacity = 1) {
  const dx = u - x, dy = v - y, length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length, ny = dx / length;
  const n = Math.min(100, Math.ceil(length / 4) + 2);
  const a = c.globalAlpha;
  c.globalAlpha *= opacity;
  c.fillStyle = color;
  c.beginPath();
  for (const side of [1, -1]) {
    for (let j = 0; j <= n; j++) {
      const t = side > 0 ? j / n : 1 - j / n;
      const w = lerp(width, end, t) * r.range(0.34, 0.65);
      const h = 4 * t * (1 - t) * bend + w * side;
      c.lineTo(x + dx * t + nx * h, y + dy * t + ny * h);
    }
  }
  c.closePath();
  c.fill();
  c.globalAlpha = a;
}

/** Wet-on-wet: repeated pools with independently displaced, recursively divided edges. */
export function wash(c: Ctx, r: Rng, color: Paint, boundary: Point[], bleed: number, opacity = 1) {
  for (let i = 0; i < 5; i++) {
    let p = boundary;
    for (let k = bleed; k > 0.45; k *= 0.56) {
      const next: Point[] = [];
      p.forEach(([x, y], j) => {
        const [u, v] = p[(j + 1) % p.length];
        next.push([x, y], [(x + u) / 2 + r.range(-k, k), (y + v) / 2 + r.range(-k, k)]);
      });
      p = next;
    }
    polygon(c, p, color, opacity * 0.28);
  }
}

/** Periodic pigment field. Sample the same seeded pools at different offsets for bleed and density. */
export function pigment(seed: number) {
  const r = new Rng(seed);
  const field = new Float32Array(512 * 512);
  for (let cell = 64; cell >= 1; cell /= 2) {
    const size = 512 / cell;
    const grid = Float32Array.from({ length: size * size }, () => r.range(-1, 1));
    const strength = Math.pow(cell, 0.21) * 0.22;
    for (let y = 0; y < 512; y++) {
      const a = Math.floor(y / cell) * size, b = (a + size) % grid.length;
      const t = y % cell / cell;
      for (let i = 0; i < size; i++) {
        const j = (i + 1) % size;
        const left = lerp(grid[a + i], grid[b + i], t), right = lerp(grid[a + j], grid[b + j], t);
        for (let x = 0; x < cell; x++) field[y * 512 + i * cell + x] += strength * lerp(left, right, x / cell);
      }
    }
  }
  return (x: number, y: number) => field[(x & 511) + (y & 511) * 512];
}

/** A low-alpha, seamless sheet usable over both paper and black. Generate once, never per frame. */
export function paperGrain(seed: number) {
  const c = sheet(512, 512), r = new Rng(seed), pool = pigment(seed);
  const image = c.createImageData(512, 512), p = image.data;
  for (let i = 0; i < p.length; i += 4) {
    const x = (i / 4) % 512, y = Math.floor(i / 2048);
    const grain = r.range(-5, 5) + pool(x, y) * 4 + pool(x, y * 3 + x) * 3;
    p[i] = p[i + 1] = p[i + 2] = grain > 0 ? 255 : 0;
    p[i + 3] = Math.abs(grain);
  }
  c.putImageData(image, 0, 0);
  for (let i = 0; i < 2100; i++) {
    const x = r.next() * 512, y = r.next() * 512;
    brush(c, r, r.chance(0.45) ? '#462e22' : '#ffffff', x, y, x + r.range(2, 12), y + r.range(-5, 3), 1, 0, 0.5, 0.06);
  }
  return c.canvas;
}

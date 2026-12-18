import { Rng } from '../../core/math';

export type Ctx = CanvasRenderingContext2D;
export type Point = [number, number];
type Paint = string | CanvasGradient | CanvasPattern;

// Only authored, static outlines go in this cache. Animated silhouettes use the canvas path directly.
const outlines = new Map<string, Path2D>();
export function shape(c: Ctx, svg: string, paint: Paint, edge?: string, width = 1) {
  let path = outlines.get(svg);
  if (!path) outlines.set(svg, (path = new Path2D(svg)));
  c.fillStyle = paint;
  c.fill(path);
  if (edge) {
    c.strokeStyle = edge;
    c.lineJoin = 'round';
    c.lineWidth = width;
    c.stroke(path);
  }
}

export function grad(c: Ctx, x: number, y: number, u: number, v: number, ...colors: string[]) {
  const g = c.createLinearGradient(x, y, u, v);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

export function dot(c: Ctx, x: number, y: number, r: number, color: Paint, h = r, angle = 0) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, r, h, angle, 0, Math.PI * 2);
  c.fill();
}

// Pigment granulation and broken bristle marks. Pattern scale is in actor space, not screen space.
let grain: CanvasPattern | undefined;
export function pigment(c: Ctx) {
  if (grain) return grain;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 192;
  const t = tile.getContext('2d')!;
  const rng = new Rng(807);
  for (let i = 0; i < 13500; i++) {
    t.fillStyle = rng.chance(0.53) ? '#00000033' : '#fff9ed12';
    t.fillRect(rng.next() * 192, rng.next() * 192, rng.range(0.3, 1.6), rng.range(0.5, 2));
  }
  for (let i = 0; i < 430; i++) {
    dot(
      t,
      rng.next() * 192,
      rng.next() * 192,
      rng.range(1, 10),
      rng.chance(0.5) ? '#0002' : '#fff1',
      rng.range(0.2, 0.8),
      -0.54,
    );
  }
  grain = c.createPattern(tile, 'repeat')!;
  grain.setTransform(new DOMMatrix().scale(0.21));
  return grain;
}

/** Filled, pressure-varying stroke. Quadratics blend the joins on each edge. */
export function ribbon(c: Ctx, pts: Point[], widths: number[], color: Paint, shift = 0) {
  const n = pts.length;
  c.beginPath();
  let lastX = 0,
    lastY = 0;
  for (let k = 0; k < n * 2; k++) {
    const i = k < n ? k : 2 * n - 1 - k;
    const a = pts[Math.max(i - 1, 0)],
      b = pts[Math.min(i + 1, n - 1)];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const w = ((k < n ? 1 : -1) * widths[i] + shift) / (Math.sqrt(dx * dx + dy * dy) || 1);
    const x = pts[i][0] - dy * w,
      y = pts[i][1] + dx * w;
    if (k === 0) c.moveTo(x, y);
    else if (k === n || k === 1 || k === n + 1) c.lineTo(k === n ? x : (lastX + x) / 2, k === n ? y : (lastY + y) / 2);
    else c.quadraticCurveTo(lastX, lastY, (lastX + x) / 2, (lastY + y) / 2);
    if (k === n - 1 || k === 2 * n - 1) c.lineTo(x, y);
    lastX = x;
    lastY = y;
  }
  c.fillStyle = color;
  c.fill();
}

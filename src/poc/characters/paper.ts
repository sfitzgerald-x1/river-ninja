import { Rng } from '../../core/math';
import { dot, grad, ribbon, type Ctx, type Point } from '../../render/characters/brush';

/** Bake the paper once at resize, separate from the moving cast. */
export function paper(w: number, h: number, floor: number, dpr: number) {
  const tile = document.createElement('canvas');
  tile.width = w * dpr;
  tile.height = h * dpr;
  const c = tile.getContext('2d')!,
    rng = new Rng(93);
  c.scale(dpr, dpr);
  c.fillStyle = grad(c, 0, 0, 0, h, '#ede7da', '#faf7ef', '#f2eddf');
  c.fillRect(0, 0, w, h);
  const r = Math.min(w, h) * 0.09;
  dot(c, w * 0.71, h * 0.29, r, grad(c, 0, h * 0.29 - r, 0, h * 0.29 + r, '#ef9a626e', '#f8b48821'));
  for (let i = 0; i < 3; i++) {
    const ridge: number[] = [];
    for (let x = 0; x <= w + 4; x += 4) {
      const u = x / w;
      ridge.push(
        floor -
          h *
            (0.06 +
              0.24 * (1 - Math.sin(u * Math.PI)) +
              0.04 * Math.cos(u * 23 + i * 3) +
              0.04 * Math.sin(u * 12 - i * 4)) +
          rng.range(-4, 4) +
          i * h * 0.035,
      );
    }
    c.fillStyle = grad(c, 0, floor - h * 0.26, 0, floor, '#51739822', '#7191ab12', '#8aa1b500');
    c.beginPath();
    c.moveTo(0, floor);
    ridge.forEach((y, j) => c.lineTo(j * 4, y));
    c.lineTo(w, floor);
    c.fill();
    ridge.forEach((y, j) => {
      for (let k = 0; k < 5; k++)
        dot(c, j * 4 + rng.range(-4, 4), y + rng.range(1, 30), rng.range(3, 19), '#4e719005', rng.range(2, 10), -0.45);
    });
  }
  for (let i = 0; i < (w * h) / 6; i++) {
    c.fillStyle = rng.chance(0.5) ? '#574c3d0d' : '#ffffff4a';
    c.fillRect(rng.next() * w, rng.next() * h, rng.range(0.4, 1.8), rng.range(0.4, 1.8));
  }
  for (let i = 0; i < (w * h) / 600; i++)
    dot(c, rng.next() * w, rng.next() * h, rng.range(1, 6), '#574c3d0c', 0.25, rng.next() * Math.PI);
  return tile;
}

export function shadow(c: Ctx, x: number, y: number, width: number) {
  c.save();
  c.translate(x, y);
  c.scale(width / 100, width / 100);
  const rng = new Rng(107);
  dot(c, 0, 0, 96, '#2034490c', 7);
  for (let i = 0; i < 25; i++) {
    const a = rng.range(-7, 6),
      u = rng.range(-60, -20),
      b = rng.range(25, 60);
    const pts: Point[] = [
      [2 * u, a + 3],
      [u, a],
      [0, a + 1],
      [b, a],
      [2 * b, a - 2],
    ];
    ribbon(c, pts, [0, 1, 2, 1, 0], i % 3 ? '#14233414' : '#18263126');
    dot(c, 2 * u, a, rng.range(0.5, 2), '#17233452', 0.63);
  }
  c.restore();
}

import type { Solid, Zone } from '../../core/contract';
import { Rng } from '../../core/math';
import { PALETTE } from '../../core/palette';
import { brush, dab, pigment, polygon, sheet, wash, type Ctx, type Point } from '../ink';
import { foliage, tuft } from './trees';

const paper = '#fffaf3', slate = '#2c3441';

export function stoneGrain(seed: number) {
  const c = sheet(512, 512), pool = pigment(seed), image = c.createImageData(512, 512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const n = pool(x, y) * 0.65 + pool(x * 2 + y, y) * 0.35;
    const i = (y * 512 + x) * 4;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = n > 0 ? 255 : 0;
    image.data[i + 3] = Math.abs(n) * 111;
  }
  c.putImageData(image, 0, 0);
  return c.createPattern(c.canvas, 'repeat')!;
}

/** Timber grain follows the beam, including vertical palisades. */
function beam(c: Ctx, r: Rng, w: number, h: number, ink: string, s: Solid) {
  const roof = s.material === 'roof';
  c.fillStyle = roof ? '#38404a' : s.material === 'bamboo' ? '#575c50' : '#554943';
  c.fillRect(0, 0, w, h);
  for (let y = 1; y < h; y += 1.4) {
    const x = r.range(-7, w * 0.55);
    brush(c, r, r.chance(0.4) ? paper : ink, x, y, Math.min(w + 4, x + r.range(39, w)), y + 1, r.range(0.5, 3.1), 0, r.range(-2, 2), r.range(0.2, 0.65));
  }
  for (let x = 4; x < w; x += roof ? 14 : 36) {
    brush(c, r, ink, x, 0, x - 3, h, roof ? 4 : 1, 1, 1, 0.95);
    brush(c, r, paper, x + 3, 0, x - 1, h, 1.5, 0.8, 1, 0.46);
    if (roof) dab(c, x - 1, h, 6, 4, ink);
  }
  brush(c, r, ink, 0, h - 1, w, h, 4, 4);
  if (s.oneWay) {
    for (const x of [10, w - 14]) for (let k = 0; k < 3; k++) {
      brush(c, r, k === 1 ? '#d6b68d' : ink, x + k * 3, -1, x + k * 3 + 2, h + 2, 3, 3, 0.5);
    }
  }
}

/** Load one side of a broken ridge, then skip a nearly dry brush across its lit shoulder. */
function fracture(c: Ctx, r: Rng, x: number, y: number, lean: number, ink: string) {
  const size = r.range(17, 69), sign = lean > 0 ? -1 : 1;
  const color = r.chance(0.62) ? slate : ink;
  let dx = lean;
  const count = r.int(2, 6);
  for (let k = 0; k < count; k++) {
    const step = r.range(12, 63), u = x + step * dx, v = y + step;
    const w = size * (1 - k / count) * sign;
    wash(c, r, color, [[x, y], [x - w, y + 9], [u - w * 0.54, v + 13], [u, v]], 7, r.range(0.32, 0.78));
    brush(c, r, color, x, y, u, v, r.range(1.5, 7), 0.6, -2, r.range(0.62, 1));
    for (let j = 0; j < 16; j++) {
      const a = r.range(-0.1, 0.68), b = a + r.range(0.06, 0.52);
      const offset = w * r.range(-0.16, 0.63);
      const tx = x + a * (u - x) + offset, ty = y + a * step;
      brush(c, r, offset * sign < 0 ? ink : paper, tx, ty, x + b * (u - x) + offset * 0.73, y + b * step,
        r.range(0.5, 7.2), 0, r.range(-1, 1), r.range(0.32, 0.98));
      if (r.chance(0.51)) dab(c, tx, ty, r.range(0.5, 2.5), r.range(0.5, 3), paper, 0.64);
    }
    x = u; y = v;
    dx = r.chance(0.23) ? -dx * 0.68 : lean + r.range(-0.46, 0.46);
  }
}

function crag(c: Ctx, r: Rng, w: number, h: number, ink: string, s: Solid, grain: CanvasPattern, grounded: boolean) {
  const earth = s.material === 'earth', ice = s.material === 'ice';
  const base = c.createLinearGradient(0, 0, 0, Math.min(h, 385));
  base.addColorStop(0, ice ? '#cae1eb' : '#353e47');
  base.addColorStop(0.29, earth ? '#8c9191' : '#718292');
  base.addColorStop(1, earth ? '#ede6db' : '#bfc8ce');
  const points: Point[] = s.outline?.map(p => [p.x - s.rect.x, p.y - s.rect.y]) ?? [];
  if (!points.length) {
    const rough = s.material === 'stone' ? 0.32 : 1;
    points.push([2, 0], [w - 3, 0]);
    for (let y = 5; y < h; y += r.range(5, 21)) points.push([w + rough * r.range(-5, 10), y]);
    for (let x = w - 3; x > 0; x -= r.range(7, 19)) points.push([x, h + rough * r.range(-5, 3)]);
    for (let y = h - 8; y > 0; y -= r.range(5, 21)) points.push([rough * r.range(-10, 5), y]);
  }
  wash(c, r, base, points, 5, 0.58);
  c.save();
  polygon(c, points, base); c.clip();
  const dip = r.pick([-1.04, -0.76, -0.18, 0.47, 0.77]);
  for (let y = 0; y < h; y += r.range(70, 132)) {
    for (let x = -44; x < w + 60; x += r.range(39, 122)) {
      const top = y === 0 ? -6 : y + r.range(-43, 24), length = r.range(66, 263);
      const lean = dip + r.range(-0.46, 0.46), size = r.range(18, 119);
      const mass: Point[] = [[x, top], [x + size, top + 13], [x + size * 0.79 + length * lean, top + length * 0.77], [x + length * lean, top + length]];
      wash(c, r, r.chance(0.34) ? slate : paper, mass, 16, r.range(0.26, 0.84));
      if (r.chance(y === 0 ? 0.92 : 0.55)) fracture(c, r, x, top, r.chance(0.23) ? -lean : lean, ink);
    }
  }
  if (w > 72) {
    fracture(c, r, 6, 1, r.range(0.27, 1), ink);
    fracture(c, r, w - 8, 1, r.range(-1, -0.31), ink);
  }
  if (s.material === 'stone') {
    for (let y = 0; y < h; y += 25) {
      brush(c, r, ink, 0, y, w, y, 2, 1, 1, 0.78);
      for (let x = 8 + y % 50; x < w; x += 52) brush(c, r, ink, x, y, x + 4, y + 25, 1.7, 1, 0, 0.61);
    }
  }
  c.fillStyle = grain; c.fillRect(-10, 0, w + 20, h + 5);
  if (w > 75 && h > 125) {
    const foot = grounded && !s.climbable ? Math.min(h, earth ? 249 : 320) : h;
    const fog = c.createLinearGradient(0, foot * 0.22, 0, foot);
    fog.addColorStop(0, '#fffbf500'); fog.addColorStop(1, grounded ? '#fffbf5de' : '#fffbf551');
    c.fillStyle = fog; c.fillRect(-12, 0, w + 24, h + 8);
    for (let x = -60; x < w; x += 68) {
      const y = r.range(0.49, 0.84) * foot;
      wash(c, r, paper, [[x, y], [x + 98, y + 14], [x + 180, foot + 14], [x - 52, foot]], 19, 0.34);
    }
  }
  c.restore();
  if (w > 75) for (const dir of [1, -1]) {
    const edge = dir > 0 ? 0 : w;
    for (let y = 3; y < Math.min(h, 270); y += r.range(7, 21)) {
      brush(c, r, ink, edge + r.range(-4, 4), y, edge + dir * r.range(4, 34), y + r.range(6, 38), r.range(2, 12), 0, 2, 0.8 * (1 - y / 270));
      if (r.chance(0.4)) foliage(c, r, edge, y, r.range(3, 9), slate, 7);
    }
  }
  // A wash can run under the edge, but never obscure the contact height of the next platform.
  if (h > 70) {
    const fade = c.createLinearGradient(0, h - (grounded ? 21 : 6), 0, h + 4);
    fade.addColorStop(0, '#ffffff00'); fade.addColorStop(1, '#ffffffff');
    c.save(); c.globalCompositeOperation = 'destination-out';
    c.fillStyle = fade; c.fillRect(-20, h - 21, w + 40, 39); c.restore();
  }
  for (let x = 0; x < w; x += r.range(7, 35)) {
    const d = Math.min(w - x, r.range(15, 101));
    brush(c, r, ink, x, r.range(1, 7), x + d, r.range(5, 21), r.range(5, 22), 0, 2, r.range(0.4, 0.9));
    if (r.chance(0.72)) foliage(c, r, x, 1, r.range(4, 15), ink);
    if (earth && r.chance(0.14)) tuft(c, r, x, 2, r.range(6, 21), ink);
  }
}

export function solid(c: Ctx, s: Solid, ink: string, grain: CanvasPattern, grounded: boolean) {
  const { x, y, w, h } = s.rect;
  const r = new Rng(s.id * 997);
  c.save(); c.translate(x, y);
  if (s.oneWay || ['wood', 'roof', 'bamboo'].includes(s.material)) {
    c.save();
    if (h > w) { c.rotate(Math.PI / 2); c.translate(0, -w); beam(c, r, h, w, ink, s); }
    else beam(c, r, w, h, ink, s);
    c.restore();
  } else crag(c, r, w, h, ink, s, grain, grounded);
  if (s.climbable) for (const dir of [1, -1]) {
    const edge = dir > 0 ? 0 : w;
    brush(c, r, ink, edge, 0, edge, h, 3, 1, 0, 0.75);
    for (let y = 9; y < h; y += r.range(16, 29)) {
      const reach = dir * r.range(9, 22), rise = r.range(3, 16);
      brush(c, r, ink, edge, y + 4, edge + reach, y - rise, 6, 1, -1, 0.78);
      brush(c, r, paper, edge, y, edge + reach, y - rise, 3, 0, 1);
      brush(c, r, paper, edge + dir * 2, y - 4, edge + reach * 0.65, y - rise - 2, 1.4, 0, 1, 0.8);
    }
  }
  brush(c, r, paper, 0, -1, w, -1, 3, 3, 0, 0.72);
  brush(c, r, ink, 0, 1, w, 1, 5, 5);
  c.restore();
}

export function zone(c: Ctx, z: Zone, ink: string, grain: CanvasPattern) {
  const { x, y, w, h } = z.rect, r = new Rng(z.id);
  c.save(); c.translate(x, y);
  switch (z.kind) {
    case 'water': case 'deepWater': {
      const water = c.createLinearGradient(0, 0, 0, h);
      water.addColorStop(0, '#cce1e9'); water.addColorStop(0.16, '#8aaecb');
      water.addColorStop(1, z.kind === 'water' ? '#5081a6' : '#2e455c');
      const bank: Point[] = [[-3, 1], [w / 2, 0], [w + 5, 1], [w, h + 3], [w / 2, h + 1], [-5, h]];
      wash(c, r, water, bank, Math.min(8, h / 6));
      polygon(c, bank, grain, 0.25);
      c.globalAlpha = 0.85;
      for (let i = 0; i < w * h / 600; i++) {
        const x = r.range(0, w), y = Math.pow(r.next(), 2) * h;
        brush(c, r, r.chance(0.35) ? PALETTE.washDeep : paper, x, y, Math.min(w, x + r.range(7, 154)), y + 1, r.range(0.5, 5), 0, 1, r.range(0.12, 0.62));
      }
      for (let x = -9; x < w; x += r.range(29, 67)) {
        const end = Math.min(w + 14, x + r.range(49, 109));
        brush(c, r, PALETTE.washDeep, x, 1, end, 1, 4, 0, -1);
        brush(c, r, paper, x - 4, 3, end + 4, 1, 3, 0, 1);
      }
      break;
    }
    case 'grass':
      for (let x = 4; x < w; x += r.range(6, 17)) tuft(c, r, x, h + 1, r.range(0.65, 1.12) * h, r.pick([ink, '#434d4c', '#6f7975']));
      break;
    case 'climb':
      for (const x of [w * 0.2, w * 0.8]) brush(c, r, '#635040', x, 0, x, h, 4, 3, 1);
      for (let y = 7; y < h; y += 17) brush(c, r, '#635040', 1, y, w, y, 4, 2);
      break;
    case 'fortInterior':
      c.fillStyle = '#eae2d4ea'; c.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 34) brush(c, r, ink, x, 0, x, h, x % 136 ? 2 : 16, 3, 0, 0.18);
      for (let y = 0; y < h; y += h / 6) brush(c, r, ink, 0, y, w, y, 4, 4, 0, 0.11);
      break;
    case 'shadow':
      c.fillStyle = '#28213323'; c.fillRect(0, 0, w, h); break;
  }
  c.restore();
}

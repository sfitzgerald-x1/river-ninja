import type { Backdrop } from '../../core/contract';
import type { Camera } from '../../core/camera';
import { clamp, lerp, Rng } from '../../core/math';
import { PALETTE } from '../../core/palette';
import { brush, dab, pigment, sheet, wash, type Ctx, type Point } from '../ink';
import { foliage, pine, tuft } from './trees';

// The ridges are composed like a scroll, in a 1600 × 900 aperture with extra room for parallax.
const PAD = 180, W = 1600 + 2 * PAD, H = 900;
const unit = (n: number) => clamp(n, 0, 1);

/** Piecewise Hermite profile. Entries are [position, height, optional slope]. */
type Profile = [number, number, number?][];
function sample(p: Profile, x: number) {
  let i = 1;
  while (i < p.length - 1 && x > p[i][0]) i++;
  const [x0, y0, a] = p[i - 1], [x1, y1, b] = p[i];
  const w = x1 - x0, t = unit((x - x0) / w), s = (y1 - y0) / w;
  return lerp(y0, y1, t * t * (3 - 2 * t)) + w * t * (1 - t) * ((1 - t) * (a ?? s) - t * (b ?? s));
}

function rgb(color: string) {
  const c = sheet(1, 1);
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  return c.getImageData(0, 0, 1, 1).data;
}

export function paintValley(b: Backdrop, originX: number, originY: number, reach: number) {
  const r = new Rng(b.seed), pool = pigment(b.seed + 913);
  const paper = '#fffaf4', deep = PALETTE.washDeep;
  const tint = rgb(b.wash), bright = rgb(paper);
  const far = sheet(W, 470), middle = sheet(W, 610), gorge = sheet(W, H), near = sheet(W, 720);
  for (const c of [far, middle, gorge, near]) c.translate(PAD, 0);

  /** Pigment settles under the lip, granulates in the face, then runs out into a mist bank.
   * Composite each ridge over the last in its own paper colour, not as stacked transparent blues. */
  function ridge(c: Ctx, profile: Profile, base: number, run: number, load: number, rough: number, charcoal = false) {
    const first = Math.max(-PAD, profile[0][0]), last = Math.min(W - PAD, profile.at(-1)![0]);
    const h = Math.min(base + 48, c.canvas.height), w = last - first;
    const image = c.createImageData(w, h), pixels = image.data;
    const seed = r.int(0, 511);
    const lip = (x: number) => sample(profile, x) + rough * (pool(x * 0.54 + seed, seed) + 0.24 * pool(x * 2, seed + 115));
    for (let x = first; x < last; x++) {
      const y0 = lip(x), span = Math.max(1, Math.min(run, base - y0));
      const k = unit((base - y0) / 28) * unit(Math.min(x - first, last - x) / 45);
      for (let y = Math.max(0, Math.floor(y0)); y < h; y++) {
        const i = ((y * w) + x - first) * 4, d = y - y0;
        const a = pool(x + seed, y), f = pool(2 * x, 2 * y + seed);
        const wet = pool(x + 3 * f + 5 * a, y + 5 * a + seed);
        const density = 0.23 * wet + 0.15 * a + 0.07 * f;
        const t = unit(d / span - 0.54 * density);
        const edge = unit(1 - d / 8);
        const mass = load * (Math.pow(1 - t, 1.22) * (0.98 + density) + edge * edge * 0.36);
        for (let j = 0; j < 3; j++) {
          const ink = charcoal ? [48, 56, 65][j] : tint[j];
          pixels[i + j] = lerp(bright[j], ink, mass);
        }
        pixels[i + 3] = 255 * k * unit(d + 0.7) * unit((base - y + density * 80) / 54);
      }
    }
    const tile = sheet(w, h);
    tile.putImageData(image, 0, 0);
    c.drawImage(tile.canvas, first, 0);
    if (load < 0.6) return lip;
    const ink = charcoal ? '#21212a' : '#1e3953';
    for (let x = first; x < last; x += r.range(3, 22)) {
      const y = lip(x);
      if (y > base - 14 || y < 0) continue;
      const u = Math.min(last, x + r.range(4, 39));
      brush(c, r, r.chance(0.23) ? paper : ink, x, y, u, lip(u), r.range(0.5, 3.2), 0, 0.4, r.range(0.3, 0.92));
      if (r.chance(charcoal ? 0.9 : 0.56)) foliage(c, r, x, y - 1, r.range(2, charcoal ? 16 : 10), ink, r.int(4, 12));
    }
    return lip;
  }

  // Split-bristle highlights follow the dip of the rock rather than the screen axes.
  function scar(c: Ctx, x: number, y: number, u: number, v: number, width: number) {
    const dx = u - x, dy = v - y, length = Math.hypot(dx, dy);
    for (let j = 0; j < 105; j++) {
      const off = r.range(-1, 1), start = r.range(0, 0.77), end = Math.min(r.range(0.85, 1), start + r.range(0.01, 0.34));
      const ox = -dy / length * off * width, oy = dx / length * off * width;
      const color = Math.abs(off + r.range(-0.3, 0.3)) < 0.42 || r.chance(0.23) ? paper : deep;
      brush(c, r, color, x + dx * start + ox, y + dy * start + oy, x + dx * end + 0.71 * ox,
        y + dy * end + 0.71 * oy, r.range(0.4, width * 0.39), 0, r.range(-4, 4), r.range(0.18, 0.83));
    }
  }

  ridge(far, [[-180, 320], [420, 309], [640, 232], [813, 311], [984, 219], [1189, 318], [1780, 285]], 380, 80, 0.34, 9);
  ridge(far, [[-180, 400], [513, 326], [682, 352], [815, 294], [976, 365], [1160, 289], [1780, 372]], 402, 64, 0.27, 7);
  ridge(far, [[-180, 447], [695, 391], [889, 352], [998, 397], [1200, 340], [1780, 376]], 445, 65, 0.28, 6);
  ridge(middle, [[-180, 31], [85, -45, 0], [339, 89, 0.4], [531, 213, 0.8], [690, 316, 0.44], [808, 359, 0.56], [899, 501, 2]], 487, 313, 1.03, 6);
  scar(middle, 205, 13, 402, 140, 18);
  scar(middle, 444, 144, 530, 221, 9);
  ridge(gorge, [[-180, 121], [47, 69, 0.03], [279, 198, 0.58], [565, 316, 0.19], [766, 352, 0.42], [891, 498, 2.1]], 500, 333, 1.22, 6);
  scar(gorge, 256, 188, 414, 264, 9);
  scar(gorge, 767, 358, 854, 461, 13);
  ridge(gorge, [[894, 543, -1.9], [987, 332, -2.4], [1140, 109, -1.12], [1366, -100, -0.4], [1780, -147]], 525, 564, 1.2, 8);
  scar(gorge, 1274, -2, 1043, 301, 36);
  scar(gorge, 1142, 213, 945, 469, 22);
  scar(gorge, 1076, 234, 982, 398, 11);

  // Left/right profiles of the river in perspective; lengthwise channels leave dry paper between pulls.
  const left: Profile = [[467, 878, 1], [483, 899, 0], [534, 720, 0], [566, 775, 0], [644, 343, -3.6], [920, -290, -1.5]];
  const right: Profile = [[467, 881, 1], [483, 920, 0], [524, 884, 0], [637, 1149, 0], [920, 669, -1.5]];
  const stream = sheet(W, H - 467), image = stream.createImageData(W, H - 467);
  const water = rgb(PALETTE.water), p = image.data;
  for (let y = 467; y < H; y++) {
    const l = sample(left, y), u = sample(right, y), depth = (y - 467) / 433;
    for (let x = Math.max(-PAD, Math.floor(l)); x < u; x++) {
      const i = ((y - 467) * W + x + PAD) * 4;
      const t = (x - l) / (u - l), noise = pool(x, y) + 0.62 * pool(x / 3, y * 3);
      const channel = pool(t * 184 + 12 * noise, y / 3);
      const opacity = unit((1 - depth * 0.8) * (0.72 + noise * 0.25 + channel * 0.53));
      p[i] = water[0]; p[i + 1] = water[1]; p[i + 2] = water[2];
      p[i + 3] = 255 * opacity * unit(Math.min(t, 1 - t) * 22);
    }
  }
  stream.putImageData(image, 0, 0);
  gorge.drawImage(stream.canvas, -PAD, 467);
  for (const side of [0, 1]) {
    for (let j = 0; j < 19; j++) {
      const t = Math.pow(r.next(), 2) * 0.23;
      const at = (y: number) => lerp(sample(left, y), sample(right, y), side ? 1 - t : t);
      const color = j < 7 && t < 0.07 ? deep : r.pick([paper, paper, PALETTE.water]);
      for (let y = 469; y < H; y += 3) {
        const z = (y - 460) / 460;
        if (!r.chance(0.88 - z * 0.6)) continue;
        brush(gorge, r, color, at(y), y, at(y + 3.5), y + 3.5, r.range(0.6, 2 + 7 * z), 1 + z, 0, r.range(0.44, 0.95));
      }
    }
  }
  for (let j = 0; j < 250; j++) {
    const y = r.range(504, 885), x = lerp(sample(left, y), sample(right, y), r.range(0.05, 0.95));
    brush(gorge, r, r.chance(0.83) ? paper : deep, x, y, x + r.range(4, 98), y + r.range(-1, 2), r.range(0.6, 3), 0, 1, 0.55);
  }

  // A few continuous, pressure-varying strokes, interrupted where the bristles dry out.
  for (const bank of [left, right]) {
    for (const offset of [0.005, 0.015, 0.039, 0.095]) {
      const at = (y: number) => lerp(sample(bank, y), sample(bank === left ? right : left, y), offset);
      let width = 0;
      for (let y = 478; y < 900; y += 1) {
        const x = at(y), z = (y - 467) / 433, light = offset > 0.03;
        const w = (1.3 + z * (light ? 10 : 4)) * (0.85 + pool(x / 6, y / 4));
        const next = Math.max(0, w);
        if (r.chance(0.94 - z * 0.22)) {
          brush(gorge, r, light ? paper : deep, x, y, at(y + 1.15), y + 1.15, width, next, 0, (1 - z * 0.8) * (light ? 0.76 : 0.92));
        }
        width = next;
      }
    }
  }

  const leftLip = ridge(near, [[-180, 431], [108, 366, -0.22], [156, 350, 0], [318, 507, 0.72], [488, 598, 0.24]], 577, 224, 1.04, 10, true);
  scar(near, 138, 378, -8, 487, 29);
  scar(near, 190, 385, 285, 531, 14);
  const rightLip = ridge(near, [[1040, 596, -0.28], [1191, 525, -0.94], [1333, 390, -0.59], [1516, 245, -0.7], [1780, 102]], 619, 369, 1.03, 12, true);
  scar(near, 1506, 269, 1338, 515, 44);
  scar(near, 1340, 401, 1193, 543, 30);
  scar(near, 1649, 210, 1464, 505, 17);
  for (const [x, s] of [[119, 0.65], [246, 0.24], [1478, -0.59], [1336, -0.29], [1234, 0.19]]) {
    const y = (x < 800 ? leftLip : rightLip)(x) + 3;
    foliage(near, r, x, y - 2, 19, '#25252a', 30);
    near.save(); near.translate(x, y); near.scale(s, Math.abs(s)); pine(near, r, '#25252a'); near.restore();
  }
  const sun = sheet(96, 96), sunset = sun.createLinearGradient(0, 15, 0, 88);
  sunset.addColorStop(0, b.accent); sunset.addColorStop(1, '#ffedcd');
  const disc: Point[] = Array.from({ length: 60 }, (_, i) => {
    const a = i * Math.PI / 30;
    return [48 + 38 * Math.cos(a), 48 + 38 * Math.sin(a)];
  });
  wash(sun, r, sunset, disc, 1.7);
  for (let i = 0; i < 100; i++) dab(sun, r.range(25, 70), r.range(17, 53), r.range(2, 12), r.range(1, 5), b.accent, 0.04);

  const margin = sheet(W, H);
  margin.translate(PAD, 0);
  const l = ridge(margin, [[-180, 712], [43, 786], [196, 825], [327, 930]], 946, 165, 1, 14, true);
  const u = ridge(margin, [[1213, 947], [1446, 823], [1518, 839], [1780, 661]], 946, 164, 1, 16, true);
  for (const x of [54, 79, 177, 1424, 1453, 1555]) {
    const y = (x < 800 ? l : u)(x);
    tuft(margin, r, x, y + 3, r.range(48, 96), '#232329');
    foliage(margin, r, x, y - 3, 26, '#232329', 30);
  }

  return (c: Ctx, cam: Camera) => {
    const w = cam.width, h = cam.height, sx = Math.max(w / 1600, h / 1220), sy = h / 900;
    const x = Math.tanh((cam.pos.x - originX) / reach), y = Math.tanh((cam.pos.y - originY) / 640);
    c.fillStyle = b.paper; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,252,247,0.76)'; c.fillRect(0, 0, w, h);
    const radius = 48 * sy;
    c.drawImage(sun.canvas, b.sun.x * w - radius, b.sun.y * h - radius, radius * 2, radius * 2);
    function layer(tile: Ctx, depth: number) {
      const scale = 1 + Math.abs(y) * depth * 0.1;
      c.drawImage(tile.canvas, w / 2 - (W * scale / 2 + x * 171 * depth) * sx,
        -(Math.abs(y) + y) * 45 * depth * sy, W * sx * scale, tile.canvas.height * sy * scale);
    }
    layer(far, 0.16); layer(middle, 0.31); layer(gorge, 0.43); layer(near, 0.79); layer(margin, 1);
    c.fillStyle = 'rgba(255,251,245,0.075)'; c.fillRect(0, 0, w, h);
  };
}

import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { River } from '../../core/contract';
import { Rng } from '../../core/math';
import { RIVER_AT_MOUTH } from '../../world/banditMoatWater';
import { brush, dab, wash } from '../ink/brush';
import { fanMap } from './confluence';
import { fanBrush } from './foliage';
import { inkField } from './pigment';

// Each baseline below is the painter as it was before the boot savings: the pixels must not know the difference.
afterEach(() => vi.unstubAllGlobals());

const same = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  expect(a.length).toBe(b.length);
  let wrong = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) wrong++;
  expect(wrong).toBe(0);
};

/** The old RGBA bake: Math.hypot and Math.exp for every sample at every texel. */
function oldFan(river: River) {
  const F = { x0: 2, x1: 42, z0: -188, z1: -148 }, n = 160, data = new Uint8Array(n * n * 4), way: number[][] = [];
  for (let k = 1; k < river.points.length; k++) {
    const a = river.points[k - 1], b = river.points[k], dx = b.x - a.x, dz = b.y - a.y, len = Math.hypot(dx, dz), steps = Math.ceil(len);
    for (let i = 0; i < steps; i++) {
      const t = (i + .5) / steps, x = a.x + t * dx, z = a.y + t * dz;
      if (x < F.x0 - 25 || x > F.x1 + 25 || z < F.z0 - 25 || z > F.z1 + 25) continue;
      way.push([x, z, dx / steps, dz / steps, .5 * T.MathUtils.lerp(river.widths[k - 1], river.widths[k], t)]);
    }
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = F.x0 + (i + .5) / n * (F.x1 - F.x0), z = F.z0 + (j + .5) / n * (F.z1 - F.z0);
    let into = -99, vx = 0, vz = 0;
    for (const [px, pz, dx, dz, half] of way) {
      const d = Math.hypot(x - px, z - pz), near = Math.exp(-d * d / 40);
      into = Math.max(into, half - d); vx += near * dx; vz += near * dz;
    }
    const bend = vx || vz ? Math.atan2(vz, vx) * Math.sign(river.flow || 1) : 0;
    const angle = T.MathUtils.lerp(-.14, bend, T.MathUtils.smoothstep(into, -9, 2.5));
    data.set([255 * T.MathUtils.smoothstep(into, -12, -.4), 255 * T.MathUtils.clamp(angle / Math.PI + 1, 0, 1), 0, 255], 4 * (j * n + i));
  }
  return data;
}

it.each([1.4, -1.4])('bakes the same R and G for the moat fan in half the bytes (flow %s)', flow => {
  const rows = [[11, -146, 3.4, 5], ...RIVER_AT_MOUTH, [31.5, -190, 3.3, 5], [28, -212, 3.3, 5]];
  const river: River = { points: rows.map(([x, z]) => ({ x, y: z })), surfaceY: rows.map(r => r[2]), widths: rows.map(r => r[3]), flow };
  const map = fanMap(river).fanMap.value, data = map.image.data!, old = oldFan(river);
  expect(map.format).toBe(T.RGFormat);
  expect(data.byteLength * 2).toBe(old.byteLength);
  same(data, old.filter((_, i) => i % 4 < 2));
  expect(new Set(data).size).toBeGreaterThan(100); // (a real gradient, not an empty map)
  map.dispose();
});

it('prints the same autumn rosette from a finished plain dab, leaving that dab alone', () => {
  const plain = fanBrush(), before = plain.image.data!.slice();
  const alone = fanBrush(false, true), reused = fanBrush(false, true, plain.image.data as Uint8Array);
  same(reused.image.data!, alone.image.data!);
  same(plain.image.data!, before);
  for (const t of [plain, alone, reused]) t.dispose();
});

/** Records every fill in sheet pixels, with its colour, alpha and bounds. */
function recorder() {
  const fills: { ink: string; inside: boolean }[] = [], stack: { x: number; y: number; a: number; f: unknown }[] = [];
  let x = 0, y = 0, path: number[] = [], box = [Infinity, Infinity, -Infinity, -Infinity], shape = '';
  const reach = (l: number, t: number, r: number, b: number) => {
    box = [Math.min(box[0], l), Math.min(box[1], t), Math.max(box[2], r), Math.max(box[3], b)];
  };
  const c = {
    canvas: {}, fillStyle: '' as unknown, globalAlpha: 1,
    save() { stack.push({ x, y, a: c.globalAlpha, f: c.fillStyle }); },
    restore() { const s = stack.pop()!; x = s.x; y = s.y; c.globalAlpha = s.a; c.fillStyle = s.f; },
    translate(u: number, v: number) { x += u; y += v; },
    beginPath() { path = []; shape = ''; box = [Infinity, Infinity, -Infinity, -Infinity]; },
    closePath() {},
    lineTo(u: number, v: number) { path.push(x + u, y + v); reach(x + u, y + v, x + u, y + v); },
    ellipse(u: number, v: number, rx: number, ry: number, angle: number) {
      const r = Math.max(rx, ry); shape = `ellipse ${rx} ${ry} ${angle}`;
      path.push(x + u, y + v); reach(x + u - r, y + v - r, x + u + r, y + v + r);
    },
    fill() {
      // One spare pixel for antialiasing.
      const inside = box[2] > -1 && box[0] < 513 && box[3] > -1 && box[1] < 513;
      fills.push({ inside, ink: `${c.fillStyle} ${c.globalAlpha} ${shape} ${path.join()}` });
    },
    fillRect(...at: number[]) { fills.push({ inside: true, ink: `rect ${c.fillStyle} ${at.join()}` }); },
    getImageData: () => ({ data: new Uint8ClampedArray(512 * 512 * 4) }),
    putImageData() {},
  };
  return { c: c as unknown as CanvasRenderingContext2D, fills };
}

/** The old strokes: all four wrapped copies of every pool and scuff. */
function oldField(c: CanvasRenderingContext2D, seed: number) {
  const r = new Rng(seed);
  c.fillStyle = '#808080'; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 98; i++) {
    const x = r.range(0, 512), y = r.range(0, 512), size = r.range(16, 128);
    const lean = r.range(-0.85, -0.09) * size, w = r.range(5, 33);
    const seed = r.int(1, 999999);
    for (const dx of [0, x < 220 ? 512 : -512]) for (const dy of [0, y < 220 ? 512 : -512]) {
      const q = new Rng(seed);
      c.save(); c.translate(x + dx, y + dy);
      wash(c, q, q.chance(.5) ? '#000' : '#fff', [[0, 0], [w, 4], [lean + w * .4, size], [lean, size]], 5, .28);
      for (let j = 0; j < 9; j++) {
        const d = q.range(-w * .25, w * .43), t = q.range(0, .45), end = t + q.range(.04, .49);
        brush(c, q, d < 0 ? '#000' : '#fff', lean * t + d, size * t, lean * end + d, size * end,
          q.range(.45, 4.5), 0, q.range(-1, 1), q.range(.25, .89));
      }
      c.restore();
    }
  }
  c.fillStyle = '#000'; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 112; i++) {
    const x = r.range(0, 512), z = r.range(0, 512), seed = r.int(1, 999999);
    for (const dx of [0, -512]) for (const dz of [0, z < 256 ? 512 : -512]) {
      const q = new Rng(seed), length = q.range(8, 93), lift = q.range(-.38, .27);
      for (let j = 0; j < 7; j++) {
        const from = q.range(0, length * .5), to = q.range(.54, 1) * length, y = z + dz + q.range(-5, 5);
        brush(c, q, '#fff', x + dx + from, y + from * lift, x + dx + to, y + to * lift,
          q.range(.45, 3.7), 0, q.range(-1.2, 1.2), q.range(.25, 1));
      }
      for (let j = 0; j < 9; j++) dab(c, x + dx + q.range(4, 30), z + dz + q.range(-11, 11),
        q.range(.5, 3.8), q.range(.4, 2.1), '#fff', q.range(.5, 1), lift);
    }
  }
}

it.each([1, 7, 42])('skips only the ink-field strokes that miss the sheet (seed %s)', seed => {
  const now = recorder(), old = recorder();
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => now.c }) });
  const tex = inkField(seed);
  oldField(old.c, seed);
  const seen = (fills: typeof now.fills) => fills.filter(f => f.inside).map(f => f.ink);
  const a = seen(now.fills), b = seen(old.fills);
  // Every stroke that can touch a pixel, in the same order and to the last digit.
  expect(a.length).toBe(b.length);
  expect(a.findIndex((ink, i) => ink !== b[i])).toBe(-1);
  expect(now.fills.length).toBeLessThan(old.fills.length * .4);
  tex.dispose();
});

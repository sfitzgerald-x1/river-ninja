import { describe, expect, it } from 'vitest';
import * as T from 'three';
import type { GameEvents } from '../../core/contract';
import { CutMarks } from './cutMarks';

// #462 `pad`: a body-overlap wedge is drawn as its Minkowski sum with a disc of radius `pad` (every XZ point within `pad`
// of the published wedge: round the apex, the sides and the outer arc).
const PAD = Math.SQRT2 * 0.35; // ≈ 0.495 m, the settled value
const R = 2.6, HALF = Math.PI / 3;
const mark = (pad?: number) => ({ ownerId: 2, kind: 'cutWedge', a: { x: 0, y: 0, z: 0 }, radius: R, yaw: 0, halfAngleDeg: 60,
  duration: 0.8, dangerStart: 0.6, startTime: 0, tellId: 1, litEvent: true, ...(pad === undefined ? {} : { pad }) }) as unknown as GameEvents['groundTell'];
const record = () => {
  const stamps: { inv: T.Matrix4; x: number; z: number; alpha: number }[] = [];
  const batch = { add(m: T.Matrix4, _c: T.Color, alpha: number) { stamps.push({ inv: m.clone().invert(), x: m.elements[12], z: m.elements[14], alpha }); } };
  return { stamps, batch: batch as never };
};
/** Distance (m) from (x, z) to the published wedge (apex at the origin, facing +Z, ± HALF, out to R). */
const toWedge = (x: number, z: number) => {
  const d = Math.hypot(x, z), ang = Math.atan2(x, z);
  if (d <= R && Math.abs(ang) <= HALF) return 0;
  let best = Infinity;
  for (const s of [-1, 1]) {
    const ux = Math.sin(s * HALF), uz = Math.cos(s * HALF), t = Math.max(0, Math.min(R, x * ux + z * uz));
    best = Math.min(best, Math.hypot(x - ux * t, z - uz * t));
  }
  if (Math.abs(ang) <= HALF) best = Math.min(best, Math.abs(d - R));
  return best;
};
/** Painted: inside the solid middle (80 %) of some stamp laid with real weight. */
const painted = (stamps: ReturnType<typeof record>['stamps'], x: number, z: number) =>
  stamps.some(s => { if (s.alpha < 0.3) return false; const l = new T.Vector3(x, 0.02, z).applyMatrix4(s.inv); return Math.abs(l.x) <= 0.4 && Math.abs(l.y) <= 0.4; });
/** Points 0.85 × pad outside the wedge all round it: behind the apex, beside both sides, past the arc, off the corners. */
const ring = () => {
  const out: [string, number, number][] = [], k = 0.85 * PAD;
  out.push(['behind the apex', 0, -k]);
  for (const s of [-1, 1]) {
    const ux = Math.sin(s * HALF), uz = Math.cos(s * HALF), nx = s * uz, nz = -s * ux;
    for (const d of [0.3, 1.0, 1.8, 2.4]) out.push([`beside side ${s} at ${d} m`, ux * d + nx * k, uz * d + nz * k]);
    const bx = nx + ux, bz = nz + uz, bl = Math.hypot(bx, bz);
    out.push([`off corner ${s}`, ux * R + (bx / bl) * k, uz * R + (bz / bl) * k]);
  }
  for (const deg of [-50, -25, 0, 25, 50]) { const a = deg * Math.PI / 180; out.push([`past the arc at ${deg}°`, Math.sin(a) * (R + k), Math.cos(a) * (R + k)]); }
  out.push(['wide beside the apex (80°, 0.4 m)', Math.sin(80 * Math.PI / 180) * 0.4, Math.cos(80 * Math.PI / 180) * 0.4]);
  return out;
};

describe('the Ronin\'s mark drawn grown by its pad (#462)', () => {
  for (const state of ['warning', 'lit'] as const) {
    it(`${state}: paints every point within pad of the wedge (apex, sides, arc, corners), nothing centred past it`, () => {
      const marks = new CutMarks(), { stamps, batch } = record();
      marks.start(mark(PAD), 0);
      if (state === 'lit') marks.light(2, 1, 0.6);
      marks.draw(0.6, batch);
      for (const [where, x, z] of ring()) expect(painted(stamps, x, z), where).toBe(true);
      expect(painted(stamps, 0, R + 0.12), 'the reviewer\'s 2.72 m').toBe(true);
      for (const s of stamps) if (s.alpha >= 0.3) expect(toWedge(s.x, s.z)).toBeLessThanOrEqual(PAD + 0.05);
    });
  }
  it('without a pad, the published wedge as before: nothing painted round the outside of its arc', () => {
    const marks = new CutMarks(), { stamps, batch } = record();
    marks.start(mark(), 0); marks.draw(0.6, batch);
    expect(painted(stamps, 0, R + 0.85 * PAD)).toBe(false);
    for (const s of stamps) expect(toWedge(s.x, s.z)).toBeLessThanOrEqual(0.15);
  });
});

describe('the wisp\'s charge wedge drawn grown by its pad (#462)', () => {
  const WR = 1.5, WH = 20 * Math.PI / 180;
  const strike = (pad?: number) => ({ ownerId: 41, kind: 'wispStrike', a: { x: 0, y: 0, z: -6 }, b: { x: 0, y: 0, z: 0 }, halfWidth: 0.35, radius: WR,
    halfAngleDeg: 20, duration: 1.2, dangerStart: 1.0, startTime: 0, tellId: 3, litEvent: true, ...(pad === undefined ? {} : { pad }) }) as unknown as GameEvents['groundTell'];
  const toW = (x: number, z: number) => {
    const d = Math.hypot(x, z), ang = Math.atan2(x, z);
    if (d <= WR && Math.abs(ang) <= WH) return 0;
    let best = Infinity;
    for (const s of [-1, 1]) {
      const ux = Math.sin(s * WH), uz = Math.cos(s * WH), t = Math.max(0, Math.min(WR, x * ux + z * uz));
      best = Math.min(best, Math.hypot(x - ux * t, z - uz * t));
    }
    if (Math.abs(ang) <= WH) best = Math.min(best, Math.abs(d - WR));
    return best;
  };
  const around = () => {
    const out: [string, number, number][] = [], k = 0.85 * PAD;
    out.push(['behind the apex', 0, -k]);
    for (const s of [-1, 1]) {
      const ux = Math.sin(s * WH), uz = Math.cos(s * WH), nx = s * uz, nz = -s * ux;
      for (const d of [0.2, 0.7, 1.3]) out.push([`beside side ${s} at ${d} m`, ux * d + nx * k, uz * d + nz * k]);
      const bx = nx + ux, bz = nz + uz, bl = Math.hypot(bx, bz);
      out.push([`off corner ${s}`, ux * WR + (bx / bl) * k, uz * WR + (bz / bl) * k]);
    }
    for (const deg of [-15, 0, 15]) { const a = deg * Math.PI / 180; out.push([`past the arc at ${deg}°`, Math.sin(a) * (WR + k), Math.cos(a) * (WR + k)]); }
    // the reviewer's hit: 38.6° off its heading near the apex (a body overlapping the 20° wedge)
    const a = 38.6 * Math.PI / 180; out.push(['38.6° near the apex (0.5 m)', Math.sin(a) * 0.5, Math.cos(a) * 0.5]);
    return out;
  };
  for (const state of ['warning', 'lit'] as const) {
    it(`${state}: paints every point within pad of the wedge (apex, sides, arc, corners), nothing weighty centred past it; the lane unpadded`, async () => {
      const { WispTells } = await import('./wispTells');
      const tells = new WispTells(), { stamps, batch } = record();
      tells.start(strike(PAD), 0);
      if (state === 'lit') tells.light(41, 3, 1.0);
      tells.draw(state === 'lit' ? 1.0 : 0.6, batch);
      for (const [where, x, z] of around()) expect(painted(stamps, x, z), where).toBe(true);
      for (const s of stamps) if (s.alpha >= 0.3) expect(toW(s.x, s.z)).toBeLessThanOrEqual(PAD + 0.05);
    });
  }
});

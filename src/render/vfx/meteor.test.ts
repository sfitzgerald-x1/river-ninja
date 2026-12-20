import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { METEOR_SLACK, MeteorTell } from './meteor';
import { Stamp, type Batch } from './ink';

function recorder() {
  const stamps: { m: T.Matrix4; color: T.Color; alpha: number; tile: number }[] = [];
  const batch = { add: (m: T.Matrix4, color: T.Color, alpha: number, tile: number) => { stamps.push({ m: m.clone(), color: color.clone(), alpha, tile }); return 0; } };
  return { stamps, batch: batch as unknown as Batch };
}
const camera = new T.PerspectiveCamera();
// A 5 × 3 m top at 4.7 m.
const box = { min: { x: 10, y: 4.7, z: -2 }, max: { x: 15, y: 4.7, z: 1 } };
const meteor = { ownerId: 7, kind: 'meteor' as const, a: { x: 12.5, y: 4.7, z: -0.5 }, box, from: { x: 0, y: 9, z: 0 }, duration: 1, startTime: 3 };
const isFlat = (m: T.Matrix4) => Math.abs(new T.Vector3().setFromMatrixColumn(m, 2).normalize().y) > 0.9;
const corners = (m: T.Matrix4) => [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([u, v]) => new T.Vector3(u, v, 0).applyMatrix4(m));
/** Distance (XZ) from the footprint (0 inside it). */
const outside = (x: number, z: number) => Math.hypot(Math.max(box.min.x - x, 0, x - box.max.x), Math.max(box.min.z - z, 0, z - box.max.z));
const soot = new T.Color('#240f17'), gold = new T.Color('#ffbd42');
const same = (a: T.Color, b: T.Color) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.02;
const mark = (k: number) => {
  const tell = new MeteorTell(), { stamps, batch } = recorder();
  expect(tell.begin(meteor, 0)).toBe(true);
  tell.drawMark(3 + k, k, camera, batch);
  return stamps;
};

describe('the meteor mark', () => {
  it('covers the top\'s footprint for its warning: the edge inked all round, nothing on the top past the slack', () => {
    for (const k of [0.2, 0.6, 0.95]) {
      const stamps = mark(k);
      for (const s of stamps) if (isFlat(s.m)) for (const c of corners(s.m)) expect(outside(c.x, c.z)).toBeLessThanOrEqual(METEOR_SLACK + 1e-6);
      const bases = stamps.filter(s => s.tile === Stamp.Stroke && same(s.color, soot)).map(s => s.m.clone().invert());
      const inked = (x: number, z: number) => bases.some(inv => {
        const l = new T.Vector3(x, 4.75, z).applyMatrix4(inv);
        return Math.abs(l.x) <= 0.5 && Math.abs(l.y) <= 0.5 * 0.89;
      });
      for (let i = 0; i <= 20; i++) {
        const x = 10 + 5 * i / 20, z = -2 + 3 * i / 20;
        expect(inked(x, -2) && inked(x, 1), `x ${x}`).toBe(true);
        expect(inked(10, z) && inked(15, z), `z ${z}`).toBe(true);
      }
    }
  });
  it('builds toward impact: ink seeps in, embers gather, the gold accent and a heart glow brighten at the end', () => {
    const seep = (stamps: ReturnType<typeof mark>) => Math.max(...stamps.filter(s => s.tile === Stamp.Stroke && !same(s.color, soot) && !same(s.color, gold))
      .map(s => new T.Vector3().setFromMatrixColumn(s.m, 1).length()));
    const embers = (stamps: ReturnType<typeof mark>) => stamps.filter(s => s.tile === Stamp.Bead).length;
    const accent = (stamps: ReturnType<typeof mark>) => Math.max(...stamps.filter(s => same(s.color, gold) && s.tile === Stamp.Stroke)
      .map(s => new T.Vector3().setFromMatrixColumn(s.m, 1).length()));
    const glow = (stamps: ReturnType<typeof mark>) => stamps.filter(s => s.tile === Stamp.Mist).length;
    const a = mark(0.2), b = mark(0.6), c = mark(0.95);
    expect(seep(b)).toBeGreaterThan(seep(a) + 0.3);
    expect(embers(c)).toBeGreaterThan(embers(a));
    expect(accent(c)).toBeGreaterThan(accent(b));
    expect(glow(a) + glow(b)).toBe(0); expect(glow(c)).toBe(1);
  });
  it('is a meteor tell only, and needs its footprint', () => {
    const tell = new MeteorTell();
    expect(tell.begin({ ...meteor, kind: 'fireRing' }, 0)).toBe(false);
    expect(tell.begin({ ...meteor, box: undefined }, 0)).toBe(false);
    expect(tell.begin(meteor, 0)).toBe(true); expect(tell.progress(3.5)).toBeCloseTo(0.5);
  });
});

describe('the meteor impact', () => {
  it('flashes gold at once and is gone in a third of a second; its splash stays on the top; flame bursts off it', () => {
    const at = (age: number) => {
      const tell = new MeteorTell(), { stamps, batch } = recorder();
      tell.begin(meteor, 0); tell.drawImpact(age, camera, batch);
      return stamps;
    };
    expect(at(0.02).filter(s => s.tile === Stamp.Star)).toHaveLength(1);
    expect(at(0.4).filter(s => s.tile === Stamp.Star)).toHaveLength(0);
    for (const s of at(0.1)) if (isFlat(s.m)) for (const c of corners(s.m)) expect(outside(c.x, c.z)).toBeLessThanOrEqual(1e-6);
    expect(at(0.1).filter(s => s.tile === Stamp.Rise).length).toBeGreaterThanOrEqual(9);
  });
});

describe('the struck top burning', () => {
  const burn = (age: number, burnFor = 3) => {
    const tell = new MeteorTell(), { stamps, batch } = recorder();
    tell.begin({ ...meteor, burnFor }, 0); tell.drawBurn(age, 4 + age, camera, batch);
    return stamps;
  };
  it('burns over exactly its box: nothing on the top more than 0.1 m past its rim, its whole rectangle washed (corners too)', () => {
    const stamps = burn(1);
    for (const s of stamps) if (isFlat(s.m)) for (const c of corners(s.m)) expect(outside(c.x, c.z)).toBeLessThanOrEqual(0.1 + 1e-6);
    const wash = stamps.filter(s => s.tile === Stamp.Stroke && !same(s.color, soot)).map(s => s.m.clone().invert());
    for (const [x, z] of [[10.2, -1.8], [14.8, -1.8], [10.2, 0.8], [14.8, 0.8], [12.5, -0.5]]) {
      expect(wash.some(inv => { const l = new T.Vector3(x, 4.74, z).applyMatrix4(inv); return Math.abs(l.x) <= 0.5 && Math.abs(l.y) <= 0.5; }), `${x},${z}`).toBe(true);
    }
    // Tongues spread over it (inside its footprint), not a disc of them round its middle.
    const tongues = stamps.filter(s => s.tile === Stamp.Rise).map(s => new T.Vector3().setFromMatrixPosition(s.m));
    expect(tongues.length).toBeGreaterThanOrEqual(12);
    for (const p of tongues) expect(outside(p.x, p.z)).toBe(0);
    expect(Math.max(...tongues.map(p => p.x)) - Math.min(...tongues.map(p => p.x))).toBeGreaterThan(3);
  });
  it('lasts burnFor seconds, fading in and out; none without burnFor', () => {
    const alpha = (s: ReturnType<typeof burn>) => Math.max(0, ...s.filter(x => x.tile === Stamp.Rise).map(x => x.alpha));
    expect(alpha(burn(0.05))).toBeLessThan(alpha(burn(1)));
    expect(alpha(burn(2.8))).toBeLessThan(alpha(burn(1)));
    expect(burn(3.01)).toHaveLength(0);
    expect(burn(1, 0)).toHaveLength(0);
    const tell = new MeteorTell(); tell.begin({ ...meteor, burnFor: 3 }, 0);
    expect(tell.after).toBe(3);
  });
});

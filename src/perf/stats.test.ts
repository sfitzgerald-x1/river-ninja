import { describe, expect, it } from 'vitest';
import { Rail, lookAround } from './route';
import { percentile, summarize } from './stats';

describe('frame stats', () => {
  it('percentiles by nearest rank, hitch counts, fps', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100 ms
    const s = summarize(v);
    expect(s.p50).toBe(50);
    expect(s.p95).toBe(95);
    expect(s.p99).toBe(99);
    expect(s.max).toBe(100);
    expect(s.mean).toBeCloseTo(50.5);
    expect(s.over33).toBe(67);
    expect(s.over50).toBe(50);
    expect(s.fps).toBeCloseTo(100000 / 5050);
    expect(percentile([], 0.5)).toBe(0);
    expect(summarize([]).frames).toBe(0);
  });
  it('a steady 60 Hz run has no hitches', () => {
    const s = summarize(new Float32Array(600).fill(16.67));
    expect(s.over33).toBe(0);
    expect(s.p99).toBeCloseTo(16.67, 2);
  });
});

describe('route rail', () => {
  const rail = new Rail([
    { x: 0, z: 0 },
    { x: 0, z: 0 }, // a repeated join is dropped
    { x: 0, z: 10, note: 'bend' },
    { x: 10, z: 10 },
  ]);
  it('is arc-length parametrised and clamped', () => {
    expect(rail.length).toBeCloseTo(20);
    expect(rail.point(5)).toMatchObject({ x: 0, z: 5, seg: 0 });
    expect(rail.point(15)).toMatchObject({ x: 5, z: 10, seg: 1 });
    expect(rail.point(99)).toMatchObject({ x: 10, z: 10 });
    expect(rail.point(-3)).toMatchObject({ x: 0, z: 0 });
  });
  it('heads along the route (yaw 0 = +Z, π/2 = +X)', () => {
    expect(rail.sample(1, 1).yaw).toBeCloseTo(0);
    expect(rail.sample(16, 1).yaw).toBeCloseTo(Math.PI / 2);
    expect(rail.sample(20).yaw).toBeCloseTo(Math.PI / 2); // at the end: the last leg's heading
  });
  it('look-around stays within a scan cone', () => {
    for (let t = 0; t < 30; t += 0.1) {
      const l = lookAround(t);
      expect(Math.abs(l.yaw)).toBeLessThanOrEqual(0.95 + 1e-9);
      expect(l.pitch).toBeLessThan(0);
    }
  });
});

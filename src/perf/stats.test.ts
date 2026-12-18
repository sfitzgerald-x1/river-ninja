import { describe, expect, it } from 'vitest';
import { Rail, lookAround, railSections, resolveSection, sectionAt, stepAlong } from './route';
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

describe('route sections (the ascent route labels each path at its END)', () => {
  // path A noted at both ends (0 and 10), path B ends at 25, path C at 40, then an unnoted tail to 45
  const rail = new Rail([
    { x: 0, z: 0, note: 'A' },
    { x: 0, z: 10, note: 'A' },
    { x: 0, z: 25, note: 'B' },
    { x: 0, z: 40, note: 'the shrine alley' },
    { x: 0, z: 45 },
  ]);
  const secs = railSections(rail);
  it('a section runs from the previous note to its own and is named by the note that ends it', () => {
    expect(secs).toEqual([
      { name: 'A', from: 0, to: 10 },
      { name: 'B', from: 10, to: 25 },
      { name: 'the shrine alley', from: 25, to: 40 },
      { name: '(route end)', from: 40, to: 45 },
    ]);
    expect(sectionAt(secs, 0).name).toBe('A');
    expect(sectionAt(secs, 10).name).toBe('A');
    expect(sectionAt(secs, 10.1).name).toBe('B');
    expect(sectionAt(secs, 44).name).toBe('(route end)');
  });
  it('until resolves to the ENTRY of the section (not its exit), ahead of the start, or says why not', () => {
    expect(resolveSection(secs, 'shrine ALLEY')).toEqual({ section: { name: 'the shrine alley', from: 25, to: 40 } });
    expect(resolveSection(secs, 'nowhere')).toHaveProperty('error');
    expect(resolveSection(secs, 'B', 12)).toHaveProperty('error'); // B's entry (10 m) is behind a start at 12 m
  });
});

describe('scripted step to an until-section entry', () => {
  it('a step that jumps across the entry stops ON it (the pose applied is the entry), not past it or before it', () => {
    expect(stepAlong(20, 2, 45, 25)).toEqual({ s: 22, arriving: false });
    expect(stepAlong(24, 3, 45, 25)).toEqual({ s: 25, arriving: true }); // crosses: clamped to the entry
    expect(stepAlong(20, 50, 45, 25)).toEqual({ s: 25, arriving: true }); // a huge step too
    expect(stepAlong(23, 2, 45, 25)).toEqual({ s: 25, arriving: true }); // lands exactly on it
    expect(stepAlong(40, 10, 45)).toEqual({ s: 45, arriving: false }); // no target: clamped to the rail
  });
  it('the until resolution needs ground to cover (an entry at the start is not "ahead")', () => {
    const rail = new Rail([{ x: 0, z: 0, note: 'A' }, { x: 0, z: 10, note: 'A' }, { x: 0, z: 20, note: 'B' }]);
    expect(resolveSection(railSections(rail), 'B', 10)).toHaveProperty('error');
    expect(resolveSection(railSections(rail), 'B', 9)).toHaveProperty('section');
  });
});

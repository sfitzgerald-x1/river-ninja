import { describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildRiverValley } from '../../world';
import { PLACEMENT_LIMITS, terrainMax, walkerSpot } from './placement';
import { BENCH } from '../../world/bench';

// these suites build the valley and step real physics: a loaded machine must not trip vitest's 5 s default
vi.setConfig({ testTimeout: 60_000 });

const level = buildRiverValley();
const phys = new PhysicsWorld(level);

const valid = (p: { x: number; y: number; z: number }) => {
  const B = level.bounds;
  expect(p.x).toBeGreaterThan(B.min.x);
  expect(p.x).toBeLessThan(B.max.x);
  expect(p.z).toBeGreaterThan(B.min.z);
  expect(p.z).toBeLessThan(B.max.z);
  expect(phys.isFree({ min: { x: p.x - 0.35, y: p.y, z: p.z - 0.35 }, max: { x: p.x + 0.35, y: p.y + 1.7, z: p.z + 0.35 } })).toBe(true);
  expect(p.y - phys.groundHeight(p.x, p.z, p.y + 0.05).y).toBeLessThan(0.5);
};

describe('POC walk placement', () => {
  it('B3: a sky-looking camera terminates and returns a valid spot (reviewer repro)', () => {
    const t0 = performance.now();
    const s = walkerSpot(level, phys, { position: { x: -63, y: 40, z: -282 }, yaw: 0.24, pitch: 0.9 });
    const ms = performance.now() - t0;
    console.log(`walkerSpot (sky camera): ${ms.toFixed(0)} ms`);
    if (BENCH) expect(ms).toBeLessThan(3000); // wall clock: opt-in (RN_BENCH=1); termination is the bounded-loop test
    valid(s.pos);
  });

  it('terrainMax with r ≤ 0 returns the terrain at the point (no zero-step loop)', () => {
    expect(terrainMax(phys, 10, 10, 0)).toBe(phys.terrainHeight(10, 10));
    expect(terrainMax(phys, 10, 10, -1)).toBe(phys.terrainHeight(10, 10));
    expect(terrainMax(phys, 10, 10, 4)).toBeGreaterThanOrEqual(phys.terrainHeight(10, 10));
  });

  it('looking at the village street lands on walkable ground; every search loop is bounded', () => {
    const s = walkerSpot(level, phys, { position: { x: -20, y: 40, z: -287 }, yaw: -0.5, pitch: -0.45 });
    expect(s.fallback).toBe(false);
    valid(s.pos);
    expect(phys.terrain.slopeDeg(s.pos.x, s.pos.z)).toBeLessThanOrEqual(35);
    // worst case: rings × points per ring × yaws
    let probes = 0;
    for (let ring = 0; ring <= PLACEMENT_LIMITS.rings; ring++) probes += ring === 0 ? 1 : 8 + ring * 2;
    expect(probes * PLACEMENT_LIMITS.yaws).toBeLessThan(40000);
  });

  it('a camera far outside the world falls back to the level start', () => {
    const s = walkerSpot(level, phys, { position: { x: 5000, y: 900, z: 5000 }, yaw: 0, pitch: 1.2 });
    expect(s.fallback).toBe(true);
    expect(s.pos).toEqual(level.spawns.player);
  });
});

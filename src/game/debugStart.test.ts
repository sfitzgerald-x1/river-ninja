import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../core/physics';
import { buildRiverValley } from '../world';
import { applyDebugStart, debugSections, resolveDebugStart } from './debugStart';

describe('debug starts', () => {
  it('lists start, both sides of every fort and every checkpoint, all on the ground', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    const secs = debugSections(level, phys);
    expect(secs[0].id).toBe('start');
    for (let i = 1; i <= level.forts.length; i++) {
      expect(secs.some((s) => s.id === `boss${i}`)).toBe(true);
      expect(secs.some((s) => s.id === `arena${i}`)).toBe(true);
    }
    for (const c of level.checkpoints) expect(secs.some((s) => s.id === `cp${c.id}`)).toBe(true);
    for (const s of secs) {
      expect(Number.isFinite(s.pos.x + s.pos.y + s.pos.z + s.yaw)).toBe(true);
      if (s.id === 'start') continue;
      const g = phys.groundHeight(s.pos.x, s.pos.z, s.pos.y + 0.5);
      expect(Math.abs(g.y - s.pos.y)).toBeLessThan(0.2);
    }
  });

  it('?at=arenaN moves the spawn, skips earlier bosses and opens their seals', () => {
    const level = buildRiverValley();
    if (level.forts.length < 2) return;
    const phys = new PhysicsWorld(level);
    const first = level.forts[0];
    const before = level.spawns.enemies.length;
    const sec = resolveDebugStart(new URLSearchParams('at=arena2'), level, phys);
    expect(sec?.fortsBefore).toBe(1);
    applyDebugStart(level, sec!);
    expect(level.spawns.player).toEqual(sec!.pos);
    expect(level.spawns.enemies.some((e) => e.id === first.bossSpawnId)).toBe(false);
    expect(level.spawns.enemies.length).toBe(before - 1);
    expect(level.forts[0].seal).toBeUndefined();
    expect(level.spawns.enemies.some((e) => e.id === level.forts[1].bossSpawnId)).toBe(true);
  });

  it('accepts raw coordinates and a yaw override; unknown ids start normally', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    const { x, z } = level.spawns.player;
    const sec = resolveDebugStart(new URLSearchParams(`at=${x + 3},${z - 2}&yaw=90`), level, phys);
    expect(sec?.pos.x).toBe(x + 3);
    expect(sec?.yaw).toBeCloseTo(Math.PI / 2);
    expect(resolveDebugStart(new URLSearchParams('at=nope'), level, phys)).toBeNull();
    expect(resolveDebugStart(new URLSearchParams(''), level, phys)).toBeNull();
  });
});

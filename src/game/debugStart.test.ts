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

describe('debug start review regressions (#96)', () => {
  it('skipped forts lose their seals before the GateController snapshots them; later forts stay sealed', async () => {
    const { Sim } = await import('../core/sim');
    const { GateController } = await import('../core/gates');
    const level = buildRiverValley();
    if (level.forts.length < 2) return;
    const sealBox = (f: (typeof level.forts)[number]) => ({ min: { ...f.courtyard.min }, max: { x: f.courtyard.min.x + 1, y: f.courtyard.min.y + 3, z: f.courtyard.min.z + 1 } });
    const seal0 = sealBox(level.forts[0]);
    level.forts[0].seal = [seal0];
    level.forts[1].seal = [sealBox(level.forts[1])];
    const sim = new Sim(level);
    const sec = resolveDebugStart(new URLSearchParams('at=arena2'), level, sim.physics)!;
    applyDebugStart(level, sec);
    const gates = new GateController(sim);
    expect(gates.isSealed(level.forts[0].id)).toBe(false);
    expect(gates.isSealed(level.forts[1].id)).toBe(true);
    expect(sim.physics.querySolids(seal0).some((s) => s.tag === 'seal')).toBe(false);
  });

  it('a y hint picks the floor at that height, not the roof above it', async () => {
    const { groundAt } = await import('./debugStart');
    const surfaces = [0, 50, 52.3];
    const probe = {
      terrainHeight: () => 0,
      groundHeight: (_x: number, _z: number, fromY = Infinity) => ({ y: Math.max(...surfaces.filter((s) => s <= fromY)) }),
    };
    expect(groundAt(probe, 0, 0, 50).y).toBeCloseTo(50.05);
    expect(groundAt(probe, 0, 0, 52.3).y).toBeCloseTo(52.35);
  });

  it('checkpoints and raw coordinates skip nothing unless &skip= says so; bossN skips the forts before it', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    const cp = level.checkpoints[level.checkpoints.length - 1];
    if (cp) expect(resolveDebugStart(new URLSearchParams(`at=cp${cp.id}`), level, phys)?.fortsBefore).toBe(0);
    const { x, z } = level.spawns.player;
    expect(resolveDebugStart(new URLSearchParams(`at=${x},${z}`), level, phys)?.fortsBefore).toBe(0);
    expect(resolveDebugStart(new URLSearchParams(`at=${x},${z}&skip=1`), level, phys)?.fortsBefore).toBe(Math.min(1, level.forts.length));
    if (level.forts.length >= 2) expect(resolveDebugStart(new URLSearchParams('at=boss2'), level, phys)?.fortsBefore).toBe(1);
  });

  it('rejects empty tokens and coordinates outside the level before probing physics', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    for (const at of [',5', '5,', '1e12,0', '0,-1e12', `0,${level.bounds.max.y + 1000},0`, 'NaN,1']) {
      expect(resolveDebugStart(new URLSearchParams(`at=${at}`), level, phys)).toBeNull();
    }
  });
});

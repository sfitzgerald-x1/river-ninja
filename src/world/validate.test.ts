import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { box3 } from '../core/math';
import { makeTestLevel } from '../core/testLevel';
import { LevelBuilder } from './builder';
import { fort } from './fort';
import { house, lowWall } from './structures';
import { rectXZ, TerrainComposer } from './terrain';
import { validateLevel } from './validate';

/** A small valid level: flat ground, a stream with a deep pool, a fort with a shogun, a squad, a house. */
function mini(): Level {
  const tc = new TerrainComposer(-100, -100, 2, 101, 101);
  tc.fill(() => 0);
  const river = {
    points: [
      { x: -70, y: -100 },
      { x: -70, y: 0 },
      { x: -70, y: 100 },
    ],
    widths: [10, 10, 10],
    surfaceY: [-0.8, -0.8, -0.8],
    flow: 1,
  };
  tc.carveRiver(river, { depths: [0.6, 0.6, 0.6] });
  const b = new LevelBuilder('mini', tc.toData());
  b.river(river);
  fort(b, {
    id: 1,
    name: 'Mini Keep',
    centre: { x: 20, z: 40 },
    size: { x: 40, z: 40 },
    groundY: 0,
    wallHeight: 8,
    gate: { side: '-z' },
    wallWalks: ['+x'],
    gallery: '+z',
    boss: { id: 900, groupId: 9, yaw: Math.PI },
  });
  house(b, { cx: -30, cz: -40, w: 8, d: 6, veranda: '+x' });
  lowWall(b, rectXZ(-10, -60, 10, -59.2));
  b.squad(1, [
    { x: -20, z: -10, yaw: 0, patrol: [[-20, -10], [0, -10]] },
    { x: -20, z: -14, yaw: 0, patrol: [[-20, -14], [0, -14], [0, -20], [-20, -20]] },
    { x: 5, z: -30, yaw: 0 },
  ]);
  b.grass(rectXZ(-10, -40, 0, -32));
  b.playerStart(0, -80, 0);
  b.checkpoint(0, -76);
  b.decorAt('pine', 40, -40, { scale: 1 });
  b.zone('killVolume', box3(-120, -60, -120, 120, -20, 120));
  return b.build(box3(-98, -30, -98, 98, 60, 98), { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 0.5, z: 0.86 }, fog: 0.01, seed: 1 });
}

const broken = (fn: (l: Level) => void): string[] => {
  const l = structuredClone(mini());
  fn(l);
  return validateLevel(l);
};
const expectProblem = (fn: (l: Level) => void, re: RegExp) => {
  const p = broken(fn);
  expect(p.some((s) => re.test(s)), `expected ${re} in:\n${p.join('\n')}`).toBe(true);
};

describe('validateLevel', () => {
  it('accepts a well-formed level', () => {
    expect(validateLevel(mini())).toEqual([]);
  });

  it('terrain: heights length, bounds inside, killVolume', () => {
    expectProblem((l) => l.terrain.heights.pop(), /heights\.length/);
    expectProblem((l) => (l.bounds.max.x = 500), /bounds: .* inside the terrain/);
    expectProblem((l) => (l.zones = l.zones.filter((z) => z.kind !== 'killVolume')), /no killVolume/);
    expectProblem((l) => (l.zones.find((z) => z.kind === 'killVolume')!.box.max.y = 5), /killVolume spans/);
  });

  it('ids: unique per kind, enemy ids in 2…9999', () => {
    expectProblem((l) => (l.solids[1].id = l.solids[0].id), /solid: duplicate id/);
    expectProblem((l) => (l.decor.push({ ...l.decor[0] })), /decor: duplicate id/);
    expectProblem((l) => (l.spawns.enemies[0].id = 1), /id must be an integer in 2…9999/);
    expectProblem((l) => (l.spawns.enemies[0].id = 12000), /id must be an integer in 2…9999/);
  });

  it('squads are 3–5 ninjas', () => {
    expectProblem((l) => (l.spawns.enemies = l.spawns.enemies.filter((e) => e.kind === 'shogun' || e.id !== l.spawns.enemies.find((n) => n.kind === 'ninja')!.id)), /ninja group 1: 2 ninjas/);
  });

  it('forts: boss, courtyard size / flatness / zone / shogun inside, entrances open', () => {
    expectProblem((l) => (l.forts[0].bossSpawnId = 4242), /names no enemy spawn/);
    expectProblem((l) => (l.spawns.enemies.find((e) => e.kind === 'shogun')!.fortId = 7), /must be a shogun with fortId 1/);
    expectProblem((l) => (l.forts[0].courtyard.max.x = l.forts[0].courtyard.min.x + 20), /smaller than 30 × 30/);
    expectProblem((l) => (l.zones = l.zones.filter((z) => z.kind !== 'fortInterior')), /not covered by a fortInterior zone/);
    expectProblem((l) => {
      const c = l.forts[0].courtyard;
      const t = l.terrain;
      const col = Math.round((c.min.x + 6 - t.originX) / t.cellSize);
      const row = Math.round((c.min.z + 6 - t.originZ) / t.cellSize);
      t.heights[row * t.cols + col] = 1.5;
    }, /courtyard is not flat/);
    expectProblem((l) => {
      const s = l.spawns.enemies.find((e) => e.kind === 'shogun')!;
      s.pos.x = l.forts[0].courtyard.min.x - 30;
    }, /stands outside the courtyard/);
    expectProblem((l) => l.solids.push({ id: 9999, box: structuredClone(l.forts[0].entrances[0]), material: 'wood', tag: 'crate' }), /entrance 0 is blocked/);
  });

  it('spawns, checkpoints and patrol points rest on the ground with headroom', () => {
    expectProblem((l) => (l.spawns.player.y += 2), /player start .* not resting on the ground/);
    expectProblem((l) => (l.checkpoints[0].pos.y -= 1), /checkpoint 1 .* below the terrain/);
    expectProblem((l) => {
      const p = l.spawns.player;
      l.solids.push({ id: 9998, box: box3(p.x - 1, p.y + 1, p.z - 1, p.x + 1, p.y + 1.4, p.z + 1), material: 'rock' });
    }, /player start .* no headroom/);
    expectProblem((l) => (l.spawns.enemies.find((e) => e.patrol)!.patrol![1].y += 3), /patrol\[1\] .* not resting/);
  });

  it('patrol legs are walkable straight lines', () => {
    expectProblem((l) => {
      l.solids.push({ id: 9997, box: box3(-11, -0.6, -11, -9, 3, -9), material: 'stone', tag: 'wall' });
    }, /patrol leg 0 .* blocked by solid 9997/);
    expectProblem((l) => {
      const t = l.terrain;
      for (let c = 0; c < t.cols; c++) t.heights[Math.round((-10 + 100) / 2) * t.cols + c] = 2;
    }, /patrol leg 0 .* (climbs|slope)/);
  });

  it('rivers: same-length arrays, bed below the surface, deep parts covered', () => {
    expectProblem((l) => l.rivers[0].widths.pop(), /lengths differ/);
    expectProblem((l) => (l.rivers[0].surfaceY = [-5, -5, -5]), /not below the surface/);
    expectProblem((l) => {
      const t = l.terrain;
      for (let r = 0; r < t.rows; r++) for (let c = 13; c <= 17; c++) t.heights[r * t.cols + c] = -3;
    }, /deep .* without a deepWater zone/);
  });

  it('grounded solids are sunk ≥ 0.5 m; no wedge gaps between solids', () => {
    expectProblem((l) => (l.solids.find((s) => s.tag === 'fort-wall')!.box.min.y = 0), /fort-wall.*must be sunk/);
    expectProblem((l) => {
      l.solids.push({ id: 9990, box: box3(60, -0.6, -60, 61, 4, -50), material: 'stone', tag: 'wall' });
      l.solids.push({ id: 9991, box: box3(61.5, -0.6, -60, 62.5, 4, -50), material: 'stone', tag: 'wall' });
    }, /0\.50 m x gap/);
  });

  it('decor rests on the ground', () => {
    expectProblem((l) => (l.decor[0].pos.y = 6), /decor .* not on the ground/);
  });

  it('runs on the core test level (findings are reported, not asserted)', () => {
    const findings = validateLevel(makeTestLevel());
    expect(Array.isArray(findings)).toBe(true);
  });
});

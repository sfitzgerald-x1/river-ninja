import { describe, expect, it, vi } from 'vitest';
import { box3 } from '../core/math';
import { LevelBuilder } from './builder';
import { fort } from './fort';
import type { Side } from './structures';
import { TerrainComposer } from './terrain';
import { walksOutOfFort } from './testkit';
import { validateLevel } from './validate';

// these suites build the valley and step real physics: a loaded machine must not trip vitest's 5 s default
vi.setConfig({ testTimeout: 60_000 });

function fortLevel(gate: Side, towers: boolean) {
  const tc = new TerrainComposer(-60, -60, 2, 61, 61);
  tc.fill(() => 0);
  const b = new LevelBuilder('fort', tc.toData());
  const r = fort(b, {
    id: 3,
    name: 'Probe',
    centre: { x: 0, z: 0 },
    size: { x: 40, z: 36 },
    groundY: 0,
    wallHeight: 8,
    towers: towers ? { size: 6, extra: 4 } : false,
    gate: { side: gate },
    wallWalks: ['+x', '-x', '+z', '-z'].filter((s) => s !== gate) as Side[],
    gallery: gate === '+z' ? '-z' : '+z',
    boss: { id: 950, groupId: 9, yaw: 0 },
  });
  b.playerStart(0, -50, 0);
  b.zone('killVolume', box3(-80, -60, -80, 80, -20, 80));
  return { r, level: b.build(box3(-58, -20, -58, 58, 40, 58), { paper: '#fff', ink: '#000', wash: '#888', accent: '#f80', sunDir: { x: 0, y: 1, z: 0 }, fog: 0.01, seed: 1 }) };
}

describe('fort generator', () => {
  for (const gate of ['-z', '+z', '-x', '+x'] as Side[])
    for (const towers of [true, false]) {
      it(`S7: gate ${gate}, ${towers ? 'with' : 'without'} towers — valid, bounds hold every fort solid`, () => {
        const { r, level } = fortLevel(gate, towers);
        expect(validateLevel(level)).toEqual([]);
        const f = r.fort;
        for (const s of level.solids.filter((ss) => ss.group === f.id))
          for (const k of ['x', 'y', 'z'] as const) {
            expect(s.box.min[k]).toBeGreaterThanOrEqual(f.bounds.min[k] - 1e-9);
            expect(s.box.max[k]).toBeLessThanOrEqual(f.bounds.max[k] + 1e-9);
          }
        expect(level.solids.filter((s) => s.tag === 'fort-wall').every((s) => s.climbable && s.group === f.id)).toBe(true);
        expect(level.solids.some((s) => s.tag === 'gate')).toBe(true);
      });

      it(`Fort.gate, gate ${gate}, ${towers ? 'with' : 'without'} towers — plugs the opening: closed, the courtyard is sealed; open, it walks out`, () => {
        const { r, level } = fortLevel(gate, towers);
        const f = r.fort;
        expect(f.gate).toEqual(f.entrances[0]);
        const g = f.gate!;
        expect(Math.min(g.max.x - g.min.x, g.max.z - g.min.z)).toBeGreaterThanOrEqual(0.5);
        const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId)!;
        expect(walksOutOfFort(level, f, boss.pos, true), 'gate closed').toBe(false);
        expect(walksOutOfFort(level, f, boss.pos, false), 'gate open').toBe(true);
      });
    }
});

// ?demo=dense on the movement page: a grove of thick canes with a curving trail and a clearing, to feel dense growth in. The level
// is a hunt's ground flagged `denseOffTrail` with nobody hunting in it; the canes stand wherever shared/growth.ts says it is dense.
import * as T from 'three';
import type { Hunt, Level, LevelPath, SimContext } from '../../core/contract';
import { Rng } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { denseDepth } from '../../mechanics/shared/growth';

const TRAIL = [[0, -34], [0, -18], [7, -4], [5, 10], [-6, 20], [-7, 34], [0, 48], [0, 62]] as const;
export const DENSE_START = { x: 0, y: 0, z: -32 };

export function denseLevel(level: Level): void {
  level.solids.length = 0;
  level.spawns.enemies = [];
  const loose = level as unknown as Record<string, unknown>;
  for (const k of ['zones', 'rivers', 'forts', 'decor', 'checkpoints']) if (Array.isArray(loose[k])) loose[k] = [];
  level.terrain = terrainFromFn(-60, -60, 2, 61, 71, () => 0);
  level.paths = [{ id: 'grove-trail', points: TRAIL.map(([x, z]) => ({ x, y: 0, z })), width: 4, surface: 'earth' } as LevelPath];
  level.hunts = [
    {
      id: 1,
      bounds: [{ x: -30, z: -24 }, { x: 30, z: -24 }, { x: 30, z: 54 }, { x: -30, z: 54 }],
      trails: ['grove-trail'],
      clearings: [{ pos: { x: -6, y: 0, z: 20 }, radius: 5 }],
      denseOffTrail: true,
    } as unknown as Hunt,
  ];
  level.spawns.player = { ...DENSE_START };
  level.spawns.playerYaw = 0;
}

/** Canes (drawn only, no collision), thickening with the depth, and the trail's bare earth. */
export function plantCanes(scene: T.Scene, ctx: Pick<SimContext, 'level' | 'physics'>): void {
  const rng = new Rng(7);
  const at: { x: number; z: number; h: number; r: number }[] = [];
  for (let x = -30; x < 30; x += 0.8)
    for (let z = -24; z < 54; z += 0.8) {
      const p = { x: x + rng.range(0, 0.8), y: 0, z: z + rng.range(0, 0.8) };
      const d = denseDepth(ctx, p);
      if (d > 0.2 && rng.range(0, 1) < 0.25 + 0.3 * d) at.push({ x: p.x, z: p.z, h: rng.range(6.5, 8), r: rng.range(0.03, 0.055) });
    }
  const canes = new T.InstancedMesh(new T.CylinderGeometry(0.7, 1, 1, 6), new T.MeshLambertMaterial({ color: 0x4d5a45 }), at.length);
  const m = new T.Matrix4();
  const lean = new T.Quaternion();
  at.forEach((c, i) => {
    lean.setFromEuler(new T.Euler(rng.range(-0.05, 0.05), 0, rng.range(-0.05, 0.05)));
    canes.setMatrixAt(i, m.compose(new T.Vector3(c.x, c.h / 2, c.z), lean, new T.Vector3(c.r, c.h, c.r)));
  });
  canes.frustumCulled = false;
  scene.add(canes);
  for (let i = 1; i < TRAIL.length; i++) {
    const [ax, az] = TRAIL[i - 1], [bx, bz] = TRAIL[i];
    const strip = new T.Mesh(new T.PlaneGeometry(4, Math.hypot(bx - ax, bz - az) + 2), new T.MeshLambertMaterial({ color: 0xb9ab8c }));
    strip.rotation.set(-Math.PI / 2, 0, Math.atan2(bx - ax, bz - az));
    strip.position.set((ax + bx) / 2, 0.02 + i * 0.001, (az + bz) / 2);
    scene.add(strip);
  }
}

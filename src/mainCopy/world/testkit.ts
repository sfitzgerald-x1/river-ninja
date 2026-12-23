// Test helpers for the world module (not used by game code).
import type { Fort, Level } from '../core/contract';
import { box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';

/**
 * Walkable flood fill (0.5 m grid, steps ≤ 0.4 m, drops ≤ 1 m, a 0.6 × 1.3 m body clear above each step) from `start`:
 * does it leave the fort's bounds? With `gateClosed` the fort's `gate` box is added the way the game's GateController
 * does it — as a dynamic solid (`setDynamicSolids`, test-only here).
 */
export function walksOutOfFort(level: Level, f: Fort, start: Vec3, gateClosed: boolean): boolean {
  const phys = new PhysicsWorld(level);
  if (gateClosed && f.gate) phys.setDynamicSolids([{ id: 999_999, box: f.gate, material: 'wood', tag: 'gate', group: f.id }]);
  const B = f.bounds;
  const step = 0.5;
  const seen = new Set<string>(['0,0']);
  const q: [number, number, number][] = [[0, 0, start.y - 0.02]];
  for (let head = 0; head < q.length; head++) {
    const [i, j, y] = q[head];
    const x = start.x + i * step;
    const z = start.z + j * step;
    if (x < B.min.x || x > B.max.x || z < B.min.z || z > B.max.z) return true;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const k = `${i + di},${j + dj}`;
      if (seen.has(k)) continue;
      const nx = x + di * step;
      const nz = z + dj * step;
      const g = phys.groundHeight(nx, nz, y + 0.41).y;
      if (g > y + 0.41 || g < y - 1) continue;
      if (phys.querySolids(box3(nx - 0.3, g + 0.41, nz - 0.3, nx + 0.3, g + 1.7, nz + 0.3)).length) continue;
      seen.add(k);
      q.push([i + di, j + dj, g]);
    }
    if (q.length > 80_000) return true;
  }
  return false;
}

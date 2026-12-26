import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { WINTER_CAVE as C } from './journey/winterCave';

// Exactly the vertices cutWinterCave lowers, NOT the bounding box: the lip
// has only the five samples x = -40..-32. The wider cut starts one row later.
export function winterCut(x: number, z: number) {
  const north = z - C.z;
  return north >= 2 && north <= 22 && x >= C.x - (north < 4 ? 3 : 21) && x <= C.x + 5;
}

// For the edge and its half-metre thickness samples only. At a cut vertex
// measure the actual roof/wall instead of the underground floor. Interpolate
// from those vertices as usual; never raise a neighbouring terrain sample.
export function cliffSurface(level: Level) {
  const t = level.terrain;
  const heights = t.heights.slice();
  const rock = level.solids.filter(s => s.group === C.group && (s.tag === 'winter-cave-wall' || s.tag === 'winter-cave-roof'));
  for (let z = C.z + 2; z <= C.z + 22; z += t.cellSize) {
    for (let x = C.x - 21; x <= C.x + 5; x += t.cellSize) {
      if (!winterCut(x, z)) continue;
      const i = (z - t.originZ) / t.cellSize * t.cols + (x - t.originX) / t.cellSize;
      const cap = rock.find(({ box: { min, max } }) => x >= min.x && x <= max.x && z >= min.z && z <= max.z);
      if (!cap || heights[i] !== C.floor) throw Error(`unexpected D5 cut at ${x},${z}`);
      heights[i] = cap.box.max.y;
    }
  }
  return new Heightfield({ ...t, heights });
}

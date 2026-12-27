import type { Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';

/** One mark at the foot of each stone, just beyond the stepped base on its offering (-Z) side.
 * The built haka boxes ARE cemetery.data.ts's list, including on a prebuilt map. Check clearance at rise time. */
export function cemeteryGraves(level: Level): Vec3[] {
  const field = new Heightfield(level.terrain), places: Vec3[] = [];
  for (const { tag, box } of level.solids) if (tag === 'haka') {
    const x = (box.min.x + box.max.x) / 2, z = (box.min.z + box.max.z) / 2 - 1;
    places.push({ x, y: field.height(x, z), z });
  }
  return places;
}

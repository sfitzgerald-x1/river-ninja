import type { PhysicsWorld } from '../../core/physics';
import { solidOverlaps } from '../../core/physics';
import { box3, type Vec3 } from '../../core/math';

/** A flat built floor under the announced centre, not the highest surface in
 * the column. Keep the local solids for this cast: no world queries per flame.
 * Terrain casts retain their original slope, water and slab sampling. */
export function fireDeck(physics: PhysicsWorld | undefined, at: Vec3, radius: number, minDrop = .6) {
  if (!physics?.terrainHeight || at.y <= physics.terrainHeight(at.x, at.z) + minDrop) return;
  const { y, solid } = physics.groundHeight(at.x, at.z, at.y + .05);
  if (!solid || Math.abs(y - at.y) > .05) return;
  const r = radius + 1, nearby = physics.querySolids(box3(at.x-r, y-.05, at.z-r, at.x+r, y+.5, at.z+r));
  const probe = box3(0, y-.05, 0, 0, y+.5, 0);
  return {
    y, nearby,
    open(x: number, z: number) {
      probe.min.x = probe.max.x = x; probe.min.z = probe.max.z = z;
      let supported = false;
      for (const s of nearby) {
        if (!solidOverlaps(s, probe)) continue;
        if (s.box.max.y > y + .05) return false; // post, rim or well
        supported = true;
      }
      return supported;
    },
  };
}
export type FireDeck = ReturnType<typeof fireDeck>;
export type DeckAt = (at: Vec3, radius: number, minDrop?: number) => FireDeck;

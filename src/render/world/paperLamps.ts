import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** One draw for the paper lamps of every timber bridge. Each crossing bakes
 * its shades in world space with the same opaque, unlit wash, so the merged
 * vertices are the originals to the bit. They cast no shadow: unlike the
 * timber, a batch that is always in view costs the sun's pass nothing. */
export function paperLamps(lamps: readonly T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>[]) {
  if (lamps.length < 2) return lamps[0];
  // Opaque draws sort by material id. The last one was made after all the
  // timber, so every shade is still painted over its own posts.
  const { material } = lamps[lamps.length - 1];
  const mesh = new T.Mesh(mergeGeometries(lamps.map(l => l.geometry)), material);
  mesh.name = 'Bridge lamps';
  for (const lamp of lamps) {
    lamp.geometry.dispose();
    if (lamp.material !== material) lamp.material.dispose();
  }
  return mesh;
}

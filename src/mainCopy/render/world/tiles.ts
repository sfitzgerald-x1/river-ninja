import * as T from 'three';

/** Split only the index buffer after the complete heightfield has been stitched
 * and shaded. Tile borders share positions AND normals. Three's default bounds
 * would include every vertex, so bound each tile by its referenced points. */
export function terrainTiles(source: T.Mesh<T.BufferGeometry, T.Material>, span = 128) {
  const { geometry, material } = source, index = geometry.index!;
  if (index.count < 300000) return [source];
  const pos = geometry.attributes.position, v = new T.Vector3();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!, stride = 1 + Math.floor((max.x - min.x) / span);
  const tiles = new Map<number, { box: T.Box3; indices: number[] }>();
  for (let i = 0; i < index.count; i += 3) {
    v.fromBufferAttribute(pos, index.getX(i));
    const key = Math.floor((v.x - min.x) / span) + stride * Math.floor((v.z - min.z) / span);
    let tile = tiles.get(key);
    if (!tile) tiles.set(key, tile = { box: new T.Box3(), indices: [] });
    for (let j = i; j < i + 3; j++) {
      const k = index.getX(j);
      tile.indices.push(k);
      tile.box.expandByPoint(v.fromBufferAttribute(pos, k));
    }
  }
  return Array.from(tiles.values(), ({ box, indices }) => {
    const g = new T.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) g.setAttribute(name, attribute);
    g.setIndex(indices);
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new T.Sphere());
    return new T.Mesh(g, material);
  });
}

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

/** Draw `group` × `group` neighbouring tiles as one mesh. Same vertex buffers,
 * same triangles, no transform: tiles meet edge to edge and never overlap, so
 * not a pixel can change. Each tile stays on as a view (its own bounds and a
 * drawRange into the block's index) for whoever needs only the ground near by,
 * such as a pond's mirror. The caller disposes the views along with the block. */
export function terrainBlocks(source: T.Mesh<T.BufferGeometry, T.Material>, span = 80, group = 2) {
  const tiles = terrainTiles(source, span);
  if (tiles[0] === source) return [{ mesh: source, tiles }];
  const { min } = source.geometry.boundingBox!, size = span * group, centre = new T.Vector3();
  const blocks = new Map<string, typeof tiles>();
  for (const tile of tiles) {
    tile.geometry.boundingBox!.getCenter(centre);
    const key = `${Math.floor((centre.x - min.x) / size)},${Math.floor((centre.z - min.z) / size)}`;
    const block = blocks.get(key);
    if (block) block.push(tile); else blocks.set(key, [tile]);
  }
  return Array.from(blocks.values(), tiles => {
    const geometry = new T.BufferGeometry(), box = new T.Box3();
    for (const [name, attribute] of Object.entries(source.geometry.attributes)) geometry.setAttribute(name, attribute);
    const all = new Uint32Array(tiles.reduce((sum, t) => sum + t.geometry.index!.count, 0));
    const index = new T.BufferAttribute(all, 1);
    let start = 0;
    for (const { geometry: view } of tiles) {
      const { array, count } = view.index!;
      all.set(array, start);
      view.setIndex(index).setDrawRange(start, count);
      box.union(view.boundingBox!);
      start += count;
    }
    geometry.setIndex(index);
    geometry.boundingBox = box;
    geometry.boundingSphere = box.getBoundingSphere(new T.Sphere());
    return { mesh: new T.Mesh(geometry, source.material), tiles };
  });
}

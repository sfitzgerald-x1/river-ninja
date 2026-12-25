// In a file that imports nothing: the shipped renderer (crest.ts) reads this mask and must not download `relief.ts`, the level builder's
// largest part, for it. `relief.ts` hands it on.
/** WHERE WORLD ART MAY PLACE ITS CREST PINES on the playable grid (its draw-only layer; serializable): the edge's top 6 m,
 *  |x| 144 … 150, z −430 … 645 (clear of the spawn gate's keep-out at its south end) — unreachable (`valleyEdges.test` floods every path: nothing reached there), outside
 *  every keep-out, court, road, shrine and pinned sightline; heights read from the built level. The far fields are all
 *  placeable beyond a 12 m setback. */
export const VALLEY_EDGE_MASK = { cell: 2, z0: -430, z1: 645, west: { x0: -150, x1: -144 }, east: { x0: 144, x1: 150 }, farSetback: 12 } as const;
export function inValleyEdgeMask(x: number, z: number): boolean {
  const M = VALLEY_EDGE_MASK;
  if (z < M.z0 || z > M.z1) return false;
  return (x >= M.west.x0 && x <= M.west.x1) || (x >= M.east.x0 && x <= M.east.x1);
}

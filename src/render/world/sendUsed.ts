import type { InstancedBufferAttribute } from 'three';

const ranges = new WeakMap<InstancedBufferAttribute, { start: number; count: number }>();

/**
 * Send the graphics chip only the first `count` pieces of an instance buffer: the ones drawn. The lists of the forest are as long as the
 * whole map's, and are written anew on almost every picture while he runs. What lies behind `count` stays old there, so whoever raises
 * the mesh's `count` has to come through here again. One range is kept for each buffer: nothing is thrown away.
 */
export function sendUsed(buffer: InstancedBufferAttribute, count: number): void {
  let range = ranges.get(buffer);
  if (!range) ranges.set(buffer, (range = { start: 0, count: 0 }));
  range.start = 0;
  range.count = count * buffer.itemSize;
  buffer.clearUpdateRanges();
  buffer.updateRanges.push(range);
  buffer.needsUpdate = true;
}

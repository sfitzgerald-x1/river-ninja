// Snow intensity by altitude (Backdrop.snow). Owned by the captain. Shared by World Art (accumulation) and VFX (falling
// flakes) so both agree on where and how much it snows.
import type { Level } from './contract';
import { clamp } from './math';

/** Snow intensity 0..1 at world height `y`: 0 below `backdrop.snow.line`, 1 at or above `.full`, linear between.
 *  Returns 0 when the level declares no snow (or the band is degenerate). */
export function snowAt(level: Pick<Level, 'backdrop'>, y: number): number {
  const s = level.backdrop.snow;
  if (!s || !(s.full > s.line)) return 0;
  return clamp((y - s.line) / (s.full - s.line), 0, 1);
}

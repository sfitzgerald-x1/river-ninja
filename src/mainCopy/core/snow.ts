// Snow intensity by altitude (Backdrop.snow). Owned by the captain. Shared by World Art (accumulation) and VFX (falling
// flakes) so both agree on where and how much it snows.
import type { Level } from './contract';
import { clamp } from './math';

/** Snow intensity 0..1 at world height `y`: 0 below `backdrop.snow.line`, 1 at or above `.full`, linear between.
 *  Always a finite value in 0..1: returns 0 when the level declares no snow, when the band is degenerate or inverted
 *  (`full <= line`), or when `y`, `line` or `full` is not finite (NaN / ±Infinity). */
export function snowAt(level: Pick<Level, 'backdrop'>, y: number): number {
  const s = level.backdrop.snow;
  if (!s || !Number.isFinite(y) || !Number.isFinite(s.line) || !Number.isFinite(s.full) || !(s.full > s.line)) return 0;
  return clamp((y - s.line) / (s.full - s.line), 0, 1);
}

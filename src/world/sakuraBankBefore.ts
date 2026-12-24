import type { TerrainData } from '../core/contract';
import type { Box3 } from '../core/math';
import type { Heightfield } from '../core/terrain';

/** Pre-bank terrain heights and removed boxes for the sakura trail, in a leaf module so sakuraMaze.ts and sakuraBank.ts never form an import cycle. */
export const SAKURA_BANK_BEFORE = new WeakMap<TerrainData, { hf: Heightfield; removed: { tag?: string; box: Box3 }[] }>();

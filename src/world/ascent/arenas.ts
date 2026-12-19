// THE ARENAS — the index (the world coder's): the shared kit (arenaKit.ts), the four arena modules (arena1.ts … arena4.ts,
// one writer each) and the dispatcher that builds them from their frames on the layout being built.
import type { Box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';
import { buildArena1 } from './arena1';
import { buildArena2 } from './arena2';
import { buildArena3 } from './arena3';
import { buildArena4 } from './arena4';
import { ARENAS, type ArenaBuild, type ArenaFrame, type FortWithLeaves } from './arenaKit';
import { ASCENT, type AscentLayout } from './layout';

export * from './arenaKit';
export * from './arena1';
export * from './arena2';
export * from './arena3';
export * from './arena4';

/** The arena modules by stop id. */
export const ARENA_BUILDS: Record<string, ArenaBuild> = { A1: buildArena1, A2: buildArena2, A3: buildArena3, A4: buildArena4 };

/** The frames of the arenas on `layout` (translation from today's layout, the relief's seals). */
export function arenaFrames(layout: AscentLayout, seals: Record<string, Box3 | null> = {}): ArenaFrame[] {
  return ['A1', 'A2', 'A3', 'A4'].map((id) => {
    const stop = layout.stops.find((s) => s.id === id)!;
    const today = ASCENT.stops.find((s) => s.id === id)!;
    return { stop, dx: stop.centre[0] - today.centre[0], dy: stop.y - today.y, dz: stop.centre[1] - today.centre[1], seal: seals[id] ?? null, layout };
  });
}

/** Build the arenas of `layout` (`only`: the stop ids to build; default all four). */
export function buildArenas(
  b: LevelBuilder,
  seals: Record<string, Box3 | null> = {},
  layout: AscentLayout = ASCENT,
  only?: readonly string[],
  /** The assembly's approach code round each arena (what stands OUTSIDE the pad: the torii, the sanmon, the cliff). */
  approach?: (b: LevelBuilder, frame: ArenaFrame, when: 'before' | 'after') => void,
): FortWithLeaves[] {
  ARENAS.length = 0;
  return arenaFrames(layout, seals)
    .filter((f) => !only || only.includes(f.stop.id))
    .map((f) => {
      approach?.(b, f, 'before');
      const fort = ARENA_BUILDS[f.stop.id](b, f);
      approach?.(b, f, 'after');
      return fort;
    });
}
export { ASCENT };

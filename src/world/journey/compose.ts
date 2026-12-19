// The journey's leg 2 composed on the terrain coder's preview (relief + water + rocks + planting, no assembly): for the
// journey's own tests and POC until the world coder's assembly calls `journeyLeg2` itself.
import type { Level } from '../../core/contract';
import { buildAscentPreview, sealBoxes, type AscentPreview } from '../relief';
import { ascentJourneyDraft, LEG2_ROAD, LEG3_ROAD } from '../relief.draft';
import { applyLeg, idsAbove, type Applied } from './apply';
import { journeyLeg2 } from './leg2';
import { journeyLeg3 } from './leg3';
import type { GapSpec, JourneyCtx, LegStructures } from './types';

export interface ComposedLeg {
  level: Level;
  preview: AscentPreview;
  ctx: JourneyCtx;
  structures: LegStructures;
  applied: Applied;
  /** Leg 2's counts before and after the structures. */
  counts: { before: LegCounts; after: LegCounts };
}
export interface LegCounts {
  solids: number;
  zones: number;
  decor: number;
}
const legCounts = (l: Level, leg: number): LegCounts => ({ solids: l.solids.filter((s) => s.leg === leg).length, zones: l.zones.filter((s) => s.leg === leg).length, decor: l.decor.filter((s) => s.leg === leg).length });

export function composeLeg2(seed = 1, opts: { gap?: GapSpec; preview?: AscentPreview } = {}): ComposedLeg {
  const layout = ascentJourneyDraft();
  const preview = opts.preview ?? buildAscentPreview(layout, seed);
  const level = structuredClone(preview.level);
  const before = legCounts(level, 2);
  const ctx: JourneyCtx = {
    layout,
    terrain: level.terrain,
    info: { containD: preview.info.containD, grid: preview.info.grid },
    seals: sealBoxes(layout, preview.info).map((s) => s.box),
    ground: { solids: level.solids, rivers: level.rivers, falls: (level as Level & { falls?: [] }).falls ?? [], decor: level.decor, zones: level.zones },
    seed,
    gap: opts.gap,
  };
  const structures = journeyLeg2(ctx);
  const applied = applyLeg(level, structures, idsAbove(level));
  // the road as drawn paths (the assembly converts the layout's paths; the preview draws none)
  level.paths = [
    ...(level.paths ?? []),
    ...LEG2_ROAD.filter((p) => !p.stairs || p.id !== 'spur').map((p) => ({ id: p.id, leg: 2, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z]) => ({ x, y, z })) })),
  ];
  return { level, preview, ctx, structures, applied, counts: { before, after: legCounts(level, 2) } };
}

/** Legs 2 and 3 composed on one preview (as the world coder's `buildJourney` will apply them): leg 3's structures, ctx and
 *  counts, with leg 2's applied first. */
export function composeLeg3(seed = 1, opts: { preview?: AscentPreview } = {}): ComposedLeg & { leg2: LegStructures } {
  const two = composeLeg2(seed, opts);
  const level = two.level;
  const before = legCounts(level, 3);
  const ctx: JourneyCtx = { ...two.ctx, ground: { solids: level.solids, rivers: level.rivers, falls: (level as Level & { falls?: [] }).falls ?? [], decor: level.decor, zones: level.zones } };
  const structures = journeyLeg3(ctx);
  const applied = applyLeg(level, structures, { ...idsAbove(level, 230, 2100) });
  level.paths = [...(level.paths ?? []), ...LEG3_ROAD.filter((p) => !p.stairs).map((p) => ({ id: p.id, leg: 3, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z]) => ({ x, y, z })) }))];
  return { level, preview: two.preview, ctx, structures, applied, counts: { before, after: legCounts(level, 3) }, leg2: two.structures };
}

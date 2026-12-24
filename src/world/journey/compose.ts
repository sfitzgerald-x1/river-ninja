// The journey's leg 2 composed on the terrain coder's preview (relief + water + rocks + planting, no assembly): for the
// journey's own tests and POC until the world coder's assembly calls `journeyLeg2` itself.
import type { Level } from '../../core/contract';
import { AUTUMN_BANK_BEFORE } from '../autumnBank';
import { buildAscentPreview, sealBoxes, type AscentPreview } from '../relief';
import { SAKURA_BANK_BEFORE } from '../sakuraBank';
import { ascentJourneyDraft, LEG2_ROAD, LEG3_ROAD, LEG4_ROAD } from '../relief.draft';
import { applyLeg, idsAbove, type Applied } from './apply';
import { journeyLeg2 } from './leg2';
import { journeyLeg3 } from './leg3';
import { removeLesson } from './lesson';
import { journeyLeg4 } from './leg4';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { finishedMode } from './mode';
import { STRETCH_OF } from '../stretch';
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

/** THE FINISHED LEVEL (the lead: a gorge or gap proof runs on the finished level, not a composed leg — the assembly's
 *  clean-up passes run after composition): in FINISHED MODE (`./mode`, set by each `*.finished.test.ts` before it imports
 *  the shared test body; vitest isolates modules per file), `composeLegN(seed)` returns the real
 *  `buildJourney(seed)` — every pass run — with that leg's own structures, applied id ranges and ctx as the assembly applied
 *  them, so the leg tests run unchanged on it (a second suite; the composed-leg one stays). Built once per seed. */

const finishedLevels = new Map<number, Level>();
function finishedLeg(seed: number, k: 0 | 1 | 2, opts: { gap?: GapSpec } = {}): ComposedLeg & { leg2: LegStructures; leg3: LegStructures } {
  if (opts.gap) throw new Error('the finished level is built with the default gap only');
  let level = finishedLevels.get(seed);
  if (!level) finishedLevels.set(seed, (level = buildJourney(seed)));
  const P = JOURNEY_PARTS.get(level)!;
  const structures = P.legs[k];
  // THE LEG-SHAPED VIEW (the lead's form): the finished level's solids, decor and zones within the leg's own extent (its
  // structures and its road) + 60 m along z — everything of the finished level within reach of the leg, nothing of the
  // next leg's (a test that finds "the far stub" by tag must find this leg's); terrain, spawns, checkpoints, paths and forts
  // whole
  const zs = [...structures.solids.flatMap((q) => [q.box.min.z, q.box.max.z]), ...structures.paths.flatMap((q) => q.points.map((pt) => pt.z))];
  const z0 = Math.min(...zs) - 60,
    z1 = Math.max(...zs) + 60;
  const inZ = (a: number, b: number) => b >= z0 && a <= z1;
  const whole = level;
  level = { ...level, solids: level.solids.filter((q) => inZ(q.box.min.z, q.box.max.z)), decor: level.decor.filter((d) => inZ(d.pos.z, d.pos.z)), zones: level.zones.filter((q) => inZ(q.box.min.z, q.box.max.z)) };
  // (the view is the stretched level's: it reads OLD coordinates through the same cuts)
  const sr = STRETCH_OF.get(whole);
  if (sr) STRETCH_OF.set(level, sr);
  const counts = legCounts(level, k + 2);
  const applied: Applied = { solidIds: new Map(), groupIds: new Map(Object.entries(structures.applied?.groups ?? {})), removed: { trunks: 0, decor: 0, zones: 0 } };
  return { level, preview: undefined as unknown as AscentPreview, ctx: P.ctx, structures, applied, counts: { before: counts, after: counts }, leg2: P.legs[0], leg3: P.legs[1] };
}

export function composeLeg2(seed = 1, opts: { gap?: GapSpec; preview?: AscentPreview } = {}): ComposedLeg {
  if (finishedMode() && !opts.preview) return finishedLeg(seed, 0, opts);
  const layout = ascentJourneyDraft();
  const preview = opts.preview ?? buildAscentPreview(layout, seed);
  const level = structuredClone(preview.level);
  const ab = AUTUMN_BANK_BEFORE.get(preview.level.terrain);
  if (ab) AUTUMN_BANK_BEFORE.set(level.terrain, ab);
  const sb = SAKURA_BANK_BEFORE.get(preview.level.terrain);
  if (sb) SAKURA_BANK_BEFORE.set(level.terrain, sb);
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
  if (finishedMode() && !opts.preview) return finishedLeg(seed, 1);
  const two = composeLeg2(seed, opts);
  const level = two.level;
  const before = legCounts(level, 3);
  const ctx: JourneyCtx = { ...two.ctx, ground: { solids: level.solids, rivers: level.rivers, falls: (level as Level & { falls?: [] }).falls ?? [], decor: level.decor, zones: level.zones } };
  const structures = journeyLeg3(ctx);
  const applied = applyLeg(level, structures, { ...idsAbove(level, 230, 2100) });
  removeLesson(level, [structures]); // (as `buildJourney` does, last)
  // (a route path whose EARTH bed a leg already draws itself — leg 3's 'thousand-gates', centred on the back gate — is not
  // drawn twice; a leg's path of another surface under the same id, e.g. the stream bridge's boards, leaves the route's earth)
  level.paths = [...(level.paths ?? []), ...LEG3_ROAD.filter((p) => !p.stairs && !level.paths?.some((q) => q.id === p.id && q.surface === 'earth')).map((p) => ({ id: p.id, leg: 3, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z]) => ({ x, y, z })) }))];
  return { level, preview: two.preview, ctx, structures, applied, counts: { before, after: legCounts(level, 3) }, leg2: two.structures };
}

/** Legs 2, 3 and 4 composed on one preview (as `buildJourney` applies them): leg 4's structures, ctx and counts. */
export function composeLeg4(seed = 1, opts: { preview?: AscentPreview } = {}): ComposedLeg & { leg2: LegStructures; leg3: LegStructures } {
  if (finishedMode() && !opts.preview) return finishedLeg(seed, 2);
  const three = composeLeg3(seed, opts);
  const level = three.level;
  const before = legCounts(level, 4);
  const ctx: JourneyCtx = { ...three.ctx, ground: { solids: level.solids, rivers: level.rivers, falls: (level as Level & { falls?: [] }).falls ?? [], decor: level.decor, zones: level.zones } };
  const structures = journeyLeg4(ctx);
  const applied = applyLeg(level, structures, { ...idsAbove(level, 260, 2200) });
  level.paths = [...(level.paths ?? []), ...LEG4_ROAD.filter((p) => !p.stairs).map((p) => ({ id: p.id, leg: 4, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z]) => ({ x, y, z })) }))];
  return { level, preview: three.preview, ctx, structures, applied, counts: { before, after: legCounts(level, 4) }, leg2: three.leg2, leg3: three.structures };
}

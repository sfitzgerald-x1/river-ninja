// THE PALACE FORTRESS (fortress v2, the user's "build it as drawn"): the world coder's post-stretch job for leg 4. Everything here
// is authored in STRETCHED coordinates (old z + 100 north of the third cut) and runs after the leg's other post-stretch jobs, so
// no id on main moves: new records take fresh ids past the last of their kind; removed ones leave their ids unused. Every record
// the job adds or removes is listed in the stretch's `replaced` record by "the palace" (`stretch.test.ts` counts them).
import type { Level } from '../../../core/contract';
import type { PostStretchJob } from '../../ascent/journey';
import { PhysicsWorld } from '../../../core/physics';
import { STRETCH_OF } from '../../stretch';
import type { LegStructures } from '../types';

import { PALACE_BY } from './kit';
import { buildArrowWalk } from './arrowWalk';
import { buildDrillYard } from './drillYard';
import { buildGarden } from './garden';

export { PALACE_BY };

export const PALACE = {
  /** K9, THE UPPER WARD (built; the gorge way): its floor at 78 between his court's east wall and the gorge's rock (x 22 … 60, z 914 … 954; stretched).
   *  Its footprint clears every rock: a relief tor there (seeds 2, 3, 5, 8, 9, 10, 11) is the seed-3 Phase chain's first link
   *  onto the gorge's run-rock tops, and a rest from K9's white assassins (3.6–4.5 m over the floor; their reach is 2.0 m). */
  k9: { x0: 22, z0: 914, x1: 60, z1: 954 },
};

type Replaced = NonNullable<ReturnType<typeof STRETCH_OF.get>>['replaced'];

function record(level: Level, rec: NonNullable<Replaced>[number]): void {
  const s = STRETCH_OF.get(level);
  if (s) (s.replaced ??= []).push(rec);
}

/** K9's footprint clear (the lead's ruling (a) on the seed-3 chain): every `rock` whose centre stands in K9 goes; ids unused. */
export function clearK9Rocks(level: Level): number[] {
  const K = PALACE.k9;
  const gone: number[] = [];
  for (let i = level.solids.length - 1; i >= 0; i--) {
    const s = level.solids[i];
    if (s.tag !== 'rock') continue;
    const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
    if (cx < K.x0 || cx > K.x1 || cz < K.z0 || cz > K.z1) continue;
    level.solids.splice(i, 1);
    gone.push(s.id);
    record(level, { kind: 'solid', id: s.id, by: PALACE_BY, removed: true });
  }
  return gone.sort((a, b) => a - b);
}

/** The palace's post-stretch job (registered last on leg 4: `leg4.ts`). */
/** THE MAIN WAY through the built stages (stretched; every gate open): out of the sanmon, west across the drill yard between
 *  its dressing, north by the stable front, through G-D into the lane, east along it to the old road at (36, 828). Leg 4's road
 *  record (`checks.road`, the journey's walks) and its `temple-forecourt` path between the sanmon (28, 788) and (36, 828) take it. */
export const MAIN_WAY: [number, number][] = [[28, 793], [26, 799.5], [-16, 799.5], [-31, 799.5], [-31.5, 816], [-34, 818], [-34, 825.8], [32, 825.8], [32, 839]];

const near = (p: { x: number; z: number }, x: number, z: number) => Math.hypot(p.x - x, p.z - z) < 0.6;
/** replace the span strictly between the sanmon (28, 788) and (47, 837) with MAIN_WAY (y: `y(x, z)`) */
function reroute<P extends { x: number; z: number }>(points: P[], make: (x: number, z: number) => P): P[] | null {
  const i = points.findIndex((p) => near(p, 28, 788));
  const j = points.findIndex((p) => near(p, 47, 837));
  if (i < 0 || j <= i) return null;
  return [...points.slice(0, i + 1), ...MAIN_WAY.map(([x, z]) => make(x, z)), ...points.slice(j)];
}

export function rerouteMainWay(level: Level, legs: LegStructures[]): void {
  const ph = new PhysicsWorld(level);
  const y = (x: number, z: number) => Math.round(ph.groundHeight(x, z, ph.terrainHeight(x, z) + 1).y * 1000) / 1000;
  for (const leg of legs) {
    const road = (leg.checks as { road?: { x: number; y: number; z: number }[] }).road;
    const r = road && reroute(road, (x, z) => ({ x, y: y(x, z), z }));
    if (road && r) road.splice(0, road.length, ...r);
  }
  for (const p of level.paths ?? []) {
    if (p.id !== 'temple-forecourt') continue;
    const r = reroute(p.points, (x, z) => ({ x, y: y(x, z), z }));
    if (r) {
      p.points = r;
      record(level, { kind: 'path', id: p.id, by: PALACE_BY });
    }
  }
}

export const palaceAfterStretch: PostStretchJob = (level, parts, stretch) => {
  // (authored in STRETCHED coordinates only: with the stretch off — a comparison build — the palace is not built)
  if (!stretch) return;
  clearK9Rocks(level);
  if (PALACE_STAGES.drillYard) {
    buildDrillYard(level);
    if (PALACE_STAGES.arrowWalk) buildArrowWalk(level);
    if (PALACE_STAGES.arrowWalk && PALACE_STAGES.garden) buildGarden(level);
    rerouteMainWay(level, parts.legs);
  }
};

/** The I-1 stages built (tests switch a stage off to compare). */
export const PALACE_STAGES = { drillYard: true, arrowWalk: true, garden: true };

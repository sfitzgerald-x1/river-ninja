// The forest loop's parts on a finished level (for forestLoop.test.ts and forestLoopWalk.test.ts).
import type { Level } from '../../core/contract';
import { JOURNEY_PARTS } from '../ascent/journey';
import type { LegStructures } from './types';

export function loopParts(L: Level): { leg4: LegStructures; loop: LegStructures } {
  const leg4 = JOURNEY_PARTS.get(L)!.legs[2];
  const loop = leg4.late!.find((a) => (!!a.structures.checks.palisade || a.structures.squads.some((s) => s.key === 'F4')))!.structures;
  return { leg4, loop };
}

/** THE FOREST LOOP's OWN RECORDS on a finished level (for `lateEdits.test`, which compares each level built with every late
 *  ground edit off and on: the loop's structure exists only with the loop's grading on — `FOREST_LOOP_ON` — so what it adds,
 *  and what its clears remove, is the loop's, not the edit's). `decor` / `zone` / `solid`: an item the loop structure added
 *  (decor by kind and position, zones by box, solids by its recorded id range); `cleared`: a point inside one of its clear
 *  boxes (a tree, an undergrowth item or a zone there is removed by the loop, not by the ground edit). All false when the
 *  level carries no loop structure (the edits off; `composeLeg4`, which applies no late structure). */
export function loopRecords(L: Level): {
  decor: (d: Level['decor'][number]) => boolean;
  zone: (z: Level['zones'][number]) => boolean;
  solid: (s: Level['solids'][number]) => boolean;
  cleared: (x: number, z: number) => boolean;
} {
  const leg4 = JOURNEY_PARTS.get(L)?.legs[2];
  const loop = leg4?.late?.find((a) => (!!a.structures.checks.palisade || a.structures.squads.some((s) => s.key === 'F4')))?.structures;
  if (!loop) return { decor: () => false, zone: () => false, solid: () => false, cleared: () => false };
  // (the world coder's FOREST WALLS ride right behind the loop — built only with it, on its palisade's line: their solids
  // and cane clears are the loop's too)
  const walls = leg4?.late?.find((a) => (a.structures.checks as { forestWalls?: unknown }).forestWalls)?.structures;
  const key = (k: string, x: number, z: number) => `${k}|${x.toFixed(3)}|${z.toFixed(3)}`;
  const decor = new Set(loop.decor.map((d) => key(d.kind, d.pos.x, d.pos.z)));
  const zones = new Set(loop.zones.map((z) => JSON.stringify([z.kind, z.box.min.x, z.box.min.z, z.box.max.x, z.box.max.z].map((v) => (typeof v === 'number' ? +v.toFixed(3) : v)))));
  const range = loop.applied?.solids;
  const wallRange = walls?.applied?.solids;
  const clears = [...loop.clear, ...(walls?.clear ?? [])];
  return {
    decor: (d) => decor.has(key(d.kind, d.pos.x, d.pos.z)),
    zone: (z) => zones.has(JSON.stringify([z.kind, z.box.min.x, z.box.min.z, z.box.max.x, z.box.max.z].map((v) => (typeof v === 'number' ? +v.toFixed(3) : v)))),
    solid: (s) => (!!range && s.id >= range[0] && s.id < range[1]) || (!!wallRange && s.id >= wallRange[0] && s.id < wallRange[1]),
    cleared: (x, z) => clears.some((c) => x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z),
  };
}

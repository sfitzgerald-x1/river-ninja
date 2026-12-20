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
  // the late structures that ride a late ground edit — one feature each with its ground (built only with it): the forest loop
  // (found by its palisade — a seed may omit F4 or F5 — with F4 / F5, its canes) and the Shogun's fortress shell (step 2: its walls on the fortress ground)
  const rides = (leg4?.late ?? []).map((a) => a.structures).filter((s) => !!s.checks.palisade || s.squads.some((q) => q.key === 'F4') || !!s.checks.fortressShell);
  if (!rides.length) return { decor: () => false, zone: () => false, solid: () => false, cleared: () => false };
  const key = (k: string, x: number, z: number) => `${k}|${x.toFixed(3)}|${z.toFixed(3)}`;
  const zkey = (z: Level['zones'][number]) => JSON.stringify([z.kind, z.box.min.x, z.box.min.z, z.box.max.x, z.box.max.z].map((v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
  const decor = new Set(rides.flatMap((r) => r.decor.map((d) => key(d.kind, d.pos.x, d.pos.z))));
  const zones = new Set(rides.flatMap((r) => r.zones.map((z) => zkey(z as Level['zones'][number]))));
  const ranges = rides.map((r) => r.applied?.solids).filter((r): r is [number, number] => !!r);
  const clears = rides.flatMap((r) => r.clear);
  return {
    decor: (d) => decor.has(key(d.kind, d.pos.x, d.pos.z)),
    zone: (z) => zones.has(zkey(z)),
    solid: (s) => ranges.some(([a, b]) => s.id >= a && s.id < b),
    cleared: (x, z) => clears.some((c) => x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z),
  };
}

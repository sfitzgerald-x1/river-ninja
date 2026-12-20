// THE FOREST WALLS (the user: "we can add some actual stone walls around the forest to keep it from being super easy to
// evade"; the lead's accepted proposal and rulings). The forest loop is a hairpin: its legs run 6–10 m apart through open
// canes, so a walker could leave the road and cut across — 7.2 m instead of 98 m (skipping F3, F4, F5), 9 m instead of 80 m
// (F4, F5). Old stone boundary walls on the palisade's own line close those cuts: W1 along the loop's inside from the
// palisade's west end, W2 + W3 (one box) across the loop's mouth from its east end, stopping 4.2 m short of F2's first hide.
// Each is 0.6 m thick and stands 7.0 m over the highest ground under it — an old ruined terrace rampart nobody crosses (a skilled climb may NOT get
// over: the user's parkour reward), drawn ruined (broken caps) but with NO walk-through gap: the road never crosses these
// lines, and any gap reopens a skip. They butt the palisade's end faces (one line, no gap, no facing faces).
// Journey only. Entered as ONE structure on leg 4's `late` list right after the forest loop's own, so its solids come after
// the palisade and nothing built before moves. It clears the canes within 0.8 m of each wall (tree decor: `bamboo`); no zone
// changes. The palisade is RAISED by the journey coder so its top stays out of reach of these tops (the lead's ruling (a)).
import type { Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { LegStructures } from '../journey/types';

export const FOREST_WALL = {
  /** m over the highest ground under each wall (the lead's ruling, (b): 7.0 — no input class and no deliberate climb tops a single plain 7 m wall; 6.0 m is still crossed by a Space rhythm) */
  h: 7.0,
  /** the palisade's line (its z): the walls continue it */
  z0: 613.51,
  z1: 614.11,
  /** W1's west end (3.1 m outside F4's fight square, ≈ 7 m from F4's trigger) */
  x0: -44.5,
  /** W3's east end (the lead: ≈ 13; ≥ 4 m from F2's first hide at (17, 615.3)) */
  x1: 13.0,
  /** the canes cleared within this of each wall (m) */
  clear: 0.8,
  /** the rocks (and outcrops) cleared within this of each wall (m): nothing that is itself climbable stands within a
   *  kick's reach of a 7 m face (the lead: "7 m is closed only for a SINGLE plain wall") */
  rocks: 3.5,
  /** a rock is cleared by its centre: the clear reaches this much further so any rock whose BODY comes within `rocks` goes
   *  (the boulders' radius ≤ 2.5 m) */
  rockRadius: 2.5,
  /** the boxes go this far below the lowest ground under them (m) */
  footing: 0.5,
} as const;

/** The walls' boxes on `level`'s terrain, given the palisade's box: [W1, W2 + W3]. */
export function forestWallBoxes(level: Level, pal: Box3): Box3[] {
  const hf = new Heightfield(level.terrain);
  const F = FOREST_WALL;
  const box = (x0: number, x1: number): Box3 => {
    let lo = Infinity, hi = -Infinity;
    for (let x = x0; x <= x1 + 1e-9; x += 0.25) for (let z = pal.min.z; z <= pal.max.z + 1e-9; z += 0.15) { const g = hf.height(Math.min(x, x1), Math.min(z, pal.max.z)); lo = Math.min(lo, g); hi = Math.max(hi, g); }
    return box3(x0, Math.round((lo - F.footing) * 100) / 100, pal.min.z, x1, Math.round((hi + F.h) * 100) / 100, pal.max.z);
  };
  return [box(F.x0, pal.min.x), box(pal.max.x, F.x1)];
}

/** The walls as a late structure (leg 4), for `buildJourney` to apply right after the forest loop's. */
export function forestWalls(level: Level, pal: Box3): LegStructures {
  const F = FOREST_WALL;
  const boxes = forestWallBoxes(level, pal);
  const keys = ['forest-wall-W1', 'forest-wall-W23'];
  return {
    leg: 4,
    solids: boxes.map((b, i) => ({ box: b, material: 'stone', tag: 'forest-wall', key: keys[i] })),
    zones: [],
    decor: [],
    squads: [],
    checkpoints: [],
    paths: [],
    sections: [],
    routes: [],
    clear: [
      ...boxes.map((b) => ({ box: box3(b.min.x - F.clear, b.min.y - 5, b.min.z - F.clear, b.max.x + F.clear, b.max.y + 5, b.max.z + F.clear), trees: true, undergrowth: false, zones: false })),
      ...boxes.map((b) => ({ box: box3(b.min.x - F.rocks - F.rockRadius, b.min.y - 5, b.min.z - F.rocks - F.rockRadius, b.max.x + F.rocks + F.rockRadius, b.max.y + 5, b.max.z + F.rocks + F.rockRadius), trees: false, undergrowth: false, zones: false, rocks: true, outcrops: true })),
    ],
    checks: { forestWalls: boxes } as unknown as LegStructures['checks'],
  };
}

// THE STRETCH's RIGID GROUND, NEAR AND FAR (the lead's 887d70dd; Sol's finding 2 on #481: the far fields were rebuilt over the
// new length, so they changed on both sides of a cut). The stretched journey against the same build with the stretch off:
//  - THE NEAR GROUND, every vertex, the valley edges' crest band included: south of the first cut identical, inside each moved
//    block its old vertex, inside a strip its cut row (its crest band excepted: varied there — `valleyEdges.test` holds it over
//    the unraised ground and its level runs to 20 m);
//  - THE FAR FIELDS, every vertex outside the strips: identical south; north of a cut main's own surface moved by the block's
//    dz, to the bit;
//  - THE ONE NAMED EXCEPTION (the lead's ruling on 887d70dd): THE + 70 BLOCK, new z 746 … 792 — the green's 26 m cut is no whole
//    number of the far fields' 4 m cells, so its rows fall between main's. Every row there is main's surface at its old z, to
//    the bit (its seam vertex the grid's own edge); between the rows it stands at most `OFF_ROW` m off main's. Drawn only:
//    no physics, mechanics or validator reads the far fields;
//  - AND BETWEEN THE VERTICES: every metre of every block that keeps main's rows reads main's height, up to the strips' edges
//    (the seam's own cell excepted within one row of a strip: the grid's edge is level there);
//  - INSIDE THE STRIPS: the seam vertices on the grid's edge.
// The long form (`JOURNEY_LONG=1`): the 12 seeds.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { PALACE_GROUND_ON } from './palaceGround';
import { dzOf, JOURNEY_STRETCH, STRETCH_OF } from './stretch';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 2_400_000;
// (the stretch alone: the palace fortress's ground — the post-stretch edit — is off here; `palaceGround.test.ts` checks it)
PALACE_GROUND_ON.on = false;
const E = 1e-6;
/** the + 70 block's drawn surface between its rows, m off main's: the most over the 12 seeds (seed 9, east (208, 756)) */
const OFF_ROW = 1.675;
const OFF_ROW_BLOCK = { z0: 746, z1: 792 };

function both(seed: number): { a: Level; b: Level } {
  JOURNEY_STRETCH.on = false;
  let a: Level;
  try {
    a = buildJourney(seed);
  } finally {
    JOURNEY_STRETCH.on = true;
  }
  return { a, b: buildJourney(seed) };
}

describe('the stretch: the ground outside the strips is main’s, near and far', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const { a, b } = both(seed);
      const cuts = STRETCH_OF.get(b)!.cuts;
      const strips = cuts.map((c) => ({ z0: c.z + dzOf(cuts, c.z), z1: c.z + dzOf(cuts, c.z) + c.dz, cut: c.z }));
      const total = cuts.reduce((s, c) => s + c.dz, 0);
      const stripOf = (z: number) => strips.find((s) => z > s.z0 + E && z < s.z1 - E);
      const dzAt = (z: number) => strips.reduce((s, q) => s + (z >= q.z1 - E ? q.z1 - q.z0 : 0), 0); // (a new z's own shift)
      const bad: string[] = [];
      const note = (s: string) => bad.length < 20 && bad.push(s);
      const tally = { near: 0, far: 0, between: 0 };

      // THE NEAR GROUND
      const ta = a.terrain;
      const tb = b.terrain;
      let crestUp = 0;
      let crestDown = 0;
      for (let r = 0; r < tb.rows; r++) {
        const z = tb.originZ + r * tb.cellSize;
        const S = stripOf(z);
        const ro = Math.round(((S ? S.cut : z - dzAt(z)) - ta.originZ) / ta.cellSize);
        for (let c = 0; c < tb.cols; c++) {
          const x = tb.originX + c * tb.cellSize;
          const d = tb.heights[r * tb.cols + c] - ta.heights[ro * ta.cols + c];
          if (S && Math.abs(x) >= 138 - E) {
            crestUp = Math.max(crestUp, d);
            crestDown = Math.min(crestDown, d);
          } else {
            tally.near++;
            if (d !== 0) note(`near (${x}, ${z}) is ${d.toFixed(3)} off its source row`);
          }
        }
      }

      // THE FAR FIELDS
      const fa = a.farTerrain ?? [];
      const fb = b.farTerrain ?? [];
      expect(fb.length).toBe(fa.length);
      expect(fb.length).toBeGreaterThan(0);
      const [na, ...sa] = fa;
      const [nb, ...sb] = fb;
      expect([nb.originX, nb.originZ, nb.cols, nb.rows, nb.cellSize], 'the north field moved whole').toEqual([na.originX, na.originZ + total, na.cols, na.rows, na.cellSize]);
      expect(nb.heights.every((h, i) => h === na.heights[i]), 'the north field’s heights').toBe(true);
      const near = new Heightfield(tb);
      let offRow = 0;
      let offAt = '';
      let seam = 0;
      sb.forEach((f, k) => {
        const g = sa[k];
        const name = f.originX < 0 ? 'west' : 'east';
        expect([f.originX, f.originZ, f.cols, f.cellSize, f.rows], `the ${name} field's grid`).toEqual([g.originX, g.originZ, g.cols, g.cellSize, g.rows + total / g.cellSize]);
        const seamCol = f.originX < 0 ? f.cols - 1 : 0;
        const edgeX = f.originX + seamCol * f.cellSize;
        const HA = new Heightfield(g);
        const HB = new Heightfield(f);
        for (let r = 0; r < f.rows; r++) {
          const z = f.originZ + r * f.cellSize;
          if (z >= tb.originZ - E) seam = Math.max(seam, Math.abs(f.heights[r * f.cols + seamCol] - near.height(edgeX, z)));
          if (stripOf(z)) continue;
          const q = (z - dzAt(z) - g.originZ) / g.cellSize;
          const r0 = Math.floor(q + 1e-9);
          const u = q - r0 < 1e-9 ? 0 : q - r0;
          for (let c = 0; c < f.cols; c++) {
            const want = u === 0 ? g.heights[r0 * g.cols + c] : g.heights[r0 * g.cols + c] * (1 - u) + g.heights[(r0 + 1) * g.cols + c] * u;
            if (u !== 0 && c === seamCol) continue; // (the grid's own edge: the seam check)
            tally.far++;
            if (f.heights[r * f.cols + c] !== want) note(`far ${name} (${f.originX + c * f.cellSize}, ${z}): ${f.heights[r * f.cols + c]}, main's ${want}`);
          }
        }
        // (between the vertices, each metre)
        for (let z = Math.ceil(f.originZ); z < f.originZ + (f.rows - 1) * f.cellSize - E; z++) {
          if (stripOf(z)) continue;
          const wholeRows = Math.abs((dzAt(z) / f.cellSize) % 1) < 1e-9;
          const byStrip = strips.some((s) => Math.abs(z - s.z0) < f.cellSize || Math.abs(z - s.z1) < f.cellSize);
          for (let c = 0; c < f.cols - 1; c++) {
            const x = f.originX + (c + 0.5) * f.cellSize;
            if (byStrip && Math.abs(x - edgeX) < f.cellSize) continue;
            const d = Math.abs(HB.height(x, z) - HA.height(x, z - dzAt(z)));
            if (!wholeRows) {
              if (z < OFF_ROW_BLOCK.z0 - E || z > OFF_ROW_BLOCK.z1 + E) note(`far ${name} (${x}, ${z}): off main's rows outside the named block`);
              if (d > offRow) [offRow, offAt] = [d, `${name} (${x}, ${z})`];
              continue;
            }
            tally.between++;
            if (d > 1e-9) note(`far ${name} between rows (${x}, ${z}): ${d.toFixed(4)} m off main's`);
          }
        }
      });
      console.log(`STRETCH RIGID seed ${seed}: near ${tally.near} vertices, far ${tally.far} vertices + ${tally.between} points between; the strips' crest ${crestDown.toFixed(1)} … +${crestUp.toFixed(1)} m on its cut row's; the seam ≤ ${seam.toExponential(1)} m; the + 70 block between its rows ≤ ${offRow.toFixed(2)} m off main's, ${offAt}`);
      expect(bad).toEqual([]);
      expect(seam, 'the seam on the grid’s edge').toBeLessThan(1e-3);
      expect(offRow, `the + 70 block between its rows, ${offAt}`).toBeLessThanOrEqual(OFF_ROW);
      if (seed === 1) {
        // (Sol's two points, #481 finding 2)
        const oldWest = new Heightfield(fa[1]);
        const newWest = new Heightfield(fb[1]);
        expect(newWest.height(-194, 631)).toBe(oldWest.height(-194, 631));
        expect(newWest.height(-194, 690)).toBe(oldWest.height(-194, 646));
      }
    }, T);
});

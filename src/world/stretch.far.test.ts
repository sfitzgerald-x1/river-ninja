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
//  - THE HILLS AS DRAWN (Sol's re-review of #481): the renderer's own triangles (`farGround`), every half metre — a quarter in the
//    column stitched to the playable edge — over every cell outside the strips, none skipped: exactly main's, but in the two named
//    places below, each within its own limit (`DRAWN`);
//  - DRAWN ONLY: no physics, mechanics or validator reads the far fields (their sources are searched);
//  - INSIDE THE STRIPS: the seam vertices on the grid's edge.
// The long form (`JOURNEY_LONG=1`): the 12 seeds.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { farGround } from '../render/world/ground';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { FOREST_GROUND_ON, NEW_VALLEY } from './forestGround';
import { PALACE_GROUND_ON } from './palaceGround';
import { dzOf, JOURNEY_STRETCH, STRETCH_OF } from './stretch';
import { NORTH_LIFT } from './northLift';
import { FOREST_HUNT_ON } from './journey/forestHunt';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 2_400_000;
// (the stretch alone: the forest's ground — the post-stretch edit — is off here; `forestGround.test.ts` checks it)
FOREST_GROUND_ON.on = false;
// (the stretch alone: the palace fortress's ground — the post-stretch edit — is off here; `palaceGround.test.ts` checks it)
PALACE_GROUND_ON.on = false;
// (nor the new valley, which lifts the far fields north of its cliff by 12 m on purpose: `northLift.test.ts` holds that; here the stretch by itself)
NEW_VALLEY.on = NORTH_LIFT.on = FOREST_HUNT_ON.on = false;
const E = 1e-6;
/** the + 70 block's drawn surface between its rows, m off main's: the most over the 12 seeds (seed 9, east (208, 756)) */
const OFF_ROW = 1.675;
const OFF_ROW_BLOCK = { z0: 746, z1: 792 };
/** THE TWO NAMED EXCEPTIONS, m off main's drawn surface at the same old place — a difference of SHAPE, never a gap: the hills meet
 *  the playable edge to 2.1e-5 m (`farGround.test`). Accepted (the captain, 2026-12-22; the lead has no objection for mechanics):
 *  nobody can stand on them and nothing but the renderer reads them. A change that widens either fails here.
 *   - `beside`: the cells with a cut's edge inside them, drawn partly from the strip's own rows. Worst measured, seeds 1 – 12:
 *     1.1800 m, seed 4, west (−152, 676);
 *   - `band`: the + 70 block, new z 746 … 792, whose rows fall between main's 4 m rows. Worst: 1.7551 m, seed 12, west (−234, 780) */
const DRAWN = { beside: 1.2, band: 1.76, elsewhere: 1e-6 };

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

/** THE HILLS AS DRAWN: the renderer's own meshes (`farGround`), read on the triangles it draws — the split of each cell and the
 *  extra triangles stitched to the playable edge included; [north, west, east] */
function drawn(level: Level): ((x: number, z: number) => number)[] {
  const field = new THREE.Texture();
  const meshes = farGround(level, field);
  const out = meshes.map((m, i) => {
    const d = level.farTerrain![i];
    const p = m.geometry.attributes.position;
    const P = Array.from({ length: p.count }, (_, k) => [p.getX(k), p.getY(k), p.getZ(k)] as const);
    const ix = m.geometry.index!;
    const cells = new Map<number, number[]>();
    for (let k = 0; k < ix.count; k += 3) {
      const t = [ix.getX(k), ix.getX(k + 1), ix.getX(k + 2)];
      const c = Math.floor(((P[t[0]][0] + P[t[1]][0] + P[t[2]][0]) / 3 - d.originX) / d.cellSize);
      const r = Math.floor(((P[t[0]][2] + P[t[1]][2] + P[t[2]][2]) / 3 - d.originZ) / d.cellSize);
      const key = r * d.cols + c;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push(...t);
    }
    return (x: number, z: number): number => {
      const c = Math.max(0, Math.min(d.cols - 2, Math.floor((x - d.originX) / d.cellSize)));
      const r = Math.max(0, Math.min(d.rows - 2, Math.floor((z - d.originZ) / d.cellSize)));
      const ts = cells.get(r * d.cols + c)!;
      let best = -Infinity;
      let y = NaN;
      for (let k = 0; k < ts.length; k += 3) {
        const [A, B, C] = [P[ts[k]], P[ts[k + 1]], P[ts[k + 2]]];
        const D = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2]);
        const u = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / D;
        const v = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / D;
        const inside = Math.min(u, v, 1 - u - v);
        if (inside > best) [best, y] = [inside, u * A[1] + v * B[1] + (1 - u - v) * C[1]];
      }
      if (best < -1e-6) throw new Error(`no drawn triangle at (${x}, ${z}) of field ${i}`);
      return y;
    };
  });
  for (const m of meshes) m.geometry.dispose();
  (meshes[0].material as THREE.Material).dispose();
  field.dispose();
  return out;
}

describe('the far hills are drawn only', () => {
  it('no physics, mechanics, game or validator source reads `farTerrain`', () => {
    const src = import.meta.glob(['../core/**/*.ts', '../mechanics/**/*.ts', '../game/**/*.ts', './**/validate*.ts', './**/closure.ts', '!../**/*.test.ts', '!./**/*.test.ts', '!../core/contract.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(src).some((k) => k.endsWith('core/physics.ts')), 'physics searched').toBe(true);
    expect(Object.keys(src).filter((k) => k.includes('/mechanics/')).length, 'mechanics searched').toBeGreaterThan(50);
    expect(Object.keys(src).filter((k) => /validate/.test(k)).length, 'validators searched').toBeGreaterThan(1);
    expect(Object.entries(src).filter(([, s]) => s.includes('farTerrain')).map(([k]) => k)).toEqual([]);
  });
});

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
          // (the grid's blended heights beside a cut in the edge's own cell: judged on the drawn triangles below)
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
      // THE HILLS AS DRAWN (Sol's re-review of #481: the triangles, not the grid's heights), every half metre outside the strips, a
      // quarter in the column stitched to the playable edge
      const da = drawn(a);
      const db = drawn(b);
      const worst = { beside: { d: 0, at: 'none' }, band: { d: 0, at: 'none' }, elsewhere: { d: 0, at: 'none' } };
      let points = 0;
      sb.forEach((f, k) => {
        const name = f.originX < 0 ? 'west' : 'east';
        const seamCol = f.originX < 0 ? f.cols - 2 : 0;
        const z1 = f.originZ + (f.rows - 1) * f.cellSize;
        for (let r = 0; r < f.rows - 1; r++) {
          const zr = f.originZ + r * f.cellSize;
          // (a cell with a strip's edge inside it: drawn partly from the strip's own rows)
          const beside = strips.some((s) => [s.z0, s.z1].some((e) => e > zr + E && e < zr + f.cellSize - E));
          for (let c = 0; c < f.cols - 1; c++) {
            const step = c === seamCol ? 0.25 : 0.5;
            for (let z = zr; z <= zr + f.cellSize + E && z <= z1; z += step) {
              if (stripOf(z)) continue;
              // (a point on a strip's north edge belongs to the block north of it; on its south edge, to the block south)
              const kind = z >= OFF_ROW_BLOCK.z0 - E && z <= OFF_ROW_BLOCK.z1 + E ? 'band' : beside ? 'beside' : 'elsewhere';
              for (let x = f.originX + c * f.cellSize; x <= f.originX + (c + 1) * f.cellSize + E; x += step) {
                points++;
                const d = Math.abs(db[k + 1](x, z) - da[k + 1](x, z - dzAt(z)));
                if (d > worst[kind].d) worst[kind] = { d, at: `${name} (${x}, ${z})` };
              }
            }
          }
        }
      });
      console.log(`DRAWN HILLS seed ${seed}: ${points} points; beside a cut ${worst.beside.d.toFixed(4)} m at ${worst.beside.at}; the named band ${worst.band.d.toFixed(4)} m at ${worst.band.at}; elsewhere ${worst.elsewhere.d.toExponential(2)} m at ${worst.elsewhere.at}`);
      console.log(`STRETCH RIGID seed ${seed}: near ${tally.near} vertices, far ${tally.far} vertices + ${tally.between} points between; the strips' crest ${crestDown.toFixed(1)} … +${crestUp.toFixed(1)} m on its cut row's; the seam ≤ ${seam.toExponential(1)} m; the + 70 block between its rows ≤ ${offRow.toFixed(2)} m off main's, ${offAt}`);
      expect(bad).toEqual([]);
      for (const k of ['beside', 'band', 'elsewhere'] as const) expect(worst[k].d, `the hills as drawn, ${k}, ${worst[k].at}`).toBeLessThanOrEqual(DRAWN[k]);
      expect(seam, 'the seam on the grid’s edge').toBeLessThan(1e-3);
      expect(offRow, `the + 70 block between its rows, ${offAt}`).toBeLessThanOrEqual(OFF_ROW);
      if (seed === 1) {
        // (Sol's two points, #481 finding 2)
        const oldWest = new Heightfield(fa[1]);
        const newWest = new Heightfield(fb[1]);
        expect(newWest.height(-194, 631)).toBe(oldWest.height(-194, 631));
        expect(newWest.height(-194, 690)).toBe(oldWest.height(-194, 646));
        // (and his two sampled points of the re-review, on the drawn triangles)
        expect(db[1](-152, 676.5) - da[1](-152, 632.5)).toBeCloseTo(-0.446, 3);
        expect(Math.abs(db[1](-234, 768) - da[1](-234, 698))).toBeCloseTo(1.697, 3);
      }
    }, T);
});

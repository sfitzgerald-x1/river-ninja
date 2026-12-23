// THE BROOK INTO THE RIVER (`forestBrook.ts`), seed 1, or 1–12 with `JOURNEY_LONG=1`: one record of water from its spring to the
// river, never rising, no steeper than the water rule allows (10°), never dry; it stands IN its banks (no ground under its level
// beside it); bed and banks ≤ 35° anywhere along it; NO GROUND RAISED but,
// with `fill`, the bed itself, and that stays under the water; with `fill`, at most 0.8 m deep (what a hunter wades: deeper
// water is a hiding place) — without it the depth is reported; and nothing changed outside its patch or in the river's
// channel.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld, riverSample } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { brookLine, FOREST_BROOK, FOREST_BROOK_OF, openForestBrook } from './forestBrook';
import { FOREST_GROUND_ON } from './forestGround';
import { longForm } from './journey/mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];

function valley(seed: number): Level {
  const done = buildJourney(seed);
  if (FOREST_BROOK_OF.has(done)) return done;
  FOREST_GROUND_ON.on = false; // (until the valley's ground is in the build: the old floor without the spur)
  try {
    const L = buildJourney(seed);
    openForestBrook(L);
    return L;
  } finally {
    FOREST_GROUND_ON.on = true;
  }
}

describe('the brook runs into the river', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 1_200_000 }, () => {
      const L = valley(seed);
      const rec = FOREST_BROOK_OF.get(L)!;
      const hf = new Heightfield(L.terrain);
      const P = new PhysicsWorld(L);
      const bad: string[] = [];
      const note = (s: string) => bad.length < 25 && bad.push(s);
      const brook = L.rivers.find((r) => Math.abs(r.points[0].x + 14) < 0.5 && Math.abs(r.points[0].y - 625) < 0.5)!;
      const main = L.rivers.find((r) => r !== brook && r.flow > 0 && (riverSample(r, 75, 621)?.dist ?? 99) < 1)!;
      let deepest = 0;
      let deepAt = '';
      let steepest = 0;
      let n = 0;
      for (let k = 1; k < brook.points.length; k++) {
        const a = brook.points[k - 1];
        const b = brook.points[k];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const drop = brook.surfaceY[k - 1] - brook.surfaceY[k];
        if (drop < -1e-6) note(`the water rises at (${b.x}, ${b.y})`);
        steepest = Math.max(steepest, (Math.atan2(drop, len) * 180) / Math.PI);
        for (let s = 0; s <= len; s += 0.25) {
          const x = a.x + ((b.x - a.x) * s) / len;
          const z = a.y + ((b.y - a.y) * s) / len;
          const w = P.waterAt(x, z);
          n++;
          if (!w) note(`dry at (${x.toFixed(1)}, ${z.toFixed(1)})`);
          else if (x < 68 && w.depth > deepest) [deepest, deepAt] = [w.depth, `(${x.toFixed(1)}, ${z.toFixed(1)})`];
        }
      }
      // (every half metre across its water, spring to river, not only along its middle)
      let widest = 0;
      let cells = 0;
      const own = new PhysicsWorld({ ...L, rivers: [brook], solids: [] });
      for (let x = -16; x <= 68; x += 0.5)
        for (let z = 612; z <= 632; z += 0.5) {
          const w = own.waterAt(x, z);
          if (!w || riverSample(main, x, z)!.dist <= riverSample(main, x, z)!.halfWidth) continue;
          cells++;
          if (w.depth > widest) widest = w.depth;
          if (FOREST_BROOK.fill && w.depth > 0.8) note(`${w.depth.toFixed(2)} m deep at (${x}, ${z})`);
        }
      const end = brook.points[brook.points.length - 1];
      const at = riverSample(main, end.x, end.y)!;
      if (at.dist > at.halfWidth || Math.abs(at.surfaceY - brook.surfaceY[brook.surfaceY.length - 1]) > 0.01) note('its mouth is not in the river at its level');
      if (L.rivers.some((r) => r !== brook && r !== main && r.points.some((p) => p.x > 38 && p.x < 72 && p.y > 612 && p.y < 630))) note('other water beside the brook');
      if (FOREST_BROOK.fill && deepest > 0.8) note(`${deepest.toFixed(2)} m deep at ${deepAt}`);
      // (its banks hold it: 0.3 m outside its edge the ground is no lower than 5 cm under the water)
      for (const q of brookLine()) {
        if (q.x > 67) continue;
        for (const sd of [-1, 1]) {
          const z = q.z + sd * (q.w / 2 + 0.3);
          const s = riverSample(brook, q.x, z)!;
          if (s.dist > s.halfWidth && hf.height(q.x, z) < s.surfaceY - 0.05) note(`the water stands ${(s.surfaceY - hf.height(q.x, z)).toFixed(2)} m over its bank at (${q.x}, ${z.toFixed(1)})`);
        }
      }
      if (steepest > 10) note(`the water ${steepest.toFixed(1)}° steep`);
      // (a body walks over it anywhere: bed and both banks within 6 m of the line)
      let bank = 0;
      let bankAt = '';
      // (against the ground as it was: a slope that stood there before is not the brook's)
      const before = [...L.terrain.heights];
      for (const e of rec.edited) before[e.i] = e.was;
      const was = new Heightfield({ ...L.terrain, heights: before });
      for (const q of brookLine()) if (q.x < 67) for (let dz = -7; dz <= 7; dz += 0.5) {
        const deg = hf.slopeDeg(q.x, q.z + dz);
        if (deg > bank && was.slopeDeg(q.x, q.z + dz) < deg - 0.5) [bank, bankAt] = [deg, `(${q.x.toFixed(1)}, ${(q.z + dz).toFixed(1)}), ${was.slopeDeg(q.x, q.z + dz).toFixed(0)}° before`];
      }
      if (bank > 35) note(`a bank ${bank.toFixed(0)}° steep at ${bankAt}`);
      let changed = 0;
      {
        const t = L.terrain;
        const Q = FOREST_BROOK.patch;
        for (const { i, was: h } of rec.edited) {
          changed++;
          const x = t.originX + (i % t.cols) * t.cellSize;
          const z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
          if (t.heights[i] > h + 1e-9 && (P.waterAt(x, z)?.depth ?? 0) <= 0.01) note(`raised by ${(t.heights[i] - h).toFixed(2)} at (${x}, ${z})`);
          if (x < Math.min(Q.x0, FOREST_BROOK.fillFrom) || x > Q.x1 || z < Q.z0 || z > Q.z1) note(`changed outside the patch at (${x}, ${z})`);
          const s = riverSample(main, x, z)!;
          if (s.dist <= s.halfWidth) note(`the river's channel changed at (${x}, ${z})`);
        }
      }
      console.log(`BROOK seed ${seed}: ${n} samples, ≤ ${deepest.toFixed(2)} m deep along its middle, ≤ ${widest.toFixed(2)} m anywhere in it (${cells} points), the water ≤ ${steepest.toFixed(1)}°, banks ≤ ${bank.toFixed(0)}°, ${changed} vertices; faults ${bad.length}${bad.length ? ': ' + bad.join('; ') : ''}`);
      expect(bad).toEqual([]);
    });
});

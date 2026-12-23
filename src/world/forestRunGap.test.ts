// THE RUN GAP IS OUT OF THE FOREST (`forestRunGap.ts`; the captain's b702dc27): against the same journey with only this edit off,
//  - the patch (x −44 … −30, z 570 … 610) is plain floor: no `runnable` face, no other solid added, where it was filled at most
//    5° or no steeper than the floor beside it on the same row, no edge; a real player walks GS → GN and back across it, never leaving the ground;
//  - NOTHING ELSE CHANGED: every height outside it, and every record of every field of the level (hunters' posts, ids, trails,
//    canes, the hunt), identical — but the faces gone and the records standing on filled ground lifted with it.
// The long form: seeds 1–12.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { createPlayer } from '../mechanics/player';
import { buildJourney } from './ascent/journey';
import { FOREST_RUN_GAP, FOREST_RUN_GAP_OF } from './forestRunGap';
import { longForm } from './journey/mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const G = FOREST_RUN_GAP;
const T = 2_400_000;

function both(seed: number): { off: Level; on: Level } {
  G.out = false;
  try {
    return { off: buildJourney(seed), on: (() => ((G.out = true), buildJourney(seed)))() };
  } finally {
    G.out = true;
  }
}

/** walks a real player from a to b holding forward; its last position and the longest it was off the ground (s) */
function walk(level: Level, a: { x: number; z: number }, b: { x: number; z: number }): { end: number; air: number } {
  const sim = new Sim(structuredClone(level));
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);
  const p = createPlayer({ spawn: { x: a.x, y: sim.physics.groundHeight(a.x, a.z).y, z: a.z }, yaw });
  sim.add(p);
  const m = (p as unknown as { motor: { grounded: boolean } }).motor;
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  let end = Infinity;
  let air = 0;
  let run = 0;
  for (let k = 0; k < 900 && end > 1; k++) {
    const i = emptyInput();
    i.move = { x: 0, y: 1 };
    i.cameraYaw = Math.atan2(b.x - p.pos.x, b.z - p.pos.z);
    sim.step(i, FIXED_DT);
    run = m.grounded ? 0 : run + FIXED_DT;
    air = Math.max(air, run);
    end = Math.min(end, Math.hypot(b.x - p.pos.x, b.z - p.pos.z));
  }
  return { end, air };
}

describe('the forest without its run gap', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const { off, on } = both(seed);
      const rec = FOREST_RUN_GAP_OF.get(on);
      const bad: string[] = [];
      const note = (s: string) => bad.length < 30 && bad.push(s);
      const inside = (x: number, z: number, m = 0) => x > G.x0 - m && x < G.x1 + m && z > G.z0 - 2 - m && z < G.z1 + 2 + m;
      // THE GROUND outside the patch
      const A = off.terrain;
      const B = on.terrain;
      for (let i = 0; i < A.heights.length; i++) {
        const x = A.originX + (i % A.cols) * A.cellSize;
        const z = A.originZ + Math.floor(i / A.cols) * A.cellSize;
        const patch = x > G.x0 && x < G.x1 && z >= G.z0 && z <= G.z1;
        if (B.heights[i] !== A.heights[i] && (!patch || B.heights[i] < A.heights[i])) note(`ground (${x}, ${z}) ${A.heights[i]} → ${B.heights[i]}`);
        if (!patch && A.paint && A.paint[i] !== B.paint![i]) note(`paint (${x}, ${z})`);
      }
      // EVERY RECORD, in order: identical, or on the patch with only its heights changed; the faces alone are gone
      const flat = (o: unknown) => JSON.stringify(o, (k, v) => (k === 'y' ? 0 : v));
      const faces = new Set(rec?.faces ?? []);
      let lifted = 0;
      const same = (name: string, a: unknown[], b: unknown[]) => {
        if (a.length !== b.length) return void note(`${name}: ${a.length} → ${b.length}`);
        a.forEach((q, i) => {
          if (JSON.stringify(q) === JSON.stringify(b[i])) return;
          const r = q as { id?: number; pos?: { x: number; z: number }; box?: { min: { x: number; z: number }; max: { x: number; z: number } } };
          const at = r.pos ?? (r.box && { x: (r.box.min.x + r.box.max.x) / 2, z: (r.box.min.z + r.box.max.z) / 2 });
          if (at && inside(at.x, at.z) && flat(q) === flat(b[i])) return void lifted++;
          note(`${name} ${r.id ?? i} changed`);
        });
      };
      for (const id of faces) if (off.solids.find((s) => s.id === id)?.tag !== 'runnable') note(`#${id} removed and no face`);
      same('solid', off.solids.filter((s) => !faces.has(s.id)), on.solids);
      same('enemy', off.spawns.enemies, on.spawns.enemies);
      // (a trail that ends on the patch: its points there stand on the filled ground, every other point and field identical)
      const ground = new Heightfield(B);
      const trails: string[] = [];
      (off.paths ?? []).forEach((p, i) => {
        const q = on.paths![i];
        if (JSON.stringify(p) === JSON.stringify(q)) return;
        if (flat(p) !== flat(q)) return note(`path ${p.id} changed`);
        let up = 0;
        p.points.forEach((a, k) => {
          const b = q.points[k];
          if (a.y === b.y) return;
          if (!inside(a.x, a.z)) note(`path ${p.id}: its point (${a.x}, ${a.z}) off the patch moved`);
          if (Math.abs(b.y - ground.height(b.x, b.z)) > 0.05) note(`path ${p.id}: its point (${b.x}, ${b.z}) ${(b.y - ground.height(b.x, b.z)).toFixed(2)} m off the ground`);
          up = Math.max(up, b.y - a.y);
        });
        trails.push(`${p.id}${p.main ? ' (lit)' : ''} + ${up.toFixed(2)} m`);
      });
      if (off.paths!.length !== on.paths!.length) note('a path added or gone');
      const listed = new Set(['terrain', 'solids', 'spawns', 'hunts', 'farTerrain', 'paths']);
      for (const k of new Set([...Object.keys(off), ...Object.keys(on)])) {
        if (listed.has(k)) continue;
        const a = (off as unknown as Record<string, unknown>)[k];
        const b = (on as unknown as Record<string, unknown>)[k];
        if (Array.isArray(a) && Array.isArray(b)) same(k, a, b);
        else if (JSON.stringify(a) !== JSON.stringify(b)) note(`${k} changed`);
      }
      if (flat(off.hunts) !== flat(on.hunts)) note('the hunt changed');
      if (JSON.stringify(off.farTerrain) !== JSON.stringify(on.farTerrain)) note('the far fields changed');
      // THE PATCH: plain floor
      const hf = new Heightfield(B);
      const filled = new Set(rec?.filled ?? []);
      const nearFill = (x: number, z: number) => {
        const c = Math.floor((x - B.originX) / B.cellSize);
        const r = Math.floor((z - B.originZ) / B.cellSize);
        return [0, 1].some((dr) => [0, 1].some((dc) => filled.has((r + dr) * B.cols + c + dc)));
      };
      let steep = 0;
      let at = '';
      for (let z = G.z0 - 2; z <= G.z1 + 2; z += 0.5)
        for (let x = G.x0; x <= G.x1; x += 0.5) {
          const s = hf.slopeDeg(x, z);
          if (!nearFill(x, z)) continue;
          // (the floor beside it: a metre out from either rim, on the rows within a metre)
          let beside = 5;
          for (const bx of [G.x0 - 1, G.x0, G.x1, G.x1 + 1]) for (const dz of [-1, -0.5, 0, 0.5, 1]) if (hf.slopeDeg(bx, z + dz) <= 35) beside = Math.max(beside, hf.slopeDeg(bx, z + dz));
          if (s > steep) [steep, at] = [s, `(${x}, ${z})`];
          if (s > beside + 1) note(`(${x}, ${z}) at ${s.toFixed(1)}°, the floor beside it ${beside.toFixed(1)}°`);
        }
      const left = on.solids.filter((s) => s.tag === 'runnable' && s.box.max.x > G.x0 && s.box.min.x < G.x1 && s.box.max.z > G.z0 && s.box.min.z < G.z1);
      if (left.length) note(`faces left: ${left.map((s) => s.id).join(', ')}`);
      const ways = rec ? [walk(on, { x: -37, z: 569 }, { x: -37, z: 611 }), walk(on, { x: -37, z: 611 }, { x: -37, z: 569 }), walk(on, { x: -45, z: 590 }, { x: -29, z: 590 })] : [];
      console.log(`RUN GAP OUT seed ${seed}: ${rec ? `${rec.faces.length} faces gone, ${rec.filled.length} vertices filled, the deepest ${rec.deepest.toFixed(2)} m; steepest ${steep.toFixed(1)}° at ${at}; ${lifted} records lifted; trail ends lifted: ${trails.join(', ') || 'none'}; hunters ${on.spawns.enemies.length} as before; walks end ${ways.map((w) => w.end.toFixed(1)).join(' / ')} m off, longest in the air ${Math.max(...ways.map((w) => w.air)).toFixed(2)} s` : 'no gap here: nothing changed'}`);
      expect(bad).toEqual([]);
      expect(steep, `the filled floor's steepest, ${at}`).toBeLessThanOrEqual(25);
      for (const w of ways) {
        expect(w.end).toBeLessThanOrEqual(1);
        expect(w.air).toBeLessThan(0.1);
      }
    }, T);
});
